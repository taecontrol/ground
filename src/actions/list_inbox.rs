use super::catalog::{paginate, spaces_schema};
use crate::access::credentials::AgentPermit;
use crate::models::AttentionRevision;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date, today};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub(super) fn tool() -> Value {
    json!({
        "title":"List my Inbox",
        "description":"Find requests for this agent without clearing them. Call with {}. Unfinished cards overdue or due within seven days come first, then the oldest requests. Snoozed requests return on their UTC date. Pass next_cursor as cursor until null. Collect Spaces by ID across pages. Restart on stale_cursor. Pass an item's number to read_note for the current request, proposal and replies.",
        "outputSchema":{"type":"object","properties":{
            "spaces":spaces_schema(),
            "items":{"type":"array","items":{"type":"object","required":["space","number","title","due","recipient","revision","since","assigned","explicit"],"properties":{
                "space":{"type":"string","format":"uuid"},"number":{"type":"integer"},"title":{"type":"string"},
                "due":{"type":["string","null"],"format":"date"},"recipient":{"type":"integer"},"revision":{"type":"integer"},
                "since":{"type":"string","format":"date-time"},"assigned":{"type":"boolean"},"explicit":{"type":"boolean"}
            }}}
        }}
    })
}

#[derive(db::FromRow, Serialize)]
struct Item {
    space: Uuid,
    number: i64,
    title: String,
    #[serde(skip)]
    state: Option<i32>,
    due: Option<Date>,
    recipient: i64,
    revision: i32,
    since: Timestamp,
    assigned: bool,
    explicit: bool,
}

pub(super) async fn run(permit: AgentPermit, args: &Value, result: Value) -> laravel::Result<Value> {
    let spaces = permit
        .search_spaces(None)
        .await?
        .into_iter()
        .map(|s| (s.id, s))
        .collect::<BTreeMap<_, _>>();
    let day = today();
    let mut items = current(permit.agent(), spaces.keys().copied().collect())
        .filter(col("ar.snoozed_until").is_null() | col("ar.snoozed_until").le(day))
        .get::<Item>()
        .await?;
    items.sort_by_cached_key(|item| {
        let unfinished = spaces[&item.space]
            .states
            .0
            .iter()
            .any(|s| Some(s.id) == item.state && !s.is_finished());
        priority(day, item.due, unfinished, item.since, item.number)
    });
    let scope = spaces
        .values()
        .map(|s| json!({"id":s.id,"name":s.name}))
        .collect::<Vec<_>>();
    let snapshot = serde_json::to_string(&("list_inbox", permit.agent(), &scope, &items))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let scope = scope.into_iter().map(|space| ("spaces", space, None));
    let entries = items.iter().map(|item| {
        let space = json!({"id":item.space,"name":spaces[&item.space].name});
        ("items", json!(item), Some(space))
    });
    let mut page = Vec::new();
    let mut result = paginate(args, result, &revision, 0, scope.chain(entries), |_, v| page.push(v));
    result["items"] = Value::Array(page);
    Ok(result)
}

pub(super) fn open(recipient: i64) -> db::Builder {
    AttentionRevision::current()
        .join("notes as n", col("n.id").eq(col("ar.note_id")))
        .filter(col("ar.recipient_id").eq(recipient) & col("ar.active").eq(true))
        .filter(col("n.trashed_at").is_null())
}

pub(super) fn current(recipient: i64, spaces: Vec<Uuid>) -> db::Builder {
    open(recipient)
        .filter(col("n.space_id").is_in(spaces))
        .select([
            "n.space_id as space",
            "n.number",
            "n.title",
            "n.state",
            "n.due",
            "ar.recipient_id as recipient",
            "ar.revision",
            "ar.assigned",
            "ar.explicit",
        ])
        .add_select([db::raw!(
            "(select start.created_at from attention_revisions as start
            where start.note_id = ar.note_id and start.recipient_id = ar.recipient_id and start.revision =
            1 + coalesce((select max(closed.revision) from attention_revisions as closed
            where closed.note_id = ar.note_id and closed.recipient_id = ar.recipient_id and not closed.active), 0))"
        )
        .alias("since")])
}

pub(super) fn priority(
    day: Date,
    due: Option<Date>,
    unfinished: bool,
    since: Timestamp,
    number: i64,
) -> (bool, Option<Date>, Timestamp, i64) {
    let soon = day.saturating_add(laravel::time::Span::new().days(7));
    let near = due.filter(|date| unfinished && *date <= soon);
    (near.is_none(), near, since, number)
}
