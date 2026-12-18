use std::collections::HashMap;

use laravel::db::{self, Json, col};
use laravel::errors::Status;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::access::{NoteOperation, NotePermit, Refusal, SpaceOperation, SpacePermit, SpaceRule, Stamp};
use crate::actions::attachments::{self, File};
use crate::actions::citations::{self, Citable, Citation};
use crate::actions::trash::Mover;
use crate::models::{Client, Member, MemberKind, Note, NoteVersion, Receipt};

pub mod cards;

const SESSION_MICROSECONDS: i64 = 600_000_000;
const FRESH_MICROSECONDS: i64 = 300_000_000;

#[derive(Debug, thiserror::Error, Status)]
pub enum Rejected {
    #[error("This save was already sent with other content.")]
    #[status(409)]
    Reused,
}

#[derive(Clone, Serialize)]
pub struct Writer {
    pub name: String,
    pub kind: MemberKind,
    pub client: Client,
}

#[derive(Serialize)]
pub struct Row {
    pub assignee_has_access: bool,
    pub card: cards::Card,
    pub number: i64,
    pub title: String,
    pub tags: Vec<String>,
    pub by: Writer,
    pub at: Timestamp,
    pub fresh: bool,
    pub guide: bool,
    pub files: i64,
}

#[derive(Serialize)]
pub struct Shown {
    pub states: Vec<crate::models::State>,
    pub assignees: Vec<cards::Assignee>,
    pub assignee_has_access: bool,
    pub card: cards::Card,
    pub number: i64,
    pub space: Uuid,
    pub title: String,
    pub body: String,
    pub tags: Vec<String>,
    pub text_version: i32,
    pub origin: Writer,
    pub created_at: Timestamp,
    pub by: Writer,
    pub at: Timestamp,
    pub can_write: bool,
    pub trashed: Option<InTrash>,
    pub citations: Vec<Citation>,
    pub cited_by: Vec<Citable>,
    pub files: Vec<File>,
}

#[derive(Serialize)]
pub struct InTrash {
    pub by: Mover,
    pub at: Timestamp,
}

#[derive(Serialize)]
pub struct Saved {
    pub number: i64,
    pub text_version: i32,
    pub title: String,
    pub body: String,
    pub tags: Vec<String>,
    pub by: Writer,
    pub at: Timestamp,
    pub new_version: bool,
    pub superseded: bool,
    pub also_changed_by: Vec<Writer>,
    pub citations: Vec<Citation>,
}

#[derive(db::FromRow)]
struct ListedNote {
    id: Uuid,
    number: i64,
    title: String,
    tags: Json<Vec<String>>,
    text_by: i64,
    text_client: Client,
    text_at: Timestamp,
    card_version: i32,
    state: Option<i32>,
    assignee: Option<i64>,
    due: Option<Date>,
    external_reference: Option<String>,
}

pub struct ListNotes {
    pub space: Uuid,
}

impl SpaceOperation for ListNotes {
    type Output = Vec<Row>;

    const RULE: SpaceRule = SpaceRule::Read;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Vec<Row>> {
        let stamp = permit.stamp();
        let guide = permit.space().guide_note;
        let mut notes = db::table("notes")
            .select([
                "id",
                "number",
                "title",
                "tags",
                "text_by",
                "text_client",
                "text_at",
                "card_version",
                "state",
                "assignee",
                "due",
                "external_reference",
            ])
            .filter(col("space_id").eq(permit.space().id) & col("trashed_at").is_null())
            .order_by(col("text_at").desc())
            .order_by(col("number").desc())
            .get::<ListedNote>()
            .await?;
        notes.sort_by_key(|note| Some(note.number) != guide);
        let readers = permit
            .readers_among(notes.iter().filter_map(|n| n.assignee).collect())
            .await?;
        let members = members(
            notes
                .iter()
                .flat_map(|note| [note.text_by].into_iter().chain(note.assignee)),
        )
        .await?;
        let files = attachments::counts(permit.space().id).await?;

        Ok(notes
            .into_iter()
            .map(|note| Row {
                files: files.get(&note.id).copied().unwrap_or(0),
                assignee_has_access: note.assignee.is_none_or(|id| readers.contains(&id)),
                card: cards::Card::new(
                    note.card_version,
                    note.state,
                    note.assignee,
                    note.due,
                    note.external_reference,
                    &members,
                ),
                by: writer(&members, note.text_by, note.text_client),
                fresh: note.text_by != stamp.author()
                    && (0..FRESH_MICROSECONDS).contains(&(stamp.at().as_microsecond() - note.text_at.as_microsecond())),
                number: note.number,
                title: note.title,
                tags: note.tags.0,
                guide: Some(note.number) == guide,
                at: note.text_at,
            })
            .collect())
    }
}

pub struct ShowNote {
    pub number: i64,
}

impl NoteOperation for ShowNote {
    type Output = Shown;

    const RULE: SpaceRule = SpaceRule::Read;
    const REACHES_TRASH: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Shown> {
        let can_write = permit.may(SpaceRule::Write) && permit.note().trashed_at.is_none();
        let states = permit.space().states.0.clone();
        let assignees = if can_write {
            cards::assignees(&permit).await?
        } else {
            vec![]
        };
        let note = permit.note();
        let assignee_has_access = match note.assignee {
            Some(id) if can_write => assignees.iter().any(|person| person.id == id),
            Some(id) => permit.can_assign(id).await?,
            None => true,
        };
        let citations = citations::resolve(permit.readable_spaces(), &note.body).await?;
        let cited_by = citations::citers(permit.readable_spaces(), note.number).await?;
        let files = attachments::of(note).await?;
        let note = permit.into_note();
        let members = members(
            [note.created_by, note.text_by]
                .into_iter()
                .chain(note.trashed_by)
                .chain(note.assignee),
        )
        .await?;
        let trashed = note.trashed_by.zip(note.trashed_at).map(|(by, at)| InTrash {
            by: Mover {
                name: members[&by].name.clone(),
                kind: members[&by].kind,
            },
            at,
        });

        Ok(Shown {
            states,
            assignees,
            assignee_has_access,
            card: cards::Card::of(&note, &members),
            origin: writer(&members, note.created_by, note.created_client),
            by: writer(&members, note.text_by, note.text_client),
            number: note.number,
            space: note.space_id,
            title: note.title,
            body: note.body,
            tags: note.tags.0,
            text_version: note.text_version,
            created_at: note.created_at,
            at: note.text_at,
            can_write,
            trashed,
            citations,
            cited_by,
            files,
        })
    }
}

#[derive(Serialize)]
struct Edition {
    text_version: i32,
    by: Writer,
    at: Timestamp,
}

#[derive(Serialize)]
pub struct Snapshot {
    #[serde(flatten)]
    edition: Edition,
    title: String,
    body: String,
    tags: Vec<String>,
    citations: Vec<Citation>,
}

#[derive(Serialize)]
pub struct History {
    states: Vec<crate::models::State>,
    cards: Vec<cards::Revision>,
    current: Snapshot,
    earlier: Vec<Edition>,
}

fn archived_texts(note: &Note) -> db::Builder {
    db::table("note_versions")
        .select([col("id").max()])
        .filter(col("note_id").eq(note.id) & col("text_version").lt(note.text_version))
        .group_by(["text_version"])
}

fn completed_sessions(note: &Note) -> db::Builder {
    db::table("note_versions")
        .select([col("text_version").max()])
        .filter(col("note_id").eq(note.id) & col("text_group").lt(note.text_group))
        .group_by(["text_group"])
}

pub struct ListVersions {
    pub number: i64,
}

impl NoteOperation for ListVersions {
    type Output = History;

    const RULE: SpaceRule = SpaceRule::Read;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<History> {
        let note = permit.note();
        let states = permit.space().states.0.clone();
        let cards = cards::history(note, 1).await?;
        let rows = db::table("note_versions")
            .filter(col("id").is_in(archived_texts(note)) & col("text_version").is_in(completed_sessions(note)))
            .select(["text_version", "text_by", "text_client", "text_at"])
            .order_by(col("text_version").desc())
            .get::<(i32, i64, Client, Timestamp)>()
            .await?;
        let members = members(rows.iter().map(|row| row.1).chain([note.text_by])).await?;
        let earlier = rows
            .into_iter()
            .map(|(text_version, author, client, at)| Edition {
                text_version,
                by: writer(&members, author, client),
                at,
            })
            .collect();
        let citations = citations::resolve(permit.readable_spaces(), &note.body).await?;
        let note = permit.into_note();
        let current = Snapshot {
            edition: Edition {
                text_version: note.text_version,
                by: writer(&members, note.text_by, note.text_client),
                at: note.text_at,
            },
            title: note.title,
            body: note.body,
            tags: note.tags.0,
            citations,
        };

        Ok(History {
            states,
            current,
            earlier,
            cards,
        })
    }
}

pub struct ShowVersion {
    pub number: i64,
    pub version: i32,
}

impl NoteOperation for ShowVersion {
    type Output = Snapshot;

    const RULE: SpaceRule = SpaceRule::Read;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Snapshot> {
        let note = permit.note();
        let saved = NoteVersion::query()
            .filter(
                NoteVersion::id.is_in(archived_texts(note))
                    & NoteVersion::text_version.eq(self.version)
                    & NoteVersion::text_version.is_in(completed_sessions(note)),
            )
            .first()
            .await?
            .ok_or(Refusal::NotFound)?;
        let members = members([saved.text_by]).await?;
        let citations = citations::resolve(permit.readable_spaces(), &saved.body).await?;

        Ok(Snapshot {
            edition: Edition {
                text_version: saved.text_version,
                by: writer(&members, saved.text_by, saved.text_client),
                at: saved.text_at,
            },
            title: saved.title,
            body: saved.body,
            tags: saved.tags.0,
            citations,
        })
    }
}

pub struct CreateNote {
    pub space: Uuid,
    pub opening: Uuid,
    pub request: Uuid,
    pub title: String,
    pub body: String,
    pub tags: Vec<String>,
}

impl SpaceOperation for CreateNote {
    type Output = Saved;

    const RULE: SpaceRule = SpaceRule::Read;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Saved> {
        let last: i64 = db::table("note_counter")
            .filter(col("id").eq(1))
            .lock_for_update()
            .value("last")
            .await?
            .ok_or_else(|| laravel::abort(500))?;
        let stamp = Stamp::by(permit.actor(), laravel::now().timestamp());
        let key_digest = digest(&("create", stamp.author(), self.request));
        let input_digest = digest(&(self.space, &self.title, &self.body, &self.tags));

        if let Some(receipt) = receipt(&key_digest, &input_digest).await? {
            let note = match receipt.note_id {
                Some(id) => {
                    Note::query()
                        .filter(Note::id.eq(id) & Note::space_id.eq(self.space) & Note::trashed_at.is_null())
                        .first()
                        .await?
                }
                None => None,
            };
            let Some(note) = note else {
                return Err(Refusal::NotFound.into());
            };
            return answer(note, &receipt, stamp.author(), permit.readable_spaces()).await;
        }

        if !permit.may(SpaceRule::Write) {
            return Err(Refusal::NotOnList.into());
        }

        let number = last + 1;
        db::table("note_counter")
            .filter(col("id").eq(1))
            .increment("last", 1)
            .await?;
        let note = create!(Note {
            number,
            space_id: self.space,
            created_by: stamp.author(),
            created_client: stamp.client(),
            title: self.title,
            body: self.body,
            tags: Json(self.tags),
            text_version: 1,
            text_group: 1,
            text_by: stamp.author(),
            text_client: stamp.client(),
            text_at: stamp.at(),
            text_opening: self.opening,
        })
        .await?;
        citations::record(&note).await?;
        let receipt = create!(Receipt {
            key_digest,
            input_digest,
            note_id: note.id,
            text_version: 1,
            seen_text: 0,
            wrote: true,
        })
        .await?;

        answer(note, &receipt, stamp.author(), permit.readable_spaces()).await
    }
}

pub struct SaveNote {
    pub number: i64,
    pub opening: Uuid,
    pub request: Uuid,
    pub seen_text: i32,
    pub title: String,
    pub body: String,
    pub tags: Vec<String>,
}

impl NoteOperation for SaveNote {
    type Output = Saved;

    const RULE: SpaceRule = SpaceRule::Write;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Saved> {
        let stamp = permit.stamp();
        let readable = permit.readable_spaces();
        let mut note = permit.into_note();
        let key_digest = digest(&("save", stamp.author(), note.id, self.request));
        let input_digest = digest(&(&self.title, &self.body, &self.tags));

        if let Some(receipt) = receipt(&key_digest, &input_digest).await? {
            return answer(note, &receipt, stamp.author(), readable).await;
        }

        let wrote = note.title != self.title || note.body != self.body || note.tags.0 != self.tags;
        if wrote {
            let continues = note.text_client == Client::Web
                && stamp.client() == Client::Web
                && note.text_by == stamp.author()
                && note.text_opening == Some(self.opening)
                && (0..SESSION_MICROSECONDS).contains(&(stamp.at().as_microsecond() - note.text_at.as_microsecond()));
            let text_version = note.text_version + 1;
            let body_changed = note.body != self.body;

            archive(&note).await?;
            update!(note {
                title: self.title,
                body: self.body,
                tags: Json(self.tags),
                text_version,
                text_group: if continues { note.text_group } else { text_version },
                text_by: stamp.author(),
                text_client: stamp.client(),
                text_at: stamp.at(),
                text_opening: self.opening,
            })
            .await?;
            if body_changed {
                citations::record(&note).await?;
            }
        }
        let receipt = create!(Receipt {
            key_digest,
            input_digest,
            note_id: note.id,
            text_version: note.text_version,
            seen_text: self.seen_text,
            wrote,
        })
        .await?;

        answer(note, &receipt, stamp.author(), readable).await
    }
}

pub struct LeaveNote {
    pub number: i64,
    pub opening: Uuid,
}

impl NoteOperation for LeaveNote {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const REACHES_TRASH: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<()> {
        let author = permit.stamp().author();
        let mut note = permit.into_note();
        if note.text_by == author && note.text_opening == Some(self.opening) {
            update!(note {
                text_opening: None::<Uuid>
            })
            .await?;
        }

        Ok(())
    }
}

async fn receipt(key_digest: &[u8], input_digest: &[u8]) -> laravel::Result<Option<Receipt>> {
    let Some(receipt) = Receipt::query()
        .filter(Receipt::key_digest.eq(key_digest.to_vec()))
        .first()
        .await?
    else {
        return Ok(None);
    };
    if receipt.input_digest != input_digest {
        return Err(Rejected::Reused.into());
    }

    Ok(Some(receipt))
}

async fn archive(note: &Note) -> laravel::Result<()> {
    create!(NoteVersion {
        note_id: note.id,
        title: &note.title,
        body: &note.body,
        tags: note.tags.clone(),
        text_version: note.text_version,
        text_group: note.text_group,
        text_by: note.text_by,
        text_client: note.text_client,
        text_at: note.text_at,
        text_opening: note.text_opening,
        card_version: note.card_version,
        state: note.state,
        assignee: note.assignee,
        due: note.due,
        external_reference: note.external_reference.clone(),
        card_by: note.card_by,
        card_client: note.card_client,
        card_at: note.card_at,
    })
    .await?;

    Ok(())
}

struct Text {
    version: i32,
    group: i32,
    title: String,
    body: String,
    tags: Vec<String>,
    by: i64,
    client: Client,
    at: Timestamp,
}

impl From<Note> for Text {
    fn from(note: Note) -> Self {
        Text {
            version: note.text_version,
            group: note.text_group,
            title: note.title,
            body: note.body,
            tags: note.tags.0,
            by: note.text_by,
            client: note.text_client,
            at: note.text_at,
        }
    }
}

impl From<NoteVersion> for Text {
    fn from(version: NoteVersion) -> Self {
        Text {
            version: version.text_version,
            group: version.text_group,
            title: version.title,
            body: version.body,
            tags: version.tags.0,
            by: version.text_by,
            client: version.text_client,
            at: version.text_at,
        }
    }
}

async fn answer(note: Note, receipt: &Receipt, author: i64, readable: db::Builder) -> laravel::Result<Saved> {
    let number = note.number;
    let version = receipt.text_version;
    let superseded = note.text_version > version;
    let earlier = if receipt.seen_text < version - 1 {
        db::table("note_versions")
            .filter(
                col("note_id").eq(note.id)
                    & col("text_version").gt(receipt.seen_text)
                    & col("text_version").lt(version)
                    & col("text_by").ne(author),
            )
            .select(["text_version", "text_by", "text_client"])
            .distinct()
            .order_by(col("text_version").asc())
            .get::<(i32, i64, Client)>()
            .await?
    } else {
        Vec::new()
    };
    let text = if note.text_version == version {
        Text::from(note)
    } else {
        let saved = NoteVersion::query()
            .filter(NoteVersion::note_id.eq(note.id) & NoteVersion::text_version.eq(version))
            .first()
            .await?
            .ok_or_else(|| laravel::abort(500))?;
        Text::from(saved)
    };

    let last = (text.by != author && version > receipt.seen_text).then_some((version, text.by, text.client));
    let mut others: Vec<(i64, Client)> = Vec::new();
    for (_, by, client) in earlier.into_iter().chain(last) {
        others.retain(|(member, _)| *member != by);
        others.push((by, client));
    }
    let members = members(others.iter().map(|(member, _)| *member).chain([text.by])).await?;
    let citations = citations::resolve(readable, &text.body).await?;

    Ok(Saved {
        number,
        text_version: text.version,
        by: writer(&members, text.by, text.client),
        at: text.at,
        new_version: receipt.wrote && text.group == version,
        superseded,
        also_changed_by: others
            .into_iter()
            .map(|(member, client)| writer(&members, member, client))
            .collect(),
        citations,
        title: text.title,
        body: text.body,
        tags: text.tags,
    })
}

pub(super) async fn members(ids: impl IntoIterator<Item = i64>) -> laravel::Result<HashMap<i64, Member>> {
    let mut ids: Vec<i64> = ids.into_iter().collect();
    ids.sort_unstable();
    ids.dedup();

    Ok(Member::query()
        .filter(Member::id.is_in(ids))
        .get()
        .await?
        .into_iter()
        .map(|member| (member.id, member))
        .collect())
}

pub(super) fn writer(members: &HashMap<i64, Member>, id: i64, client: Client) -> Writer {
    let member = &members[&id];

    Writer {
        name: member.name.clone(),
        kind: member.kind,
        client,
    }
}

fn digest(value: &impl Serialize) -> Vec<u8> {
    let bytes = serde_json::to_vec(value).expect("note digests serialize plain values");

    Sha256::digest(bytes).to_vec()
}
