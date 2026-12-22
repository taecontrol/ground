use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::time::Timestamp;
use tokio::sync::OnceCell;

use crate::config::embeddings::EmbeddingSettings;
use crate::services::embeddings::Embeddings;
use crate::support::secrets;

const FRAGMENT_BYTES: usize = 2048;

#[derive(db::FromRow)]
struct Pending {
    id: Uuid,
    title: String,
    body: String,
    embedding_attempt: Timestamp,
    space_updated: Timestamp,
}

pub async fn index_pending() -> laravel::Result<()> {
    let Some(model) = Embeddings::index_key() else {
        return Ok(());
    };
    let started = Instant::now();
    for _ in 0..32 {
        if started.elapsed() > Duration::from_secs(40) {
            break;
        }
        let now = laravel::now().timestamp();
        let Some(note) = db::query!(
            "WITH pending AS MATERIALIZED (
                 SELECT a.id, s.updated_at AS space_updated FROM notes a
                 JOIN spaces s ON s.id = a.space_id
                 WHERE a.trashed_at IS NULL AND s.deleted_at IS NULL
                   AND a.embedding_model IS DISTINCT FROM {model}
                   AND (a.embedding_attempt IS NULL OR a.embedding_attempt < {now}::timestamptz - interval '5 minutes')
                 ORDER BY a.embedding_attempt NULLS FIRST, a.number
                 LIMIT 1 FOR UPDATE OF a SKIP LOCKED
             )
             UPDATE notes n SET embedding_attempt = {now}
             FROM pending WHERE n.id = pending.id
             RETURNING n.id, n.title, n.body, n.embedding_attempt, pending.space_updated"
        )
        .select_one_as::<Pending>()
        .await?
        else {
            break;
        };
        if !note.index(&model).await? {
            tracing::warn!("Could not index a note for semantic search. Ground will retry later.");
            break;
        }
    }
    Ok(())
}

impl Pending {
    async fn index(self, model: &[u8]) -> laravel::Result<bool> {
        let Self {
            id,
            title,
            body,
            embedding_attempt,
            space_updated,
        } = self;
        let text = format!("{title}\n{}", super::plain(&body));
        let fragments = fragments(&text).map(str::to_owned).collect::<Vec<_>>();
        let mut dimensions = 0;
        let mut vectors = Vec::new();
        let batch_size = if laravel::config().section::<EmbeddingSettings>().provider == "local" {
            8
        } else {
            32
        };
        for (i, batch) in fragments.chunks(batch_size).enumerate() {
            if i > 0
                && !db::table("notes")
                    .join("spaces", col("space_id").eq(col("spaces.id")))
                    .filter(
                        col("notes.id").eq(id)
                            & col("embedding_attempt").eq(embedding_attempt)
                            & col("spaces.deleted_at").is_null()
                            & col("spaces.updated_at").eq(space_updated),
                    )
                    .exists()
                    .await?
            {
                return Ok(true);
            }
            let Ok(response) = Embeddings::for_texts(batch.to_vec()).generate().await else {
                return Ok(false);
            };
            for vector in response.embeddings {
                if dimensions != 0 && dimensions != vector.dimensions() {
                    return Ok(false);
                }
                dimensions = vector.dimensions();
                vectors.extend(unit(&vector).flat_map(f32::to_le_bytes));
            }
        }
        let dimensions = dimensions as i32;
        db::query!(
            "UPDATE notes n SET embedding_model = {model}, embedding_dimensions = {dimensions},
                 embedding_vectors = {vectors}, embedding_attempt = NULL
             FROM spaces s WHERE n.id = {id} AND n.embedding_attempt = {embedding_attempt}
                 AND n.trashed_at IS NULL AND n.space_id = s.id AND s.deleted_at IS NULL AND s.updated_at = {space_updated}"
        ).update().await?;
        Ok(true)
    }
}

fn fragments(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text.trim();
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let end = rest.floor_char_boundary(FRAGMENT_BYTES.min(rest.len()));
        let (fragment, tail) = rest.split_at(end);
        rest = tail;
        Some(fragment)
    })
}

pub(super) struct Match {
    pub version: i32,
    pub score: f64,
    fragment: usize,
}

impl Match {
    pub fn offset(&self, title: &str, body: &str) -> usize {
        let text = format!("{title}\n{body}");
        fragments(&text)
            .nth(self.fragment)
            .and_then(|part| text.substr_range(part))
            .map_or(0, |range| range.start.saturating_sub(title.len() + 1))
    }
}

fn unit(vector: &[f32]) -> impl Iterator<Item = f32> + '_ {
    let norm = vector.iter().map(|&n| f64::from(n).powi(2)).sum::<f64>().sqrt();
    vector.iter().map(move |&n| (f64::from(n) / norm) as f32)
}

#[derive(Default)]
pub(crate) struct Queries(Mutex<VecDeque<Cached>>);

struct Cached {
    digest: Vec<u8>,
    expires: Instant,
    vector: Arc<OnceCell<Option<Arc<Vec<f32>>>>>,
}

pub(crate) struct Query {
    model: Vec<u8>,
    vector: Arc<Vec<f32>>,
}

impl Query {
    pub(crate) async fn embed(text: &str) -> Option<Self> {
        let model = Embeddings::index_key()?;
        let queries = laravel::resolve::<Queries>().await.ok()?;
        let digest = secrets::digest(text.trim());
        let cell = {
            let now = Instant::now();
            let mut cache = queries.0.lock().ok()?;
            if let Some(hit) = cache.iter().find(|v| v.digest == digest && v.expires > now) {
                hit.vector.clone()
            } else {
                let vector = Arc::new(OnceCell::new());
                cache.truncate(127);
                cache.push_front(Cached {
                    digest,
                    expires: now + Duration::from_secs(30),
                    vector: vector.clone(),
                });
                vector
            }
        };
        let vector = cell
            .get_or_init(|| async {
                let batch = Embeddings::for_texts(vec![text.trim().to_owned()]);
                let response = tokio::time::timeout(Duration::from_secs(2), batch.generate())
                    .await
                    .ok()?
                    .ok()?;
                Some(Arc::new(unit(response.first()?).collect::<Vec<_>>()))
            })
            .await
            .clone()?;
        Some(Self { model, vector })
    }

    pub(super) async fn matches(&self, visible: db::Builder) -> laravel::Result<HashMap<i64, Match>> {
        let minimum = laravel::config().section::<EmbeddingSettings>().minimum_similarity(0.0);
        let mut matches = HashMap::new();
        let mut rows = visible
            .filter(
                col("embedding_model").eq(self.model.clone())
                    & col("embedding_dimensions").eq(self.vector.len() as i32),
            )
            .select(["number", "text_version", "embedding_vectors"])
            .cursor::<(i64, i32, Vec<u8>)>();
        while let Some((number, version, bytes)) = rows.try_next().await? {
            let mut best = minimum;
            for (fragment, chunk) in bytes.chunks_exact(self.vector.len() * 4).enumerate() {
                let score = chunk
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .zip(self.vector.iter())
                    .map(|(raw, &q)| {
                        let n = f32::from_le_bytes(*raw);
                        f64::from(n) * f64::from(q)
                    })
                    .sum::<f64>();
                if score.is_finite() && score >= best {
                    best = score;
                    matches.insert(
                        number,
                        Match {
                            version,
                            score,
                            fragment,
                        },
                    );
                }
            }
        }
        Ok(matches)
    }
}
