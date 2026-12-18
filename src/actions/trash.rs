use laravel::db::{self, col};
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{NoteOperation, NotePermit, Refusal, SpaceRule, Stamp};
use crate::actions::attachments;
use crate::models::{Change, Member, MemberKind, Note, SpaceEvent, SpaceEventKind};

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

pub async fn count(space: Uuid) -> laravel::Result<u64> {
    Note::query()
        .filter(Note::space_id.eq(space) & Note::trashed_at.is_not_null())
        .count()
        .await
}

pub async fn list(space: Uuid) -> laravel::Result<Vec<Trashed>> {
    let notes = Note::query()
        .filter(Note::space_id.eq(space) & Note::trashed_at.is_not_null())
        .order_by(Note::trashed_at.desc())
        .order_by(Note::number.desc())
        .get()
        .await?;
    let movers: Vec<i64> = notes.iter().filter_map(|note| note.trashed_by).collect();
    let movers = Member::query().filter(Member::id.is_in(movers)).get().await?;

    Ok(notes
        .into_iter()
        .filter_map(|note| {
            let mover = movers.iter().find(|member| Some(member.id) == note.trashed_by)?;
            Some(Trashed {
                number: note.number,
                title: note.title,
                by: Mover {
                    name: mover.name.clone(),
                    kind: mover.kind,
                },
                at: note.trashed_at?,
            })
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
