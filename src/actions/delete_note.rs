use super::catalog::{invalid, non_negative_integer, positive_integer, stale_card, stale_text};
use super::{create_note, trash};
use crate::access::WritableNote;
use serde_json::{Value, json};

pub(super) fn input() -> Value {
    json!({
        "type": "object",
        "required": ["number", "text_version", "card_version"],
        "additionalProperties": false,
        "properties": {
            "number": {"type": "integer", "minimum": 1},
            "text_version": {"type": "integer", "minimum": 1},
            "card_version": {"type": "integer", "minimum": 0}
        }
    })
}

pub(super) fn tool() -> Value {
    let mut tool = create_note::tool();
    tool["title"] = json!("Delete note");
    tool["description"] = json!(
        "Move a writable note and its card to the trash. Pass number, text_version and card_version from read_note, even for a plain note. On stale_version, read again and confirm the deletion still applies. To remove only the card, use update_card with change.kind set to remove. Only people with write access can restore or purge a note."
    );
    tool
}

pub(super) async fn run(mut target: WritableNote, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(text) = positive_integer(&args["text_version"]) else {
        return Ok(invalid(result, "text_version"));
    };
    let Some(card) = non_negative_integer(&args["card_version"]) else {
        return Ok(invalid(result, "card_version"));
    };
    let note = &mut target.note;
    let outdated_text = text != i64::from(note.text_version);
    let outdated_card = card != i64::from(note.card_version);
    if outdated_card && (!outdated_text || note.card_at.is_some_and(|at| at > note.text_at)) {
        return stale_card(result, note).await;
    }
    if outdated_text {
        return stale_text(result, note).await;
    }
    trash::move_to_trash(note, target.stamp).await?;
    result["note"] = json!({"number":note.number});
    Ok(result)
}
