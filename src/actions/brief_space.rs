use super::catalog::{PAGE_BYTES, failure, invalid, paginate, spaces_schema};
use super::{list_changes, notes, read_note};
use crate::access::credentials::AgentPermit;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::time::civil::Date;
use serde_json::{Value, json};

pub(super) fn tool() -> Value {
    let mut card = read_note::card_schema();
    card["type"] = json!("object");
    json!({
        "title":"Brief me on a Space",
        "description":"Get oriented in one Space before writing. Pass space from list_spaces to read its optional guide and unfinished cards in note number order. Only the first page includes recent changes (up to 20, newest first, grouped as in list_changes). Repeat with the same space and next_cursor as cursor until null. Join guide.body and cards in page order. On stale_cursor, discard the pages and restart.",
        "outputSchema":{"type":"object","properties":{
            "spaces":spaces_schema(),
            "guide":{"type":["object","null"],"required":["number","title","body"],"properties":{
                "number":{"type":"integer"},"title":{"type":"string"},"body":{"type":"string"}}},
            "cards":{"type":"array","items":{"type":"object","required":["number","title","card"],"properties":{
                "number":{"type":"integer"},"title":{"type":"string"},"card":card}}},
            "changes":{"type":"array","items":list_changes::change_schema()}
        }}
    })
}

#[derive(db::FromRow)]
struct Card {
    number: i64,
    title: String,
    state: i32,
    assignee: i64,
    due: Option<Date>,
    external_reference: Option<String>,
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(id) = args["space"]
        .as_str()
        .filter(|s| s.len() == 36)
        .and_then(|s| Uuid::parse_str(s).ok())
    else {
        return Ok(invalid(result, "space"));
    };
    let Some(space) = permit.search_spaces(Some(id)).await?.pop() else {
        return Ok(failure(result, "not_found", "space"));
    };
    result["spaces"] = json!([{"id":id,"name":space.name}]);
    let active = db::table("notes").filter(col("space_id").eq(id) & col("trashed_at").is_null());
    let guide = match space.guide_note {
        Some(number) => {
            active
                .clone()
                .filter(col("number").eq(number))
                .select(["number", "title", "body", "text_version"])
                .first::<(i64, String, String, i32)>()
                .await?
        }
        None => None,
    };
    let states = space
        .states
        .0
        .iter()
        .filter(|s| !s.is_finished())
        .map(|s| s.id)
        .collect::<Vec<_>>();
    let cards = active
        .filter(col("state").is_in(states))
        .select(["number", "title", "state", "assignee", "due", "external_reference"])
        .order_by(col("number").asc())
        .get::<Card>()
        .await?;
    let members = notes::members(cards.iter().map(|c| c.assignee)).await?;
    let recent = if args.get("cursor").is_none() {
        list_changes::recent(&permit, id).await?
    } else {
        Vec::new()
    };
    let numbers = cards.iter().map(|c| c.number).collect::<Vec<_>>();
    let version = guide.as_ref().map(|(number, _, _, v)| (number, v));
    let snapshot = serde_json::to_string(&(permit.agent(), &result["spaces"], version, numbers))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let mut summary = guide
        .as_ref()
        .map(|(number, title, _, _)| json!({"number":number,"title":title,"body":""}));
    let body = guide.as_ref().map(|(_, _, body, _)| body.as_str()).unwrap_or_default();
    let text = read_note::body_chunks(body).map(|part| ("body", json!(part), None));
    let rows = cards.into_iter().map(|c| {
        let card = notes::cards::Values::new(c.state, &members[&c.assignee], c.due, c.external_reference);
        ("cards", json!({"number":c.number,"title":c.title,"card":card}), None)
    });
    let mut items = text.chain(rows).peekable();
    let reserve = summary.as_ref().map_or(0, |v| v.to_string().len());
    if !recent.is_empty() {
        let first = items.peek().map_or(0, |(_, v, _)| v.to_string().len() + 1);
        let mut bytes = result.to_string().len() + reserve + first + 64;
        for line in recent {
            bytes += line.to_string().len() + 1;
            if bytes > PAGE_BYTES {
                break;
            }
            result["changes"].as_array_mut().unwrap().push(line);
        }
    }
    let mut content = String::new();
    let mut page = Vec::new();
    let mut result = paginate(args, result, &revision, reserve, items, |field, item| {
        if field == "body" {
            content.push_str(item.as_str().unwrap());
        } else {
            page.push(item);
        }
    });
    if result["error"].is_null() {
        if let Some(guide) = summary.as_mut() {
            guide["body"] = Value::String(content);
        }
        result["guide"] = json!(summary);
        result["cards"] = Value::Array(page);
    }
    Ok(result)
}
