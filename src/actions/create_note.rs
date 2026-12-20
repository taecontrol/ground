use super::catalog::{failure, invalid, space_ids_schema, uuid};
use super::notes::{self, NoteText, Origin, Rejected, cards::agent as cards};
use crate::access::{Refusal, credentials::AgentPermit};
use serde_json::{Value, json};

pub(super) fn text_properties() -> Value {
    json!({
        "title":{"type":"string","maxLength":200},
        "body":{"type":"string","maxLength":200000},
        "tags":{"type":"array","maxItems":30,"uniqueItems":true,"items":{"type":"string","minLength":1,"maxLength":60}}
    })
}

pub(super) fn input() -> Value {
    let mut properties = text_properties();
    properties["card"] = cards::initial_schema();
    properties["space"] = json!({"type":"string","format":"uuid"});
    properties["retry_key"] = json!({"type":"string","format":"uuid"});
    json!({"type":"object","required":["space","title","body"],"additionalProperties":false,"properties":properties})
}

pub(super) fn tool() -> Value {
    json!({
        "title":"Create note",
        "description":"Create a note with space (ID from list_spaces), title and Markdown body. Requires write access. For a new card include card with a state ID from that Space's columns and an assignee ID from list_assignees. To turn an existing note into a card use update_card. Generate a fresh retry_key UUID per creation. If the reply is lost, repeat the exact input with that key, even on another connection of this agent. Without it a retry can duplicate the note. Read the returned note.number with read_note for current contents.",
        "outputSchema":{"type":"object","properties":{
            "spaces":space_ids_schema(),
            "note":{"type":["object","null"],"required":["number"],"properties":{"number":{"type":"integer"}}}
        }}
    })
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(space) = uuid(&args["space"]) else {
        return Ok(invalid(result, "space"));
    };
    let permit = match permit.for_notes(space).await {
        Ok(permit) => permit,
        Err(e) if matches!(e.downcast_ref::<Refusal>(), Some(Refusal::NotFound)) => {
            return Ok(failure(result, "not_found", "space"));
        }
        Err(e) => return Err(e),
    };
    result["spaces"] = json!([{"id":space}]);
    let retry_key = match args.get("retry_key") {
        None => None,
        Some(value) => match uuid(value) {
            Some(id) => Some(id),
            None => return Ok(invalid(result, "retry_key")),
        },
    };
    let Some(title) = args["title"].as_str() else {
        return Ok(invalid(result, "title"));
    };
    let Some(body) = args["body"].as_str() else {
        return Ok(invalid(result, "body"));
    };
    let tags = match args.get("tags") {
        None => Vec::new(),
        Some(value) => match serde_json::from_value::<Vec<String>>(value.clone()) {
            Ok(tags) => tags,
            Err(_) => return Ok(invalid(result, "tags")),
        },
    };
    let text = NoteText {
        title: title.into(),
        body: body.into(),
        tags,
    };
    if let Some(field) = text.invalid_field().await? {
        return Ok(invalid(result, &field));
    }
    let card = match args.get("card").map(cards::initial).transpose() {
        Ok(card) => card,
        Err(field) => return Ok(invalid(result, field)),
    };
    match laravel::db::transaction(async |_| notes::create(permit, text, Origin::Agent { retry_key, card }).await).await
    {
        Ok((note, _)) => {
            result["note"] = json!({"number":note.number});
            Ok(result)
        }
        Err(e) if e.downcast_ref::<Rejected>().is_some() => Ok(failure(result, "retry_key_conflict", "retry_key")),
        Err(e) => match e.downcast_ref::<Refusal>() {
            Some(Refusal::NotFound) => Ok(failure(result, "not_found", "retry_key")),
            Some(Refusal::NotOnList) => Ok(failure(result, "read_only", "space")),
            _ => cards::rejected(result, e),
        },
    }
}
