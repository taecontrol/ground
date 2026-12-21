use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::http::UploadedFile;
use laravel::model::{create, update};
use laravel::storage;
use laravel::str::{self, Uuid};
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{self, Evidence, NoteOperation, NotePermit, NoteStamp, Refusal, SpaceRule};
use crate::actions::notes::{Writer, members, writer};
use crate::jobs::ForgetAttachments;
use crate::models::{Attachment, Note};

pub(super) const LONGEST_NAME: usize = 255;

#[derive(Serialize)]
pub struct File {
    pub id: Uuid,
    pub name: String,
    pub size: i64,
    pub by: Writer,
    pub at: Timestamp,
    pub opens: bool,
    pub picture: bool,
}

#[derive(Clone)]
pub struct Staged {
    pub id: Uuid,
    pub name: String,
    pub size: u64,
    pub content_type: Option<String>,
}

pub async fn attach(evidence: Evidence, number: i64, upload: &UploadedFile) -> laravel::Result<File> {
    access::execute_on_note(evidence.clone(), MayAttach { number }).await?;

    let id = str::uuid7();
    let disk = storage::disk(Attachment::DISK)?;
    upload.store_as("", Attachment::path(id)).disk(Attachment::DISK).await?;

    let attach = AttachFile {
        number,
        staged: Staged {
            id,
            name: upload.client_name().to_owned(),
            size: upload.size(),
            content_type: upload.content_type().map(str::to_owned),
        },
    };
    let attached = access::execute_on_note(evidence, attach).await;
    if let Err(error) = &attached
        && error.downcast_ref::<Refusal>().is_some()
    {
        let _ = disk.delete(&Attachment::path(id)).await;
    }

    attached
}

pub(crate) async fn record(note: &Note, staged: Staged, stamp: NoteStamp) -> laravel::Result<Attachment> {
    let attachment = create!(Attachment {
        id: staged.id,
        note_id: note.id,
        name: kept_name(&staged.name),
        size: i64::try_from(staged.size).map_err(|_| laravel::abort(413))?,
        content_type: staged.content_type,
        added_by: stamp.author,
        added_client: stamp.client,
        added_credential: stamp.credential,
    })
    .await?;
    super::changes::file(note, &attachment).await?;
    Ok(attachment)
}

struct MayAttach {
    number: i64,
}

impl NoteOperation for MayAttach {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, _permit: NotePermit<Self>) -> laravel::Result<()> {
        Ok(())
    }
}

struct AttachFile {
    number: i64,
    staged: Staged,
}

impl NoteOperation for AttachFile {
    type Output = File;

    const RULE: SpaceRule = SpaceRule::Write;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<File> {
        let attachment = record(permit.note(), self.staged, NoteStamp::web(permit.stamp())).await?;
        let members = members([attachment.added_by]).await?;

        Ok(shown(attachment, &members))
    }
}

pub struct RemoveFile {
    pub revision: i32,
    pub number: i64,
    pub attachment: Uuid,
}

impl NoteOperation for RemoveFile {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut attachment = Attachment::query()
            .filter(Attachment::id.eq(self.attachment) & Attachment::note_id.eq(permit.note().id))
            .lock_for_update()
            .first()
            .await?
            .ok_or(Refusal::NotFound)?;
        if attachment.restorations != self.revision {
            return Err(laravel::abort(409));
        }
        if attachment.removed_at.is_some() {
            return Ok(());
        }

        update!(attachment {
            removed_at: stamp.at(),
            removed_by: stamp.author(),
            removed_client: stamp.client(),
        })
        .await?;

        super::changes::file(permit.note(), &attachment).await
    }
}

pub struct OpenFile {
    pub number: i64,
    pub attachment: Uuid,
}

impl NoteOperation for OpenFile {
    type Output = Attachment;

    const RULE: SpaceRule = SpaceRule::Read;
    const REACHES_TRASH: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Attachment> {
        Ok(active(permit.note(), self.attachment).await?.ok_or(Refusal::NotFound)?)
    }
}

pub(crate) async fn active(note: &Note, id: Uuid) -> laravel::Result<Option<Attachment>> {
    Attachment::query()
        .filter(Attachment::id.eq(id) & Attachment::note_id.eq(note.id) & Attachment::removed_at.is_null())
        .first()
        .await
}

pub async fn of(note: &Note) -> laravel::Result<Vec<File>> {
    let attachments = Attachment::query()
        .filter(Attachment::note_id.eq(note.id) & Attachment::removed_at.is_null())
        .order_by(Attachment::created_at.asc())
        .order_by(Attachment::id.asc())
        .get()
        .await?;
    let members = members(attachments.iter().map(|attachment| attachment.added_by)).await?;

    Ok(attachments
        .into_iter()
        .map(|attachment| shown(attachment, &members))
        .collect())
}

pub async fn counts(space: Uuid) -> laravel::Result<HashMap<Uuid, i64>> {
    let notes = db::table("notes").select(["id"]).filter(col("space_id").eq(space));

    Ok(db::table("attachments")
        .filter(col("note_id").is_in(notes) & col("removed_at").is_null())
        .select((col("note_id"), col("*").count()))
        .group_by(["note_id"])
        .get::<(Uuid, i64)>()
        .await?
        .into_iter()
        .collect())
}

pub async fn forget(notes: db::Builder) -> laravel::Result<()> {
    let ids: Vec<Uuid> = db::table("attachments")
        .filter(col("note_id").is_in(notes))
        .pluck("id")
        .await?;
    if !ids.is_empty() {
        ForgetAttachments { ids }.dispatch().await?;
    }

    Ok(())
}

fn shown(attachment: Attachment, members: &HashMap<i64, crate::models::Member>) -> File {
    File {
        opens: attachment.opens_in_the_browser(),
        picture: attachment.is_a_picture(),
        by: writer(members, attachment.added_by, attachment.added_client),
        id: attachment.id,
        name: attachment.name,
        size: attachment.size,
        at: attachment.created_at,
    }
}

const CHANGES_READING_DIRECTION: [char; 12] = [
    '\u{061C}', '\u{200E}', '\u{200F}', '\u{202A}', '\u{202B}', '\u{202C}', '\u{202D}', '\u{202E}', '\u{2066}',
    '\u{2067}', '\u{2068}', '\u{2069}',
];

fn kept_name(sent: &str) -> String {
    let last = sent.rsplit(['/', '\\']).next().unwrap_or_default();
    let name: String = last
        .chars()
        .filter(|character| !character.is_control() && !CHANGES_READING_DIRECTION.contains(character))
        .collect::<String>()
        .trim()
        .chars()
        .take(LONGEST_NAME)
        .collect();

    if name.is_empty() { "file".to_owned() } else { name }
}
