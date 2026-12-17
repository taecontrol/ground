use std::collections::HashMap;

use laravel::db::{self, Json, col};
use laravel::errors::Status;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::access::{NoteOperation, NotePermit, Refusal, SpaceOperation, SpacePermit, SpaceRule, Stamp};
use crate::models::{Client, CreateReceipt, Member, MemberKind, Note, NoteVersion};

const SESSION_SECONDS: i64 = 600;

#[derive(Debug, thiserror::Error, Status)]
pub enum Rejected {
    #[error("A note needs a title or some text.")]
    #[status(422)]
    Empty,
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
    pub number: i64,
    pub title: String,
    pub by: Writer,
    pub at: Timestamp,
}

#[derive(Serialize)]
pub struct Shown {
    pub number: i64,
    pub space: Uuid,
    pub title: String,
    pub body: String,
    pub text_version: i32,
    pub origin: Writer,
    pub created_at: Timestamp,
    pub by: Writer,
    pub at: Timestamp,
    pub can_write: bool,
}

#[derive(Serialize)]
pub struct Saved {
    pub number: i64,
    pub text_version: i32,
    pub title: String,
    pub body: String,
    pub by: Writer,
    pub at: Timestamp,
    pub new_version: bool,
    pub superseded: bool,
    pub also_changed_by: Vec<Writer>,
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
        let notes = Note::query()
            .filter(Note::space_id.eq(permit.space().id))
            .order_by(Note::text_at.desc())
            .order_by(Note::number.desc())
            .get()
            .await?;
        let members = members(notes.iter().map(|note| note.text_by)).await?;

        Ok(notes
            .into_iter()
            .map(|note| Row {
                by: writer(&members, note.text_by, note.text_client),
                number: note.number,
                title: note.title,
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

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Shown> {
        let can_write = permit.may(SpaceRule::Write);
        let note = permit.into_note();
        let members = members([note.created_by, note.text_by]).await?;

        Ok(Shown {
            origin: writer(&members, note.created_by, note.created_client),
            by: writer(&members, note.text_by, note.text_client),
            number: note.number,
            space: note.space_id,
            title: note.title,
            body: note.body,
            text_version: note.text_version,
            created_at: note.created_at,
            at: note.text_at,
            can_write,
        })
    }
}

pub struct CreateNote {
    pub space: Uuid,
    pub opening: Uuid,
    pub request: Uuid,
    pub title: String,
    pub body: String,
}

impl SpaceOperation for CreateNote {
    type Output = Saved;

    const RULE: SpaceRule = SpaceRule::Write;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Saved> {
        if self.title.trim().is_empty() && self.body.trim().is_empty() {
            return Err(Rejected::Empty.into());
        }

        let last: i64 = db::table("note_counter")
            .filter(col("id").eq(1))
            .lock_for_update()
            .value("last")
            .await?
            .ok_or_else(|| laravel::abort(500))?;
        let stamp = Stamp::by(permit.actor(), laravel::now().timestamp());
        let key_digest = digest(&("create", stamp.author(), self.request));
        let input_digest = digest(&(self.space, &self.title, &self.body));

        if let Some(receipt) = CreateReceipt::query()
            .filter(CreateReceipt::key_digest.eq(key_digest.clone()))
            .first()
            .await?
        {
            if receipt.input_digest != input_digest {
                return Err(Rejected::Reused.into());
            }
            let note = match receipt.note_id {
                Some(id) => {
                    Note::query()
                        .filter(Note::id.eq(id) & Note::space_id.eq(self.space))
                        .first()
                        .await?
                }
                None => None,
            };
            let Some(note) = note else {
                return Err(Refusal::NotFound.into());
            };
            return replayed(&note, &stamp, self.request, 1).await;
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
            tags: Json(Vec::<String>::new()),
            text_version: 1,
            text_group: 1,
            text_by: stamp.author(),
            text_client: stamp.client(),
            text_at: stamp.at(),
            text_opening: self.opening,
            text_request: self.request,
        })
        .await?;
        create!(CreateReceipt {
            key_digest,
            input_digest,
            note_id: note.id,
        })
        .await?;

        acknowledge(&note, true, false, Vec::new()).await
    }
}

pub struct SaveNote {
    pub number: i64,
    pub opening: Uuid,
    pub request: Uuid,
    pub seen_text: i32,
    pub title: String,
    pub body: String,
}

impl NoteOperation for SaveNote {
    type Output = Saved;

    const RULE: SpaceRule = SpaceRule::Write;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Saved> {
        let stamp = permit.stamp();
        let mut note = permit.into_note();

        if let Some(earlier) = earlier_request(&note, stamp.author(), self.request).await? {
            if earlier.title != self.title || earlier.body != self.body {
                return Err(Rejected::Reused.into());
            }
            return replayed(&note, &stamp, self.request, self.seen_text).await;
        }

        let others = writers_since(&note, self.seen_text, stamp.author()).await?;
        if note.title == self.title && note.body == self.body {
            return acknowledge(&note, false, false, others).await;
        }

        let continues = note.text_client == Client::Web
            && stamp.client() == Client::Web
            && note.text_by == stamp.author()
            && note.text_opening == Some(self.opening)
            && (0..SESSION_SECONDS).contains(&(stamp.at().as_second() - note.text_at.as_second()));
        let text_version = note.text_version + 1;
        let text_group = if continues { note.text_group } else { text_version };

        archive(&note).await?;
        update!(note {
            title: self.title,
            body: self.body,
            text_version,
            text_group,
            text_by: stamp.author(),
            text_client: stamp.client(),
            text_at: stamp.at(),
            text_opening: self.opening,
            text_request: self.request,
        })
        .await?;

        acknowledge(&note, !continues, false, others).await
    }
}

struct Earlier {
    title: String,
    body: String,
}

async fn earlier_request(note: &Note, author: i64, request: Uuid) -> laravel::Result<Option<Earlier>> {
    if note.text_request == Some(request) && note.text_by == author {
        return Ok(Some(Earlier {
            title: note.title.clone(),
            body: note.body.clone(),
        }));
    }

    Ok(NoteVersion::query()
        .filter(
            NoteVersion::note_id.eq(note.id) & NoteVersion::text_request.eq(request) & NoteVersion::text_by.eq(author),
        )
        .first()
        .await?
        .map(|version| Earlier {
            title: version.title,
            body: version.body,
        }))
}

async fn replayed(note: &Note, stamp: &Stamp, request: Uuid, seen_text: i32) -> laravel::Result<Saved> {
    let current = note.text_request == Some(request) && note.text_by == stamp.author();
    let others = writers_since(note, seen_text, stamp.author()).await?;

    acknowledge(note, false, !current, others).await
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
        text_request: note.text_request,
    })
    .await?;

    Ok(())
}

async fn writers_since(note: &Note, seen_text: i32, author: i64) -> laravel::Result<Vec<Writer>> {
    let mut wrote: Vec<(i32, i64, Client)> = NoteVersion::query()
        .filter(NoteVersion::note_id.eq(note.id) & NoteVersion::text_version.gt(seen_text))
        .get()
        .await?
        .into_iter()
        .map(|version| (version.text_version, version.text_by, version.text_client))
        .collect();
    if note.text_version > seen_text {
        wrote.push((note.text_version, note.text_by, note.text_client));
    }
    wrote.retain(|(_, member, _)| *member != author);
    wrote.sort_by_key(|(version, _, _)| *version);

    let mut latest: Vec<(i64, Client)> = Vec::new();
    for (_, member, client) in wrote {
        latest.retain(|(seen, _)| *seen != member);
        latest.push((member, client));
    }
    let members = members(latest.iter().map(|(member, _)| *member)).await?;

    Ok(latest
        .into_iter()
        .map(|(member, client)| writer(&members, member, client))
        .collect())
}

async fn acknowledge(note: &Note, new_version: bool, superseded: bool, others: Vec<Writer>) -> laravel::Result<Saved> {
    let members = members([note.text_by]).await?;

    Ok(Saved {
        number: note.number,
        text_version: note.text_version,
        title: note.title.clone(),
        body: note.body.clone(),
        by: writer(&members, note.text_by, note.text_client),
        at: note.text_at,
        new_version,
        superseded,
        also_changed_by: others,
    })
}

async fn members(ids: impl IntoIterator<Item = i64>) -> laravel::Result<HashMap<i64, Member>> {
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

fn writer(members: &HashMap<i64, Member>, id: i64, client: Client) -> Writer {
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
