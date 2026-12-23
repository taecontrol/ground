use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{NoteOperation, NotePermit, NoteStamp, Refusal, SpaceRule};
use crate::actions::{attachments, notes::board};
use crate::models::{Change, MemberKind, Note, SpaceEvent, SpaceEventKind};

#[derive(Serialize)]
pub struct Mover {
    pub name: String,
    pub kind: MemberKind,
}

#[derive(Serialize)]
pub struct Trashed {
    pub number: i64,
    pub title: String,
    pub by: Mover,
    pub at: Timestamp,
}

pub struct TrashNote {
    pub number: i64,
}

impl NoteOperation for TrashNote {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const REACHES_TRASH: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<()> {
        let stamp = NoteStamp::web(permit.stamp());
        let mut note = permit.into_note();
        move_to_trash(&mut note, stamp).await
    }
}

pub(super) async fn move_to_trash(note: &mut Note, stamp: NoteStamp) -> laravel::Result<()> {
    if note.trashed_at.is_some() {
        return Ok(());
    }

    update!(note {
        trashed_at: stamp.at,
        trashed_by: stamp.author,
    })
    .await?;
    board::place(note, note.state, None, None, &stamp).await?;
    record(note, SpaceEventKind::NoteTrashed, stamp).await
}

pub struct RestoreNote {
    pub space: Uuid,
    pub number: i64,
}

impl NoteOperation for RestoreNote {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const REACHES_TRASH: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<()> {
        let stamp = NoteStamp::web(permit.stamp());
        let mut note = in_trash_of(permit, self.space)?;
        if note.trashed_at.is_none() {
            return Ok(());
        }

        update!(note {
            trashed_at: None,
            trashed_by: None,
        })
        .await?;
        board::place(&note, None, note.state, None, &stamp).await?;
        record(&note, SpaceEventKind::NoteRestored, stamp).await
    }
}

pub struct PurgeNote {
    pub space: Uuid,
    pub number: i64,
}

impl NoteOperation for PurgeNote {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const REACHES_TRASH: bool = true;
    const CHANGES_SPACE: bool = true;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<()> {
        let stamp = NoteStamp::web(permit.stamp());
        let note = in_trash_of(permit, self.space)?;
        if note.trashed_at.is_none() {
            return Err(Refusal::NotFound.into());
        }

        board::forget(&note).await?;
        forget_in_history(&note).await?;
        attachments::forget(db::table("notes").select(["id"]).filter(col("id").eq(note.id))).await?;
        Note::query().filter(Note::id.eq(note.id)).delete().await?;
        record(&note, SpaceEventKind::NotePurged, stamp).await
    }
}

fn trashed(space: Uuid) -> db::Builder {
    db::table("notes").filter(col("notes.space_id").eq(space) & col("notes.trashed_at").is_not_null())
}

pub async fn count(space: Uuid) -> laravel::Result<u64> {
    trashed(space).count().await
}

pub async fn list(space: Uuid) -> laravel::Result<Vec<Trashed>> {
    let rows = trashed(space)
        .join("members", col("members.id").eq(col("notes.trashed_by")))
        .select([
            "notes.number",
            "notes.title",
            "notes.trashed_at",
            "members.name",
            "members.kind",
        ])
        .order_by(col("notes.trashed_at").desc())
        .order_by(col("notes.number").desc())
        .get::<(i64, String, Timestamp, String, MemberKind)>()
        .await?;

    Ok(rows
        .into_iter()
        .map(|(number, title, at, name, kind)| Trashed {
            number,
            title,
            by: Mover { name, kind },
            at,
        })
        .collect())
}

fn in_trash_of<O>(permit: NotePermit<O>, space: Uuid) -> laravel::Result<Note> {
    if permit.space().id != space {
        return Err(Refusal::NotFound.into());
    }

    Ok(permit.into_note())
}

async fn forget_in_history(note: &Note) -> laravel::Result<()> {
    let number = note.number.to_string();
    let events = SpaceEvent::query().filter(SpaceEvent::space_id.eq(note.space_id));
    let shown = SpaceEvent::kind.is_in([
        SpaceEventKind::NoteTrashed,
        SpaceEventKind::NoteRestored,
        SpaceEventKind::GuideSet,
    ]) & col("detail->to").eq(number.as_str());
    let cleared = SpaceEvent::kind.eq(SpaceEventKind::GuideCleared) & col("detail->from").eq(number.as_str());

    events.clone().filter(shown | cleared).delete().await?;
    events
        .filter(SpaceEvent::kind.eq(SpaceEventKind::GuideSet) & col("detail->from").eq(number.as_str()))
        .update_values(db::values! { "detail->from": serde_json::Value::Null })
        .await?;

    Ok(())
}

async fn record(note: &Note, kind: SpaceEventKind, stamp: NoteStamp) -> laravel::Result<()> {
    let detail = serde_json::json!(Change::Text {
        from: None,
        to: Some(note.number.to_string()),
    });
    let event = create!(SpaceEvent {
        space_id: note.space_id,
        kind,
        actor_id: stamp.author,
        client: stamp.client,
        credential_id: stamp.credential,
        detail,
        created_at: stamp.at,
    })
    .await?;
    super::changes::trash(event, note.number).await
}
