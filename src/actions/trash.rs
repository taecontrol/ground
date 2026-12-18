use laravel::db::{self, col};
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{NoteOperation, NotePermit, Refusal, SpaceRule, Stamp};
use crate::actions::attachments;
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
        let stamp = permit.stamp();
        let mut note = permit.into_note();
        if note.trashed_at.is_some() {
            return Ok(());
        }

        update!(note {
            trashed_at: stamp.at(),
            trashed_by: stamp.author(),
        })
        .await?;
        record(&note, SpaceEventKind::NoteTrashed, stamp).await
    }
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
        let stamp = permit.stamp();
        let mut note = in_trash_of(permit, self.space)?;
        if note.trashed_at.is_none() {
            return Ok(());
        }

        update!(note {
            trashed_at: None,
            trashed_by: None,
        })
        .await?;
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
        let stamp = permit.stamp();
        let note = in_trash_of(permit, self.space)?;
        if note.trashed_at.is_none() {
            return Err(Refusal::NotFound.into());
        }

        forget_in_history(&note).await?;
        record(&note, SpaceEventKind::NotePurged, stamp).await?;
        attachments::forget(db::table("notes").select(["id"]).filter(col("id").eq(note.id))).await?;
        note.delete().await?;

        Ok(())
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
    let events = SpaceEvent::query()
        .filter(
            SpaceEvent::space_id.eq(note.space_id)
                & SpaceEvent::kind.is_in([
                    SpaceEventKind::NoteTrashed,
                    SpaceEventKind::NoteRestored,
                    SpaceEventKind::GuideSet,
                    SpaceEventKind::GuideCleared,
                ]),
        )
        .get()
        .await?;

    for mut event in events {
        let names = |key: &str| {
            event
                .detail
                .as_ref()
                .and_then(|detail| detail.get(key))
                .and_then(serde_json::Value::as_str)
                == Some(number.as_str())
        };
        let shown = if event.kind == SpaceEventKind::GuideCleared {
            names("from")
        } else {
            names("to")
        };
        let replaced = event.kind == SpaceEventKind::GuideSet && names("from");

        if shown {
            event.delete().await?;
        } else if replaced {
            let to = event.detail.as_ref().and_then(|detail| detail.get("to")).cloned();
            update!(event {
                detail: Some(serde_json::json!({ "from": null, "to": to })),
            })
            .await?;
        }
    }

    Ok(())
}

async fn record(note: &Note, kind: SpaceEventKind, stamp: Stamp) -> laravel::Result<()> {
    let change = Change::Text {
        from: None,
        to: Some(note.number.to_string()),
    };

    SpaceEvent::record(note.space_id, kind, stamp.author(), stamp.client(), None, Some(change)).await
}
