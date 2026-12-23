use std::collections::{HashMap, HashSet};

use laravel::db::{self, Json, col};
use laravel::errors::Status;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::access::{
    NoteAccess, NoteOperation, NotePermit, NoteStamp, Reached, Refusal, SpaceOperation, SpacePermit, SpaceRule, Stamp,
};
use crate::actions::attachments::{self, File};
use crate::actions::citations::{self, Citable, Citation};
use crate::actions::trash::Mover;
use crate::models::{Member, MemberKind, Note, NoteVersion, Receipt};

pub mod board;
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
    pub client: String,
}

#[derive(Serialize)]
pub struct Row {
    pub position: Option<i64>,
    pub movement: Option<Uuid>,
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
    pub inbox: Option<super::inbox::PersonalRequest>,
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
    pub removed_files: Vec<attachments::RemovedFile>,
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
    position: Option<i64>,
    movement: Option<Uuid>,
    id: Uuid,
    number: i64,
    title: String,
    tags: Json<Vec<String>>,
    text_by: i64,
    text_client: String,
    text_at: Timestamp,
    card_version: i32,
    state: Option<i32>,
    assignee: Option<i64>,
    due: Option<Date>,
    external_reference: Option<String>,
}

pub(super) async fn list(
    reached: &Reached,
    stamp: Stamp,
    known: &mut HashMap<i64, Member>,
    precomputed_readers: Option<&HashSet<i64>>,
) -> laravel::Result<Vec<Row>> {
    let guide = reached.space.guide_note;
    let mut notes = db::table("notes")
        .left_join(
            "board_positions",
            col("board_space").eq(col("space_id"))
                & col("board_state").eq(col("state"))
                & col("board_number").eq(col("number")),
        )
        .select([
            "position",
            "movement",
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
        .filter(col("space_id").eq(reached.space.id) & col("trashed_at").is_null())
        .order_by(col("text_at").desc())
        .order_by(col("number").desc())
        .get::<ListedNote>()
        .await?;
    if notes.is_empty() {
        return Ok(Vec::new());
    }
    notes.sort_by_key(|note| Some(note.number) != guide);
    let computed_readers;
    let readers = match precomputed_readers {
        Some(readers) => readers,
        None => {
            computed_readers = reached
                .readers_among(member_ids(notes.iter().filter_map(|n| n.assignee)))
                .await?;
            &computed_readers
        }
    };
    fill_members(
        known,
        notes
            .iter()
            .flat_map(|note| [note.text_by].into_iter().chain(note.assignee)),
    )
    .await?;
    let files = attachments::counts(reached.space.id).await?;

    Ok(notes
        .into_iter()
        .map(|note| Row {
            position: note.position,
            movement: note.movement,
            files: files.get(&note.id).copied().unwrap_or(0),
            assignee_has_access: note.assignee.is_none_or(|id| readers.contains(&id)),
            card: cards::Card::new(
                note.card_version,
                note.state,
                note.assignee,
                note.due,
                note.external_reference,
                known,
            ),
            by: writer(known, note.text_by, note.text_client),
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

pub struct ShowNote {
    pub number: i64,
}

impl NoteOperation for ShowNote {
    type Output = (super::spaces::Shown, Vec<Row>, Shown);

    const RULE: SpaceRule = SpaceRule::Read;
    const REACHES_TRASH: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Self::Output> {
        let on_list = permit.may(SpaceRule::Write);
        let can_keep = permit.may(SpaceRule::Keep);
        let (space, rows, mut known) = super::spaces::show_in(
            permit.actor(),
            permit.stamp(),
            permit.reached(),
            None,
            on_list,
            can_keep,
        )
        .await?;
        let can_write = on_list && permit.note().trashed_at.is_none();
        let states = permit.space().states.0.clone();
        let assignees = if can_write { space.assignees.clone() } else { vec![] };
        let note = permit.note();
        let assignee_has_access = match note.assignee {
            Some(id) if on_list => space.assignees.iter().any(|person| person.id == id),
            Some(id) => permit.reached().can_read(id, false).await?,
            None => true,
        };
        let citations = citations::resolve(permit.readable_spaces(), &note.body).await?;
        let cited_by = citations::citers(permit.readable_spaces(), note.number).await?;
        let files = attachments::of(note).await?;
        let removed_files = attachments::removed(note).await?;
        let inbox = if note.trashed_at.is_none() {
            Some(
                super::inbox::PersonalRequest::for_note(note, permit.space(), permit.actor().member_id, &mut known)
                    .await?,
            )
        } else {
            None
        };
        let note = permit.into_note();
        fill_members(
            &mut known,
            [note.created_by, note.text_by]
                .into_iter()
                .chain(note.trashed_by)
                .chain(note.assignee),
        )
        .await?;
        let trashed = note.trashed_by.zip(note.trashed_at).map(|(by, at)| InTrash {
            by: Mover {
                name: known[&by].name.clone(),
                kind: known[&by].kind,
            },
            at,
        });

        let shown = Shown {
            inbox,
            states,
            assignees,
            assignee_has_access,
            card: cards::Card::of(&note, &known),
            origin: writer(&known, note.created_by, note.created_client),
            by: writer(&known, note.text_by, note.text_client),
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
            removed_files,
        };

        Ok((space, rows, shown))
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
    requests: Vec<super::attention::Event>,
    person: i64,
    states: Vec<crate::models::State>,
    cards: Vec<cards::Revision>,
    current: Snapshot,
    earlier: Vec<Edition>,
}

fn completed_sessions(note: &Note) -> db::Builder {
    let versions = db::table("note_versions").filter(col("note_id").eq(note.id));
    let last_saves = versions
        .clone()
        .filter(col("text_group").lt(note.text_group))
        .select([col("text_version").max()])
        .group_by(["text_group"]);

    versions.filter(col("text_version").is_in(last_saves))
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
        let mut states = permit.space().states.0.clone();
        states.extend(super::spaces::states::deleted(note.space_id).await?);
        let cards = cards::history(note).await?;
        let requests = super::attention::history(note).await?;
        let person = permit.actor().member_id;
        let rows = completed_sessions(note)
            .select(["text_version", "text_by", "text_client", "text_at"])
            .distinct()
            .order_by(col("text_version").desc())
            .get::<(i32, i64, String, Timestamp)>()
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
        let readable = permit.readable_spaces();
        let current = Text::from(permit.into_note()).snapshot(&members, readable).await?;

        Ok(History {
            requests,
            person,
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
        let saved = completed_sessions(permit.note())
            .filter(col("text_version").eq(self.version))
            .first::<NoteVersion>()
            .await?
            .ok_or(Refusal::NotFound)?;
        let members = members([saved.text_by]).await?;

        Text::from(saved).snapshot(&members, permit.readable_spaces()).await
    }
}

#[derive(laravel::validation::Validate)]
pub struct NoteText {
    #[validate(max_length(200), not_regex(r"\p{Cc}"))]
    pub title: String,
    #[validate(max_length(200000), not_regex(r"\x00"))]
    pub body: String,
    #[validate(max_items(30), distinct, each(required, max_length(60), not_regex(r"\p{Cc}")))]
    pub tags: Vec<String>,
}

impl NoteText {
    pub(super) async fn invalid_field(&self) -> laravel::Result<Option<String>> {
        use laravel::validation::{Validate, ValidationError};
        match self.validate().await {
            Ok(()) => Ok(None),
            Err(ValidationError::Invalid(errors)) => {
                let field = errors
                    .errors()
                    .keys()
                    .next()
                    .and_then(|name| name.split('.').next())
                    .unwrap_or("arguments");
                Ok(Some(field.to_owned()))
            }
            Err(ValidationError::Failed(error)) => Err(error),
        }
    }
}

pub struct CreateNote {
    pub card: Option<cards::InitialCard>,
    pub space: Uuid,
    pub opening: Uuid,
    pub request: Uuid,
    pub text: NoteText,
}

impl SpaceOperation for CreateNote {
    type Output = Saved;

    const RULE: SpaceRule = SpaceRule::Read;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Saved> {
        let readable = permit.readable_spaces();
        let author = permit.stamp().author();
        let origin = Origin::Web {
            request: self.request,
            opening: self.opening,
            card: self.card,
        };
        let (note, receipt) = create(permit.for_creation(), self.text, origin).await?;
        let receipt = receipt.ok_or_else(|| laravel::abort(500))?;
        answer(note, &receipt, author, readable).await
    }
}

pub(super) enum Origin {
    Web {
        request: Uuid,
        opening: Uuid,
        card: Option<cards::InitialCard>,
    },
    Agent {
        retry_key: Option<Uuid>,
        card: Option<(cards::InitialCard, Option<String>)>,
    },
}

pub(super) async fn create(
    permit: NoteAccess,
    text: NoteText,
    origin: Origin,
) -> laravel::Result<(Note, Option<Receipt>)> {
    let space = permit.reached().space.id;
    let (key, opening, card, reference) = match origin {
        Origin::Web { request, opening, card } => (Some(request), Some(opening), card, None),
        Origin::Agent { retry_key, card } => {
            let (card, reference) = card.unzip();
            (retry_key, None, card, reference.flatten())
        }
    };
    let last: i64 = db::table("note_counter")
        .filter(col("id").eq(1))
        .lock_for_update()
        .value("last")
        .await?
        .ok_or_else(|| laravel::abort(500))?;
    let digests = key.map(|key| {
        (
            digest(&("create", permit.author(), key)),
            digest(&(space, &text.title, &text.body, &text.tags, &card, &reference)),
        )
    });
    if let Some((key, input)) = &digests
        && let Some(receipt) = receipt(key, input).await?
    {
        let id = receipt.note_id.ok_or(Refusal::NotFound)?;
        let note = Note::query()
            .filter(Note::id.eq(id) & Note::space_id.eq(space) & Note::trashed_at.is_null())
            .shared_lock()
            .first()
            .await?
            .ok_or(Refusal::NotFound)?;
        return Ok((note, Some(receipt)));
    }

    let NoteStamp {
        author,
        client,
        credential,
        at,
    } = permit.write_stamp().ok_or(Refusal::NotOnList)?;
    let card = card.as_ref();
    let state = card.map(|c| c.state);
    let assignee = card.map(|c| c.assignee);
    let due = card.and_then(|c| c.due);
    if card.is_some() {
        if text.title.trim().is_empty() {
            return Err(cards::InvalidCard("title").into());
        }
        cards::validate(permit.reached(), state, due, assignee).await?;
    }
    let external_reference = cards::reference(reference.as_deref())?;
    let number = last + 1;
    db::table("note_counter")
        .filter(col("id").eq(1))
        .increment("last", 1)
        .await?;
    let note = create!(Note {
        number,
        space_id: space,
        created_by: author,
        created_client: &client,
        created_credential: credential,
        created_at: at,
        title: text.title,
        body: text.body,
        tags: Json(text.tags),
        text_version: 1,
        text_group: 1,
        text_by: author,
        text_client: &client,
        text_credential: credential,
        text_at: at,
        text_opening: if card.is_some() { None } else { opening },
        card_version: i32::from(card.is_some()),
        state,
        assignee,
        due,
        card_by: card.map(|_| author),
        card_client: card.map(|_| client.as_str()),
        card_credential: credential.filter(|_| card.is_some()),
        external_reference,
        card_at: card.map(|_| at),
    })
    .await?;
    citations::record(&note).await?;
    super::search::index(&note).await?;
    let receipt = if let Some((key_digest, input_digest)) = digests {
        Some(
            create!(Receipt {
                key_digest,
                input_digest,
                note_id: note.id,
                text_version: 1,
                seen_text: 0,
                wrote: true,
            })
            .await?,
        )
    } else {
        None
    };

    let requests = super::attention::for_card(&note, None, None, &permit.reached().space.states.0, author).await?;
    board::place(
        &note,
        None,
        state,
        None,
        &NoteStamp {
            author,
            client,
            credential,
            at,
        },
    )
    .await?;
    super::changes::text(&note).await?;
    for request in requests {
        request
            .record(&note, (author, &note.created_client, credential, at))
            .await?;
    }
    Ok((note, receipt))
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
        let (mut note, source) = permit.into_edit();
        let key_digest = digest(&("save", stamp.author(), note.id, self.request));
        let input_digest = digest(&(&self.title, &self.body, &self.tags));

        if let Some(receipt) = receipt(&key_digest, &input_digest).await? {
            return answer(note, &receipt, stamp.author(), readable).await;
        }

        let text = NoteText {
            title: self.title,
            body: self.body,
            tags: self.tags,
        };
        let wrote = write_text(&mut note, text, source, Some(self.opening)).await?;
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

pub(super) async fn write_text(
    note: &mut Note,
    text: NoteText,
    stamp: NoteStamp,
    opening: Option<Uuid>,
) -> laravel::Result<bool> {
    let body_changed = note.body != text.body;
    if !body_changed && note.title == text.title && note.tags.0 == text.tags {
        return Ok(false);
    }
    let continues = opening.is_some()
        && note.text_opening == opening
        && note.text_by == stamp.author
        && note.text_credential.is_none()
        && (0..SESSION_MICROSECONDS).contains(&(stamp.at.as_microsecond() - note.text_at.as_microsecond()));
    let text_version = note.text_version + 1;
    archive(note).await?;
    update!(note {
        title: text.title,
        body: text.body,
        tags: Json(text.tags),
        text_version,
        text_group: if continues { note.text_group } else { text_version },
        text_by: stamp.author,
        text_client: stamp.client,
        text_credential: stamp.credential,
        text_at: stamp.at,
        text_opening: opening,
    })
    .await?;
    if body_changed {
        citations::record(note).await?;
    }
    super::search::index(note).await?;
    super::changes::text(note).await?;
    Ok(true)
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

pub(super) async fn receipt(key_digest: &[u8], input_digest: &[u8]) -> laravel::Result<Option<Receipt>> {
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
        text_client: &note.text_client,
        text_credential: note.text_credential,
        text_at: note.text_at,
        text_opening: note.text_opening,
        card_version: note.card_version,
        state: note.state,
        assignee: note.assignee,
        due: note.due,
        external_reference: note.external_reference.clone(),
        card_by: note.card_by,
        card_client: note.card_client.as_deref(),
        card_credential: note.card_credential,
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
    client: String,
    at: Timestamp,
}

impl Text {
    async fn snapshot(self, members: &HashMap<i64, Member>, readable: db::Builder) -> laravel::Result<Snapshot> {
        Ok(Snapshot {
            edition: Edition {
                text_version: self.version,
                by: writer(members, self.by, self.client),
                at: self.at,
            },
            citations: citations::resolve(readable, &self.body).await?,
            title: self.title,
            body: self.body,
            tags: self.tags,
        })
    }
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
            .get::<(i32, i64, String)>()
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

    let last = (text.by != author && version > receipt.seen_text).then(|| (version, text.by, text.client.clone()));
    let mut others: Vec<(i64, String)> = Vec::new();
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

fn member_ids(ids: impl IntoIterator<Item = i64>) -> Vec<i64> {
    let mut ids: Vec<i64> = ids.into_iter().collect();
    ids.sort_unstable();
    ids.dedup();
    ids
}

pub(super) async fn fill_members(
    known: &mut HashMap<i64, Member>,
    ids: impl IntoIterator<Item = i64>,
) -> laravel::Result<()> {
    let missing = member_ids(ids.into_iter().filter(|id| !known.contains_key(id)));
    if missing.is_empty() {
        return Ok(());
    }
    for member in Member::query().filter(Member::id.is_in(missing)).get().await? {
        known.insert(member.id, member);
    }
    Ok(())
}

pub(super) async fn members(ids: impl IntoIterator<Item = i64>) -> laravel::Result<HashMap<i64, Member>> {
    let mut known = HashMap::new();
    fill_members(&mut known, ids).await?;
    Ok(known)
}

pub(super) fn writer(members: &HashMap<i64, Member>, id: i64, client: impl Into<String>) -> Writer {
    let member = &members[&id];

    Writer {
        name: member.name.clone(),
        kind: member.kind,
        client: client.into(),
    }
}

pub(super) fn digest(value: &impl Serialize) -> Vec<u8> {
    let bytes = serde_json::to_vec(value).expect("note digests serialize plain values");

    Sha256::digest(bytes).to_vec()
}
