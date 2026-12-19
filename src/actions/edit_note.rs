use super::catalog::{failure, invalid, positive_integer};
use super::{
    create_note,
    notes::{self, NoteText},
};
use crate::access::{Refusal, credentials::AgentPermit};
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
        "Edit a note using the text_version from read_note. Supply title, tags or one body change. body replaces all Markdown, append adds text verbatim, replace substitutes 'with' for 'find' only if the passage appears exactly once. Omitted fields stay unchanged. On stale_version, read again before editing."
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

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(number) = positive_integer(&args["number"]) else {
        return Ok(invalid(result, "number"));
    };
    let (mut note, access) = match permit.for_edit(number).await {
        Ok(pair) => pair,
        Err(error) if matches!(error.downcast_ref::<Refusal>(), Some(Refusal::NotFound)) => {
            return Ok(failure(result, "not_found", "number"));
        }
        Err(error) => return Err(error),
    };
    result["spaces"] = json!([{"id":note.space_id}]);
    let Some(stamp) = access.write_stamp() else {
        return Ok(failure(result, "read_only", "number"));
    };
    let Some(version) = positive_integer(&args["text_version"]) else {
        return Ok(invalid(result, "text_version"));
    };
    if version != i64::from(note.text_version) {
        let members = notes::members([note.text_by]).await?;
        result = failure(result, "stale_version", "text_version");
        result["error"]["by"] = json!(notes::writer(&members, note.text_by, note.text_client));
        result["error"]["at"] = json!(note.text_at);
        return Ok(result);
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
