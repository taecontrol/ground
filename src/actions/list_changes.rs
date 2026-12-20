use super::catalog::{PAGE_BYTES, failure, invalid};
use crate::access::credentials::AgentPermit;
use laravel::crypt;
use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub(super) fn change_schema() -> Value {
    json!({"type":"object","required":["space","number","kind","by","at"],"properties":{
        "space":{"type":"string","format":"uuid"},"number":{"type":"integer"},
        "kind":{"enum":["created","edited","card_created","card_removed","moved","assignee_changed",
            "due_changed","reference_changed","file_added","file_removed","note_trashed","note_restored","note_purged",
            "attention_changed","replied"]},
        "by":{"type":"object","required":["name","kind"],"properties":{
            "id":{"type":"integer"},"name":{"type":"string"},"kind":{"enum":["person","agent"]},"client":{"type":"string"}}},
        "recipient":{"type":"integer"},"revision":{"type":"integer"},"active":{"type":"boolean"},
        "action":{"enum":["requested","updated","saved","snoozed","processed","withdrawn","replied","assigned","unassigned","completed"]},
        "reply_to_revision":{"type":"integer","description":"Catch up across readable Spaces. Start with since (inclusive RFC 3339 time). Then send only cursor from next_cursor until caught_up is true. Save the final next_cursor for the next check. On stale_cursor restart from the original time. Combine Spaces across pages. Moves show the first and last columns, count and last mover and time per card per UTC day in the interval. Web edits show the last save per session. Replies stay separate. Before acting on a reply, use read_note to verify the author, recipient, proposal at reply_to_revision and current note."},
        "reply":{"type":"string"},
        "at":{"type":"string","format":"date-time"},"text_version":{"type":"integer"},"card_version":{"type":"integer"},
        "file":{"type":"string","format":"uuid"},"from":{"type":"integer"},"to":{"type":"integer"},"moves":{"type":"integer"}
    }})
}

pub(super) fn tool() -> Value {
    json!({
        "title":"List changes",
        "description":"Check changes in readable Spaces. Start with since (inclusive RFC 3339 time). Pass next_cursor as cursor until caught_up, then save it for the next check. On stale_cursor restart from the original time. Combine spaces across pages. Moves show the first and last columns and count per card per UTC day in this interval, with the last mover and time. Web edits show the last save per session. Replies stay separate. Verify the author and the proposal identified by number, recipient and reply_to_revision before acting. Use read_note for current content.",
        "outputSchema":{"type":"object","properties":{
            "spaces":{"type":"array","items":{"type":"object","required":["id","name"],
                "properties":{"id":{"type":"string","format":"uuid"},"name":{"type":"string"}}}},
            "changes":{"type":"array","items":change_schema()},"caught_up":{"type":"boolean"}
        }}
    })
}

#[derive(Serialize, Deserialize)]
struct Window {
    since: Option<Timestamp>,
    lower: i64,
    upper: Option<i64>,
    after: i64,
    quiet_space: Option<Uuid>,
}

impl Window {
    fn new(since: Option<Timestamp>, lower: i64) -> Self {
        Self {
            since,
            lower,
            upper: None,
            after: lower,
            quiet_space: None,
        }
    }

    fn seal(&self, agent: i64) -> laravel::Result<String> {
        let data = serde_json::to_string(&("list_changes", &laravel::config().app.url, agent, self))?;
        crypt::encrypt_string(&format!("{data:width$}", width = 256 + laravel::config().app.url.len()))
    }

    fn open(token: &str, agent: i64) -> Option<Self> {
        let data = crypt::decrypt_string(token).ok()?;
        let (operation, community, owner, window): (String, String, i64, Self) = serde_json::from_str(&data).ok()?;
        (operation == "list_changes" && community == laravel::config().app.url && agent == owner).then_some(window)
    }
}

fn start_time(raw: &str) -> Option<Timestamp> {
    if !matches!(raw.as_bytes().get(10), Some(b'T' | b't')) {
        return None;
    }
    let start = time::OffsetDateTime::parse(raw, &time::format_description::well_known::Rfc3339).ok()?;
    let nanos = start.unix_timestamp_nanos();
    let micros = nanos.div_euclid(1000) + i128::from(nanos.rem_euclid(1000) != 0);
    Timestamp::from_microsecond(i64::try_from(micros).ok()?.min(Timestamp::MAX.as_microsecond())).ok()
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let mut window = match (args.get("since"), args.get("cursor")) {
        (Some(value), None) => {
            let Some(since) = value.as_str().and_then(start_time) else {
                return Ok(invalid(result, "since"));
            };
            Window::new(Some(since), 0)
        }
        (None, Some(value)) => {
            let Some(raw) = value.as_str() else {
                return Ok(invalid(result, "cursor"));
            };
            let Some(window) = Window::open(raw, permit.agent()) else {
                return Ok(failure(result, "stale_cursor", "cursor"));
            };
            window
        }
        _ => return Ok(invalid(result, "arguments")),
    };
    let upper = match window.upper {
        Some(upper) => upper,
        None => db::table("change_counter")
            .value::<i64>("last")
            .await?
            .ok_or_else(|| laravel::abort(500))?,
    };
    window.upper = Some(upper);
    let mut rows = page(&permit, &window, upper).cursor::<Row>();
    let mut spaces = Vec::new();
    let mut changes = Vec::new();
    let mut bytes = result.to_string().len() + 1024;
    let mut caught_up = true;
    while let Some(row) = rows.try_next().await? {
        let line = row.line();
        let space = json!({"id":row.space,"name":row.name});
        let new_space = !spaces.contains(&space);
        if new_space {
            bytes += space.to_string().len() + 1;
        }
        if let Some(change) = &line {
            bytes += change.to_string().len() + 1;
        }
        if bytes > PAGE_BYTES && !spaces.is_empty() {
            caught_up = false;
            break;
        }
        if new_space {
            spaces.push(space);
        }
        if let (Some(change), Some(position)) = (line, row.position) {
            changes.push(change);
            window.after = position;
        } else {
            window.quiet_space = Some(row.space);
        }
    }
    if caught_up {
        window = Window::new(None, upper);
    }
    result["changes"] = Value::Array(changes);
    result["spaces"] = Value::Array(spaces);
    result["caught_up"] = json!(caught_up);
    result["next_cursor"] = json!(window.seal(permit.agent())?);
    Ok(result)
}

#[derive(db::FromRow)]
struct Row {
    space: Uuid,
    name: String,
    position: Option<i64>,
    number: Option<i64>,
    kind: Option<String>,
    at: Option<Timestamp>,
    author: Option<String>,
    attention_author: Option<i64>,
    member_kind: Option<String>,
    client: Option<String>,
    detail: Option<db::Json<serde_json::Map<String, Value>>>,
    first_state: Option<i32>,
    moves: Option<i64>,
}

impl Row {
    fn line(&self) -> Option<Value> {
        self.position?;
        let mut by = json!({"name":self.author,"kind":self.member_kind});
        if let Some(id) = self.attention_author {
            by["id"] = json!(id);
        }
        if self.kind.as_deref() != Some("note_purged") {
            by["client"] = json!(self.client);
        }
        let mut line = json!({"space":self.space,"number":self.number,"kind":self.kind,"by":by,"at":self.at});
        if let Some(detail) = &self.detail {
            for (key, value) in &detail.0 {
                line[key] = value.clone();
            }
        }
        if self.kind.as_deref() == Some("moved") {
            line["from"] = json!(self.first_state);
            line["moves"] = json!(self.moves);
        }
        Some(line)
    }
}

pub(super) async fn recent(permit: &AgentPermit, space: Uuid) -> laravel::Result<Vec<Value>> {
    let rows = grouped(permit, &Window::new(None, 0), i64::MAX, Some(space))
        .filter(col("s.id").eq(space))
        .order_by(col("c.position").desc())
        .limit(20)
        .get::<Row>()
        .await?;
    Ok(rows.iter().filter_map(Row::line).collect())
}

fn grouped(permit: &AgentPermit, window: &Window, upper: i64, space: Option<Uuid>) -> db::Builder {
    let groups = db::table("note_changes as c")
        .left_join("notes as n", col("c.note_id").eq(col("n.id")))
        .left_join("space_events as e", col("c.event_id").eq(col("e.id")))
        .filter(col("c.space_id").is_in(permit.readable_spaces()))
        .filter(col("c.space_id").eq_if_some(space))
        .filter(col("c.position").gt(window.lower) & col("c.position").le(upper))
        .filter(
            window
                .since
                .map(|since| db::raw!("coalesce(c.at, e.created_at) >= {since}")),
        )
        .filter(col("n.trashed_at").is_null())
        .select(["c.space_id"])
        .add_select([
            db::raw!("min(c.position)").alias("first_change"),
            db::raw!("max(c.position)").alias("last_change"),
            db::raw!("count(*)").alias("moves"),
        ])
        .group_by(["c.space_id", "c.note_id", "c.kind", "c.group_key"])
        .group_by([db::raw!("CASE WHEN c.group_key IS NULL THEN c.position END")]);

    permit
        .list_spaces()
        .left_join(db::sub(groups, "batch"), col("s.id").eq(col("batch.space_id")))
        .left_join("note_changes as c", col("batch.last_change").eq(col("c.position")))
        .left_join(
            "note_changes as first_entry",
            col("batch.first_change").eq(col("first_entry.position")),
        )
        .left_join("notes as n", col("c.note_id").eq(col("n.id")))
        .left_join("space_events as e", col("c.event_id").eq(col("e.id")))
        .left_join("members as m", db::raw!("m.id = coalesce(c.author, e.actor_id)"))
        .left_join(
            "attention_revisions as ar",
            col("ar.id").eq(col("c.position")) & col("ar.note_id").eq(col("n.id")),
        )
        .select([
            "s.id as space",
            "s.name",
            "c.position",
            "m.name as author",
            "m.kind as member_kind",
            "ar.author_id as attention_author",
            "batch.moves",
        ])
        .add_select([
            db::raw!(
                "CASE WHEN ar.id IS NULL THEN c.detail ELSE jsonb_strip_nulls(jsonb_build_object(
                'recipient', ar.recipient_id, 'revision', ar.revision, 'action', ar.action, 'active', ar.active,
                'reply', ar.reply, 'reply_to_revision', ar.reply_to_revision,
                'text_version', ar.text_version, 'card_version', ar.card_version)) END"
            )
            .alias("detail"),
            db::raw!("coalesce(n.number,(e.detail->>'to')::bigint)").alias("number"),
            db::raw!("coalesce(c.kind,e.kind)").alias("kind"),
            db::raw!("coalesce(c.at,e.created_at)").alias("at"),
            db::raw!("coalesce(c.client,e.client)").alias("client"),
            db::raw!("(first_entry.detail->>'from')::integer").alias("first_state"),
        ])
}

fn page(permit: &AgentPermit, window: &Window, upper: i64) -> db::Builder {
    let rows = grouped(permit, window, upper, None)
        .order_by(col("c.position").asc())
        .order_by(col("s.id").asc());
    match window.quiet_space {
        Some(space) => rows.filter(col("c.position").is_null() & col("s.id").gt(space)),
        None => rows.filter(col("c.position").is_null() | col("c.position").gt(window.after)),
    }
}
