use super::catalog::{PAGE_BYTES, continuation, failure, invalid};
use super::{attachments, citations, citations::Citable, notes};
use crate::access::credentials::AgentPermit;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Value, json};

const DESCRIPTION: &str = "Read a note by number, with its card and current file metadata. Repeat with the same number and next_cursor as cursor until null. Append body, tags, files, citations and cited_by in page order. Each page lists the note's Space first, then the other Spaces that supplied links on that page. On stale_cursor discard earlier pages and restart. A missing or inaccessible note returns not_found.";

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

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(number) = note_number(&args["number"]) else {
        return Ok(invalid(result, "number"));
    };
    let Some((space, note)) = permit.read_note(number).await? else {
        return Ok(failure(result, "not_found", "number"));
    };
    let members = notes::members([note.created_by, note.text_by].into_iter().chain(note.assignee)).await?;
    let citations = citations::targets(permit.readable_spaces(), &note.body).await?;
    let mut cited_by = citations::citers(permit.readable_spaces(), number).await?;
    cited_by.sort_unstable_by_key(|item| item.number);
    let files = attachments::of(&note).await?;
    let card = notes::cards::Card::of(&note, &members);
    let page = json!({
        "number":number,"title":note.title,"body":"","tags":[],"files":[],"citations":[],"cited_by":[],
        "origin":notes::writer(&members,note.created_by,note.created_client.clone()),"created_at":note.created_at,
        "by":notes::writer(&members,note.text_by,note.text_client.clone()),"at":note.text_at,
        "text_version":note.text_version,"card_version":card.version,"card":card.value
    });
    result["spaces"] = json!([{"id":space.id,"name":space.name}]);
    let snapshot = serde_json::to_string(&(
        permit.agent(),
        &result["spaces"],
        &page,
        &note.tags.0,
        &files,
        &citations,
        &cited_by,
    ))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let items = body_chunks(&note.body)
        .map(|chunk| ("body", json!(chunk), None))
        .chain(note.tags.0.iter().map(|v| ("tags", json!(v), None)))
        .chain(files.iter().map(|v| ("files", json!(v), None)))
        .chain(citations.iter().map(|(number, target)| {
            let title = target.as_ref().map(|n| &n.title);
            ("citations", json!({"number":number,"title":title}), target.as_ref())
        }))
        .chain(cited_by.iter().map(|v| ("cited_by", json!(v), Some(v))));
    paginate(args, result, page, &revision, items)
}

fn note_number(value: &Value) -> Option<i64> {
    if let Some(n) = value.as_i64() {
        return (n > 0).then_some(n);
    }
    let n = value.as_f64()?;
    (n > 0.0 && n.fract() == 0.0 && n < (1u64 << f64::MANTISSA_DIGITS) as f64).then_some(n as i64)
}

fn paginate<'a>(
    args: &Value,
    mut result: Value,
    mut page: Value,
    revision: &str,
    items: impl Iterator<Item = (&'static str, Value, Option<&'a Citable>)>,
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

    let mut bytes = result.to_string().len() + page.to_string().len() + 64;
    let mut text = String::new();
    let mut has_items = false;
    for (index, (field, item, source)) in items.enumerate().skip(start) {
        let spaces = result["spaces"].as_array_mut().unwrap();
        let extra = source
            .map(|n| json!({"id":n.space,"name":n.space_name}))
            .filter(|s| !spaces.iter().any(|existing| existing["id"] == s["id"]));
        if let Some(space) = &extra {
            bytes += space.to_string().len() + 1;
        }
        bytes += item.to_string().len() + 1;
        if bytes > PAGE_BYTES {
            result["next_cursor"] = json!(format!("{index}:{revision}"));
            break;
        }
        if let Some(space) = extra {
            spaces.push(space);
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
    result["note"] = page;
    Ok(result)
}

fn body_chunks(mut body: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        if body.is_empty() {
            return None;
        }
        let (chunk, rest) = body.split_at(body.floor_char_boundary(1024));
        body = rest;
        Some(chunk)
    })
}
