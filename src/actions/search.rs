use std::collections::{BTreeMap, BTreeSet};

use laravel::db::{self, Json, col};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::time::civil::Date;
use pulldown_cmark::{Event, Options, Parser, TagEnd};
use serde::Serialize;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

use crate::access::{self, Evidence, NoteOperation, NotePermit, Operation, Permit, Rule, SpaceRule};
use crate::actions::{citations, notes, notes::cards::Assignee};
use crate::config::embeddings::EmbeddingSettings;
use crate::models::{Community, Note, Space, State};

pub(super) mod agent;
pub mod semantic;

const MAX_LEXEME_BYTES: usize = 2000;
const MAX_TSVECTOR_BYTES: usize = 900_000;
const MAX_TSVECTOR_TOKENS: usize = 200_000;

#[derive(Serialize)]
pub struct FindNotes {
    #[serde(skip)]
    pub(crate) meaning: Option<semantic::Query>,
    pub query: String,
    pub space: Option<Uuid>,
    pub tag: Option<String>,
    pub state: Option<String>,
    pub assignee: Option<i64>,
    pub from: Option<Date>,
    pub to: Option<Date>,
    pub reference: Option<String>,
}

#[derive(Serialize)]
pub struct Results {
    community: String,
    spaces: BTreeMap<Uuid, SearchSpace>,
    tags: BTreeSet<String>,
    assignees: BTreeMap<i64, Assignee>,
    hits: Vec<Hit>,
}

#[derive(Serialize)]
struct SearchSpace {
    name: String,
    purpose: Option<String>,
    states: Vec<State>,
}

#[derive(db::FromRow)]
struct Candidate {
    text_version: i32,
    number: i64,
    space_id: Uuid,
    state: Option<i32>,
    title: String,
    body: String,
    tags: Json<Vec<String>>,
}

#[derive(Serialize)]
struct Hit {
    #[serde(skip)]
    meaning_only_score: Option<f64>,
    number: i64,
    title: String,
    space: Uuid,
    excerpt: String,
    tags: Vec<String>,
    finished: bool,
}

fn search_spaces(spaces: Vec<Space>) -> BTreeMap<Uuid, SearchSpace> {
    spaces
        .into_iter()
        .map(|space| {
            (
                space.id,
                SearchSpace {
                    name: space.name,
                    purpose: space.purpose,
                    states: space.states.0,
                },
            )
        })
        .collect()
}

fn current_notes() -> db::Builder {
    db::table("notes").filter(col("trashed_at").is_null())
}

struct Prepare<'a>(&'a FindNotes);

impl Operation for Prepare<'_> {
    type Output = bool;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<bool> {
        self.0.has_index(permit.readable_spaces()).await
    }
}

impl Operation for FindNotes {
    type Output = Results;
    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Results> {
        let community = Community::query().first_or_fail().await?.name;
        let spaces = search_spaces(
            Space::query()
                .filter(Space::id.is_in(permit.readable_spaces()))
                .get()
                .await?,
        );
        let visible = current_notes().filter(col("space_id").is_in(permit.readable_spaces()));
        let choices = visible
            .clone()
            .select(["tags", "assignee"])
            .distinct()
            .get::<(Json<Vec<String>>, Option<i64>)>()
            .await?;
        let assignees = notes::members(choices.iter().filter_map(|row| row.1))
            .await?
            .into_iter()
            .map(|(id, member)| (id, Assignee::from(member)))
            .collect();
        let tags = choices.into_iter().flat_map(|(tags, _)| tags.0).collect();
        let hits = if self.query.trim().is_empty() && !self.filtered() {
            Vec::new()
        } else {
            let query = self.query.trim();
            let preferred = query
                .bytes()
                .all(|b| b.is_ascii_digit())
                .then(|| query.parse().ok())
                .flatten();
            self.hits(visible, &spaces, None, preferred).await?
        };
        Ok(Results {
            community,
            spaces,
            tags,
            assignees,
            hits,
        })
    }
}

impl FindNotes {
    pub(crate) async fn run(mut self, evidence: Evidence) -> laravel::Result<Results> {
        if self.by_meaning() && access::execute(evidence.clone(), Prepare(&self)).await? {
            self.meaning = semantic::Query::embed(&self.query).await;
        }
        access::execute(evidence, self).await
    }

    fn by_meaning(&self) -> bool {
        crate::services::embeddings::Embeddings::index_key().is_some()
            && Terms::new(&self.query).is_some_and(|t| t.number.is_none() && !t.words.is_empty())
    }

    async fn has_index(&self, spaces: db::Builder) -> laravel::Result<bool> {
        let Some(model) = crate::services::embeddings::Embeddings::index_key() else {
            return Ok(false);
        };
        current_notes()
            .filter(col("space_id").is_in(spaces))
            .filter(col("space_id").eq_if_some(self.space))
            .filter(col("embedding_model").eq(model))
            .exists()
            .await
    }

    async fn hits(
        &self,
        visible: db::Builder,
        spaces: &BTreeMap<Uuid, SearchSpace>,
        category: Option<&str>,
        preferred: Option<i64>,
    ) -> laravel::Result<Vec<Hit>> {
        let mut hits = Vec::new();
        let Some(terms) = Terms::new(&self.query) else {
            return Ok(hits);
        };
        if terms.words.is_empty() && terms.number.is_none() && !self.query.trim().is_empty() {
            return Ok(hits);
        }

        let vector_query = (!terms.words.is_empty()).then(|| tsquery(&terms.words));
        let candidates = visible
            .filter(col("number").eq_if_some(terms.number))
            .filter(col("space_id").eq_if_some(self.space))
            .filter(col("assignee").eq_if_some(self.assignee))
            .filter(col("external_reference").eq_if_some(self.reference.as_deref().map(str::trim)))
            .filter(self.tag.as_deref().map(|tag| col("tags").json_contains(tag)))
            .filter(self.from.map(|from| col("due").ge(from)))
            .filter(self.to.map(|to| col("due").le(to)))
            .filter((self.state.is_some() || category.is_some()).then(|| col("state").is_not_null()));
        let matches = match &self.meaning {
            Some(query) => query.matches(candidates.clone()).await?,
            None => Default::default(),
        };
        let mut rows = candidates
            .filter(vector_query.map(|query| {
                let words = db::raw!("(search_vector IS NULL OR search_vector @@ {query}::tsquery)");
                words | col("number").is_in(matches.keys().copied().chain(preferred).collect::<Vec<_>>())
            }))
            .order_by(col("text_at").desc())
            .order_by(col("number").desc())
            .select(["number", "space_id", "state", "title", "body", "tags", "text_version"])
            .cursor::<Candidate>();
        let mut strongest = 0.0_f64;
        while let Some(note) = rows.try_next().await? {
            let Some(space) = spaces.get(&note.space_id) else {
                continue;
            };
            let state = space.states.iter().find(|state| Some(state.id) == note.state);
            if !self.includes(state) || category.is_some_and(|wanted| state.is_none_or(|s| s.category() != wanted)) {
                continue;
            }
            let exact = preferred == Some(note.number);
            let required = if exact { &Terms::default() } else { &terms };
            let similar = matches.get(&note.number).filter(|m| m.version == note.text_version);
            if let Some(hit) = required.hit(note, state.is_some_and(|s| s.is_finished()), similar) {
                if let Some(matched) = similar {
                    strongest = strongest.max(matched.score);
                }
                if exact {
                    hits.insert(0, hit);
                } else {
                    hits.push(hit);
                }
            }
        }
        if strongest > 0.0 {
            let minimum = laravel::config()
                .section::<EmbeddingSettings>()
                .minimum_similarity(strongest);
            hits.retain(|hit| hit.meaning_only_score.is_none_or(|score| score >= minimum));
        }
        Ok(hits)
    }

    fn filtered(&self) -> bool {
        self.space.is_some()
            || self.tag.is_some()
            || self.state.is_some()
            || self.assignee.is_some()
            || self.from.is_some()
            || self.to.is_some()
            || self.reference.is_some()
    }

    fn includes(&self, state: Option<&State>) -> bool {
        self.state.as_deref().is_none_or(|wanted| {
            state.is_some_and(|s| match wanted {
                "finished" => s.is_finished(),
                "pending" => !s.is_finished(),
                id => self.space.is_some() && id.parse() == Ok(s.id),
            })
        })
    }
}

#[derive(Default)]
struct Terms {
    words: Vec<String>,
    number: Option<i64>,
}

impl Terms {
    fn new(query: &str) -> Option<Self> {
        let mut terms = Self::default();
        for part in query.split_whitespace() {
            if let Some(digits) = part.strip_prefix('#')
                && !digits.is_empty()
                && digits.bytes().all(|b| b.is_ascii_digit())
            {
                let number = digits.parse().ok()?;
                if terms.number.is_some_and(|n| n != number) {
                    return None;
                }
                terms.number = Some(number);
            } else {
                terms.words.extend(words(&fold(part)).map(str::to_owned));
            }
        }
        Some(terms)
    }

    fn hit(&self, note: Candidate, finished: bool, similar: Option<&semantic::Match>) -> Option<Hit> {
        let body = plain(&note.body);
        let mut missing: Vec<_> = self.words.iter().map(String::as_str).collect();
        let mut first = None;
        for (offset, word) in positions(&note.title)
            .map(|(_, word)| (None, word))
            .chain(positions(&body).map(|(offset, word)| (Some(offset), word)))
        {
            if missing.is_empty() {
                break;
            }
            let word = fold(word);
            missing.retain(|term| {
                if word.starts_with(term) {
                    if first.is_none() {
                        first = offset;
                    }
                    false
                } else {
                    true
                }
            });
        }
        let mut tags = vec![];
        for tag in note.tags.0 {
            if missing.is_empty() {
                break;
            }
            let before = missing.len();
            let normalized = fold(&tag);
            missing.retain(|term| !words(&normalized).any(|word| word.starts_with(term)));
            if missing.len() < before {
                tags.push(tag);
            }
        }
        let meaning_only_score = if missing.is_empty() {
            None
        } else {
            let matched = similar?;
            first = Some(matched.offset(&note.title, &body));
            tags.clear();
            Some(matched.score)
        };
        Some(Hit {
            meaning_only_score,
            number: note.number,
            title: note.title,
            space: note.space_id,
            excerpt: excerpt(&body, first.unwrap_or_default()),
            tags,
            finished,
        })
    }
}

fn plain(markdown: &str) -> String {
    let mut text = String::new();
    for event in Parser::new_ext(
        markdown,
        Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS | Options::ENABLE_STRIKETHROUGH,
    ) {
        match event {
            Event::Text(s) | Event::Code(s) => text.push_str(&s),
            Event::SoftBreak
            | Event::HardBreak
            | Event::Rule
            | Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::TableCell | TagEnd::CodeBlock,
            ) => text.push(' '),
            _ => {}
        }
    }
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn words(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !c.is_alphanumeric() && !is_combining_mark(c))
        .filter(|word| !word.is_empty())
}

fn positions(text: &str) -> impl Iterator<Item = (usize, &str)> {
    words(text).map(|word| (text.substr_range(word).unwrap().start, word))
}

pub(super) fn fold(text: &str) -> String {
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .collect()
}

fn truncate_lexeme(token: &str) -> &str {
    if token.len() <= MAX_LEXEME_BYTES {
        token
    } else {
        &token[..token.floor_char_boundary(MAX_LEXEME_BYTES)]
    }
}

fn index_payload(title: &str, body: &str, tags: &[String]) -> Option<String> {
    let body = plain(body);
    let mut tokens = BTreeSet::new();
    let title_folded = fold(title);
    let body_folded = fold(&body);
    for token in words(&title_folded).chain(words(&body_folded)) {
        tokens.insert(truncate_lexeme(token).to_owned());
    }
    for tag in tags {
        let tag_folded = fold(tag);
        for token in words(&tag_folded) {
            tokens.insert(truncate_lexeme(token).to_owned());
        }
    }
    if tokens.len() > MAX_TSVECTOR_TOKENS || tokens.iter().map(String::len).sum::<usize>() > MAX_TSVECTOR_BYTES {
        return None;
    }
    Some(tokens.into_iter().collect::<Vec<_>>().join(" "))
}

pub(crate) async fn index(note: &Note) -> laravel::Result<()> {
    let id = note.id;
    let version = note.text_version;
    match index_payload(&note.title, &note.body, &note.tags.0) {
        Some(tokens) => {
            db::query!(
                "UPDATE notes
                    SET search_vector = array_to_tsvector(string_to_array({tokens}::text, ' ')),
                        search_vector_version = {version}
                    WHERE id = {id} AND text_version = {version}"
            )
            .update()
            .await?;
        }
        None => {
            db::query!(
                "UPDATE notes
                    SET search_vector = NULL,
                        search_vector_version = {version}
                    WHERE id = {id} AND text_version = {version}"
            )
            .update()
            .await?;
        }
    }
    Ok(())
}

pub(crate) async fn index_in(
    db: &db::Connection,
    id: Uuid,
    version: i32,
    title: &str,
    body: &str,
    tags: &[String],
) -> laravel::Result<()> {
    match index_payload(title, body, tags) {
        Some(tokens) => {
            db::query!(
                db,
                "UPDATE notes
                    SET search_vector = array_to_tsvector(string_to_array({tokens}::text, ' ')),
                        search_vector_version = {version}
                    WHERE id = {id} AND text_version = {version}"
            )
            .update()
            .await?;
        }
        None => {
            db::query!(
                db,
                "UPDATE notes
                    SET search_vector = NULL,
                        search_vector_version = {version}
                    WHERE id = {id} AND text_version = {version}"
            )
            .update()
            .await?;
        }
    }
    Ok(())
}

pub(super) fn tsquery<I, S>(terms: I) -> String
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut unique = BTreeSet::new();
    for term in terms {
        let token = truncate_lexeme(term.as_ref());
        if !token.is_empty() {
            unique.insert(token.to_owned());
        }
    }
    unique
        .into_iter()
        .map(|token| {
            let escaped = token.replace('\\', "\\\\").replace('\'', "''");
            format!("'{escaped}':*")
        })
        .collect::<Vec<_>>()
        .join(" & ")
}

fn excerpt(body: &str, offset: usize) -> String {
    let start = body[..offset].char_indices().rev().nth(48).map_or(0, |(i, _)| i);
    let mut excerpt = body[start..].chars().take(160).collect::<String>();
    if start + excerpt.len() < body.len() {
        excerpt.push('…');
    }
    if start > 0 {
        excerpt.insert(0, '…');
    }
    excerpt
}

pub struct Preview {
    pub number: i64,
}

#[derive(Serialize)]
pub struct Reading {
    community: String,
    number: i64,
    space: String,
    title: String,
    body: String,
    tags: Vec<String>,
    finished: bool,
    citations: Vec<citations::Citation>,
}

impl NoteOperation for Preview {
    type Output = Reading;
    const RULE: SpaceRule = SpaceRule::Read;
    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Reading> {
        let space = permit.space().name.clone();
        let finished = permit
            .space()
            .states
            .0
            .iter()
            .any(|s| Some(s.id) == permit.note().state && s.is_finished());
        let citations = citations::resolve(permit.readable_spaces(), &permit.note().body).await?;
        let note = permit.into_note();
        Ok(Reading {
            community: Community::query().first_or_fail().await?.name,
            number: note.number,
            space,
            title: note.title,
            body: note.body,
            tags: note.tags.0,
            finished,
            citations,
        })
    }
}
