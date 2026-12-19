use super::catalog::{PAGE_BYTES, continuation, failure, invalid};
use super::{attachments, citations, notes};
use crate::access::credentials::AgentPermit;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Value, json};

const DESCRIPTION: &str = "Read a note by number, with its card and current file metadata. Repeat with the same number and next_cursor as cursor until null. Append body, tags, files, citations and cited_by in page order. On stale_cursor discard earlier pages and restart. A missing or inaccessible note returns not_found.";

pub(super) fn tool() -> Value {
    let writer = json!({"type":"object","required":["name","kind","client"],"properties":{
        "name":{"type":"string"},"kind":{"enum":["person","agent"]},"client":{"type":"string"}
    }});
    let card = json!({"type":["object","null"],"required":["state","assignee","due","external_reference"],"properties":{
        "state":{"type":"integer","description":"Column ID in this Space, as returned by list_spaces."},
        "assignee":{"type":"object","required":["id","name","kind"],"properties":{
            "id":{"type":"integer"},"name":{"type":"string"},"kind":{"enum":["person","agent"]}}},
        "due":{"type":["string","null"],"format":"date"},"external_reference":{"type":["string","null"]}
    }});
    let file = json!({"type":"object","required":["id","name","size","by","at","opens","picture"],"properties":{
        "id":{"type":"string","format":"uuid"},"name":{"type":"string"},"size":{"type":"integer"},
        "by":writer,"at":{"type":"string"},"opens":{"type":"boolean"},"picture":{"type":"boolean"}
    }});
    let properties = json!({
        "number":{"type":"integer"},"title":{"type":"string"},"body":{"type":"string"},
        "tags":{"type":"array","items":{"type":"string"}},
        "origin":writer,"created_at":{"type":"string"},"by":writer,"at":{"type":"string"},
        "text_version":{"type":"integer"},"card_version":{"type":"integer"},"card":card,
        "files":{"type":"array","items":file},
        "citations":{"type":"array","items":{"type":"object","required":["number","title"],
            "properties":{"number":{"type":"integer"},"title":{"type":["string","null"]}}}},
        "cited_by":{"type":"array","items":{"type":"object","required":["number","title","space","space_name"],
            "properties":{"number":{"type":"integer"},"title":{"type":"string"},"space":{"type":"string","format":"uuid"},"space_name":{"type":"string"}}}}
    });
    json!({
        "title":"Read note","description":DESCRIPTION,
        "outputSchema":{"type":"object","properties":{
            "spaces":{"type":"array","items":{"type":"object","required":["id","name"],
                "properties":{"id":{"type":"string","format":"uuid"},"name":{"type":"string"}}}},
            "note":{"type":["object","null"],"required":properties.as_object().unwrap().keys().collect::<Vec<_>>(),"properties":properties}
        }}
    })
}

pub(super) async fn run(permit: AgentPermit, args: &Value, result: Value) -> laravel::Result<Value> {
    let Some(number) = args["number"].as_i64().filter(|n| *n > 0) else {
        return Ok(invalid(result, "number"));
    };
    let Some((space, note)) = permit.read_note(number).await? else {
        return Ok(failure(result, "not_found", "number"));
    };
    let members = notes::members([note.created_by, note.text_by].into_iter().chain(note.assignee)).await?;
    let citations = citations::resolve(permit.readable_spaces(), &note.body).await?;
    let mut cited_by = citations::citers(permit.readable_spaces(), number).await?;
    cited_by.sort_unstable_by_key(|item| item.number);
    let files = attachments::of(&note).await?;
    let card = notes::cards::Card::of(&note, &members);
    let page = json!({
        "number":number,"title":note.title,"body":"","tags":[],"files":[],"citations":[],"cited_by":[],
        "origin":notes::writer(&members,note.created_by,note.created_client),"created_at":note.created_at,
        "by":notes::writer(&members,note.text_by,note.text_client),"at":note.text_at,
        "text_version":note.text_version,"card_version":card.version,"card":card.value
    });
    let spaces = json!([{"id":space.id,"name":space.name}]);
    let snapshot = serde_json::to_string(&(
        permit.agent(),
        &spaces,
        &page,
        &note.tags.0,
        &files,
        &citations,
        &cited_by,
    ))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let chunks = body_chunks(&note.body);
    let items = chunks
        .chain(note.tags.0.iter().map(|v| ("tags", json!(v))))
        .chain(files.iter().map(|v| ("files", json!(v))))
        .chain(citations.iter().map(|v| ("citations", json!(v))))
        .chain(cited_by.iter().map(|v| ("cited_by", json!(v))));
    paginate(args, result, spaces, page, &revision, items)
}

fn paginate(
    args: &Value,
    mut result: Value,
    spaces: Value,
    mut page: Value,
    revision: &str,
    items: impl Iterator<Item = (&'static str, Value)>,
) -> laravel::Result<Value> {
    let start = if let Some(cursor) = args.get("cursor") {
        let Some((offset, seen)) = cursor.as_str().and_then(continuation) else {
            return Ok(invalid(result, "cursor"));
        };
        if seen != revision {
            return Ok(failure(result, "stale_cursor", "cursor"));
        }
        offset
    } else {
        0
    };

    let mut bytes = result.to_string().len() + spaces.to_string().len() + page.to_string().len() + 64;
    let mut text = String::new();
    let mut has_items = false;
    for (index, (field, item)) in items.enumerate().skip(start) {
        bytes += item.to_string().len() + 1;
        if bytes > PAGE_BYTES {
            result["next_cursor"] = json!(format!("{index}:{revision}"));
            break;
        }
        if field == "body" {
            text.push_str(item.as_str().unwrap());
        } else {
            page[field].as_array_mut().unwrap().push(item);
        }
        has_items = true;
    }
    if start > 0 && !has_items {
        return Ok(invalid(result, "cursor"));
    }
    page["body"] = Value::String(text);
    result["spaces"] = spaces;
    result["note"] = page;
    Ok(result)
}

fn body_chunks(mut body: &str) -> impl Iterator<Item = (&'static str, Value)> {
    std::iter::from_fn(move || {
        if body.is_empty() {
            return None;
        }
        let (chunk, rest) = body.split_at(body.floor_char_boundary(1024));
        body = rest;
        Some(("body", json!(chunk)))
    })
}
