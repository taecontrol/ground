use super::catalog::{failure, invalid, positive_integer};
use super::{
    create_note,
    notes::{self, NoteText},
};
use crate::access::WritableNote;
use crate::models::Note;
use serde_json::{Value, json};

pub(super) fn input() -> Value {
    let mut properties = create_note::text_properties();
    properties["number"] = json!({"type":"integer","minimum":1});
    properties["text_version"] = json!({"type":"integer","minimum":1});
    properties["append"] = properties["body"].clone();
    properties["replace"] = json!({"type":"object","required":["find","with"],"additionalProperties":false,
        "properties":{"find":{"type":"string","minLength":1},"with":{"type":"string"}}});
    let mut schema = json!({"type":"object","additionalProperties":false,"properties":properties});
    schema["required"] = json!(["number", "text_version"]);
    schema["minProperties"] = json!(3);
    schema["not"] = json!({"anyOf":[{"required":["body","append"]},{"required":["body","replace"]},{"required":["append","replace"]}]});
    schema
}

pub(super) fn tool() -> Value {
    let mut tool = create_note::tool();
    tool["title"] = json!("Edit note");
    tool["description"] = json!(
        "Change a note's title, tags or Markdown using number and text_version from read_note. Omitted fields stay unchanged. Supply the full tags list to replace it. Choose at most one text change: body replaces all Markdown, append adds text verbatim (include needed newlines), or replace swaps one exact passage, e.g. {\"find\":\"per order\",\"with\":\"monthly\"}. If the passage is missing or ambiguous, read again and choose a unique match. On stale_version, reread and reconcile the edit. Use update_card for card properties."
    );
    let note = &mut tool["outputSchema"]["properties"]["note"];
    note["required"] = json!(["number", "text_version"]);
    note["properties"]["text_version"] = json!({"type":"integer"});
    tool
}

fn edited(note: &Note, args: &Value) -> Result<NoteText, (&'static str, &'static str)> {
    let invalid = |field| ("invalid_arguments", field);
    if args.as_object().unwrap().len() <= 2 {
        return Err(invalid("arguments"));
    }
    let title = match args.get("title") {
        Some(value) => value.as_str().ok_or(invalid("title"))?.to_owned(),
        None => note.title.clone(),
    };
    let tags = match args.get("tags") {
        Some(value) => serde_json::from_value(value.clone()).map_err(|_| invalid("tags"))?,
        None => note.tags.0.clone(),
    };
    let body = match (args.get("body"), args.get("append"), args.get("replace")) {
        (None, None, None) => note.body.clone(),
        (Some(value), None, None) => value.as_str().ok_or(invalid("body"))?.to_owned(),
        (None, Some(value), None) => format!("{}{}", note.body, value.as_str().ok_or(invalid("append"))?),
        (None, None, Some(replace)) => {
            let Some(find) = replace["find"].as_str().filter(|s| !s.is_empty()) else {
                return Err(invalid("replace"));
            };
            let with = replace["with"].as_str().ok_or(invalid("replace"))?;
            if replace.as_object().unwrap().len() != 2 {
                return Err(invalid("replace"));
            }
            let Some(start) = note.body.find(find) else {
                return Err(("passage_not_found", "replace"));
            };
            if note.body.rfind(find) != Some(start) {
                return Err(("ambiguous_passage", "replace"));
            }
            let mut body = note.body.clone();
            body.replace_range(start..start + find.len(), with);
            body
        }
        _ => return Err(invalid("body")),
    };
    Ok(NoteText { title, body, tags })
}

pub(super) async fn run(target: WritableNote, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let WritableNote { mut note, stamp, .. } = target;
    let number = note.number;
    let Some(version) = positive_integer(&args["text_version"]) else {
        return Ok(invalid(result, "text_version"));
    };
    if version != i64::from(note.text_version) {
        return super::catalog::stale_text(result, &note).await;
    }
    let text = match edited(&note, args) {
        Ok(text) => text,
        Err((code, field)) => return Ok(failure(result, code, field)),
    };
    if let Some(field) = text.invalid_field().await? {
        return Ok(invalid(result, &field));
    }
    notes::write_text(&mut note, text, stamp, None).await?;
    result["note"] = json!({"number":number,"text_version":note.text_version});
    Ok(result)
}
