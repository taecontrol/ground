use crate::access::NoteStamp;
use crate::models::{Attachment, Note, SpaceEvent};
use laravel::db;
use laravel::time::Timestamp;
use serde_json::{Value, json};

pub(super) async fn serialize() -> laravel::Result<()> {
    db::table("change_counter")
        .lock_for_update()
        .value::<i64>("last")
        .await?;
    Ok(())
}

async fn next_position() -> laravel::Result<i64> {
    db::query!("UPDATE change_counter SET last = last + 1 WHERE id = 1 RETURNING last")
        .scalar::<i64>()
        .await?
        .ok_or_else(|| laravel::abort(500))
}

pub(super) async fn trash(event: SpaceEvent, number: i64) -> laravel::Result<()> {
    let position = next_position().await?;
    db::table("note_changes")
        .insert(db::values! {
            position:position, space_id:event.space_id, event_id:event.id
        })
        .await?;
    let kind = serde_json::to_value(event.kind)?;
    super::webhooks::note(
        event.space_id,
        kind.as_str().ok_or_else(|| laravel::abort(500))?,
        number,
    )
    .await
}

struct Entry<'a> {
    kind: &'static str,
    author: i64,
    client: &'a str,
    at: Timestamp,
    group: Option<i64>,
    detail: Value,
}

pub(super) fn public_kind(kind: &str) -> &str {
    match kind {
        "file_restored" => "file_added",
        other => other,
    }
}

impl Entry<'_> {
    async fn record(self, note: &Note) -> laravel::Result<i64> {
        let position = next_position().await?;
        db::table("note_changes")
            .insert(db::values! {
                position:position, space_id:note.space_id, note_id:note.id, kind:self.kind,
                author:self.author, client:self.client, at:self.at, group_key:self.group, detail:db::Json(self.detail)
            })
            .await?;
        super::webhooks::note(note.space_id, public_kind(self.kind), note.number).await?;
        Ok(position)
    }
}

pub(super) async fn text(note: &Note) -> laravel::Result<()> {
    let created = note.text_version == 1;
    let mut detail = json!({"text_version":note.text_version});
    if created {
        detail["card_version"] = json!(note.card_version);
    }
    Entry {
        kind: if created { "created" } else { "edited" },
        author: note.text_by,
        client: &note.text_client,
        at: note.text_at,
        group: Some(i64::from(note.text_group)),
        detail,
    }
    .record(note)
    .await
    .map(|_| ())
}

pub(super) async fn file(note: &Note, file: &Attachment) -> laravel::Result<()> {
    let client = match file.removed_client {
        Some(client) => String::from(client),
        None => file.added_client.clone(),
    };
    Entry {
        kind: if file.removed_at.is_some() {
            "file_removed"
        } else {
            "file_added"
        },
        author: file.removed_by.unwrap_or(file.added_by),
        client: &client,
        at: file.removed_at.unwrap_or(file.created_at),
        group: None,
        detail: json!({"file":file.id}),
    }
    .record(note)
    .await
    .map(|_| ())
}

pub(super) async fn restored_file(note: &Note, file: &Attachment, stamp: NoteStamp) -> laravel::Result<()> {
    Entry {
        kind: "file_restored",
        author: stamp.author,
        client: &stamp.client,
        at: stamp.at,
        group: None,
        detail: json!({"file":file.id}),
    }
    .record(note)
    .await
    .map(|_| ())
}

pub(super) async fn card(
    note: &Note,
    stamp: &NoteStamp,
    kind: &'static str,
    previous: Option<i32>,
) -> laravel::Result<()> {
    let mut detail = json!({"card_version":note.card_version});
    let mut group = None;
    if kind == "moved" {
        group = Some(stamp.at.as_second().div_euclid(86400));
        detail["from"] = json!(previous);
        detail["to"] = json!(note.state);
    }
    Entry {
        kind,
        author: stamp.author,
        client: &stamp.client,
        at: stamp.at,
        group,
        detail,
    }
    .record(note)
    .await
    .map(|_| ())
}

pub(super) async fn attention(
    note: &Note,
    author: i64,
    client: &str,
    at: Timestamp,
    replied: bool,
) -> laravel::Result<i64> {
    Entry {
        kind: if replied { "replied" } else { "attention_changed" },
        author,
        client,
        at,
        group: None,
        detail: json!({}),
    }
    .record(note)
    .await
}
