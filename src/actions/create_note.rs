use super::catalog::{failure, invalid};
use super::notes::{self, NoteText, Origin, Rejected};
use crate::access::{Refusal, credentials::AgentPermit};
use laravel::str::Uuid;
use laravel::validation::{Validate, ValidationError};
use serde_json::{Value, json};

pub(super) fn input() -> Value {
    json!({"type":"object","required":["space","title","body"],"additionalProperties":false,
        "properties":{
            "space":{"type":"string","format":"uuid"},
            "title":{"type":"string","maxLength":200},
            "body":{"type":"string","maxLength":200000},
            "tags":{"type":"array","maxItems":30,"uniqueItems":true,"items":{"type":"string","minLength":1,"maxLength":60}},
            "retry_key":{"type":"string","format":"uuid"}
        }
    })
}

pub(super) fn tool() -> Value {
    json!({
        "title":"Create note",
        "description":"Create a plain Markdown note in a writable Space. Generate a fresh retry_key UUID per note and reuse it with the same input if the reply is lost, even across connections of this agent. Without a key, resending can create duplicates. Use read_note with the returned number for current contents.",
        "outputSchema":{"type":"object","properties":{
            "spaces":{"type":"array","items":{"type":"object","required":["id"],
                "properties":{"id":{"type":"string","format":"uuid"}}}},
            "note":{"type":["object","null"],"required":["number"],"properties":{"number":{"type":"integer"}}}
        }}
    })
}

fn uuid(value: &Value) -> Option<Uuid> {
    Uuid::parse_str(value.as_str().filter(|raw| raw.len() == 36)?).ok()
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(space) = uuid(&args["space"]) else {
        return Ok(invalid(result, "space"));
    };
    let permit = match permit.for_creation(space).await {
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
    match text.validate().await {
        Ok(()) => (),
        Err(ValidationError::Invalid(errors)) => {
            let field = errors
                .errors()
                .keys()
                .next()
                .and_then(|name| name.split('.').next())
                .unwrap_or("arguments");
            return Ok(invalid(result, field));
        }
        Err(ValidationError::Failed(error)) => return Err(error),
    }
    match notes::create(permit, text, Origin::Agent { retry_key }).await {
        Ok((note, _)) => {
            result["note"] = json!({"number":note.number});
            Ok(result)
        }
        Err(e) if e.downcast_ref::<Rejected>().is_some() => Ok(failure(result, "retry_key_conflict", "retry_key")),
        Err(e) => match e.downcast_ref::<Refusal>() {
            Some(Refusal::NotFound) => Ok(failure(result, "not_found", "retry_key")),
            Some(Refusal::NotOnList) => Ok(failure(result, "read_only", "space")),
            _ => Err(e),
        },
    }
}
