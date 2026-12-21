use std::collections::HashMap;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::catalog::{self, failure, invalid, space_ids_schema, uuid};
use super::spaces::states;
use crate::access::{Refusal, WritableColumns, credentials::AgentPermit};
use crate::models::{Change, ColumnCategory, SpaceEvent, SpaceEventKind, State};
use crate::support::secrets;

pub(super) fn input() -> Value {
    let name = json!({"type":"string","minLength":1,"maxLength":80});
    let category = json!({"enum":["pending","in_progress","finished"]});
    json!({"type":"object","required":["space","columns_version","columns"],"additionalProperties":false,
    "properties":{
        "space":{"type":"string","format":"uuid"},
        "columns_version":{"type":"string"},
        "columns":{"type":"array","minItems":1,"items":{"oneOf":[
            {"type":"object","required":["id"],"additionalProperties":false,
             "properties":{"id":{"type":"integer","minimum":1,"maximum":i32::MAX},"name":name,"category":category}},
            {"type":"object","required":["name","category"],"additionalProperties":false,
             "properties":{"name":name,"category":category}}
        ]}}
    }})
}

pub(super) fn tool() -> Value {
    json!({
        "title":"Configure board columns",
        "description":"Set one Space's columns in a single write. Requires write access. Read all parts of list_spaces first. Pass space, columns_version and columns in final order. Include every existing ID exactly once, with optional name or category changes. For new columns omit id and give name and category. Only people can remove columns on the web. Cards stay in their columns. A finished category hides them from Work without clearing requests. Use column_ids in input order for cards. If the reply is lost repeat the exact input. On stale_version read again and check the plan.",
        "outputSchema":{"type":"object","properties":{
            "spaces":space_ids_schema(),"columns_version":{"type":["string","null"]},
            "column_ids":{"type":"array","items":{"type":"integer"}}
        }}
    })
}

pub(super) fn latest() -> db::Builder {
    db::table("space_events")
        .filter(col("kind").is_in([
            SpaceEventKind::StateAdded,
            SpaceEventKind::StateEdited,
            SpaceEventKind::StateDeleted,
            SpaceEventKind::ColumnsReordered,
        ]))
        .order_by(col("id").desc())
        .limit(1)
}

pub(super) fn version(space: Uuid, event: Option<i64>) -> String {
    URL_SAFE_NO_PAD.encode(secrets::digest(&format!("{space}:{}", event.unwrap_or_default())))
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(id) = uuid(&args["space"]) else {
        return Ok(invalid(result, "space"));
    };
    let target = match permit.for_columns(id).await {
        Ok(target) => target,
        Err(e) => match e.downcast_ref::<Refusal>() {
            Some(Refusal::NotFound) => return Ok(failure(result, "not_found", "space")),
            Some(Refusal::NotOnList) => {
                result["spaces"] = json!([{"id":id}]);
                return Ok(failure(result, "read_only", "space"));
            }
            _ => return Err(e),
        },
    };
    result["spaces"] = json!([{"id":id}]);
    let Some(seen) = args["columns_version"].as_str() else {
        return Ok(invalid(result, "columns_version"));
    };
    let Some(columns) = args["columns"].as_array().filter(|columns| !columns.is_empty()) else {
        return Ok(invalid(result, "columns"));
    };
    let Some(columns) = columns.iter().map(Column::parse).collect::<Option<Vec<_>>>() else {
        return Ok(invalid(result, "columns"));
    };
    let last = latest()
        .filter(col("space_id").eq(id))
        .select(["id", "actor_id", "client", "created_at", "detail"])
        .first::<(i64, i64, String, laravel::time::Timestamp, Value)>()
        .await?;
    let current = version(id, last.as_ref().map(|row| row.0));
    let request = URL_SAFE_NO_PAD.encode(secrets::digest(&serde_json::to_string(&(id, seen, &columns))?));
    let existing = &target.space.states.0;
    if seen != current {
        let Some((_, by, client, at, detail)) = last else {
            return Ok(failure(result, "stale_version", "columns_version"));
        };
        if by != target.stamp.author || detail["configuration"] != request {
            return catalog::stale(result, "columns_version", by, &client, at).await;
        }
        result["columns_version"] = json!(current);
        result["column_ids"] = json!(ids(existing));
        return Ok(result);
    }
    let retired = if columns.len() > existing.len() {
        states::deleted(id).await?
    } else {
        Vec::new()
    };
    let Some(plan) = Plan::build(existing, &retired, columns) else {
        return Ok(invalid(result, "columns"));
    };
    let mut saved = result.clone();
    saved["columns_version"] = json!(current);
    saved["column_ids"] = json!(ids(&plan.states));
    if saved.to_string().len() > catalog::PAGE_BYTES {
        return Ok(invalid(result, "columns"));
    }
    if !plan.events.is_empty() {
        let event = save(target, plan, request).await?;
        saved["columns_version"] = json!(version(id, Some(event)));
    }
    Ok(saved)
}

fn ids(states: &[State]) -> Vec<i32> {
    states.iter().map(|s| s.id).collect()
}

#[derive(Deserialize, Serialize)]
#[serde(untagged, deny_unknown_fields)]
enum Column {
    Existing {
        id: i32,
        name: Option<String>,
        category: Option<ColumnCategory>,
    },
    New {
        name: String,
        category: ColumnCategory,
    },
}

impl Column {
    fn parse(value: &Value) -> Option<Self> {
        if value.as_object()?.values().any(Value::is_null) {
            return None;
        }
        let mut column = value.clone();
        if let Some(id) = column.get_mut("id") {
            *id = json!(catalog::positive_integer(id)?);
        }
        serde_json::from_value(column).ok()
    }
}

struct Plan {
    states: Vec<State>,
    events: Vec<(SpaceEventKind, Change)>,
}

impl Plan {
    fn build(existing: &[State], retired: &[State], columns: Vec<Column>) -> Option<Self> {
        let mut remaining: HashMap<_, _> = existing.iter().map(|s| (s.id, s)).collect();
        let mut last = states::last_id(existing, retired);
        let mut appended = ids(existing);
        let mut states = Vec::with_capacity(columns.len());
        let mut events = Vec::new();
        for column in columns {
            let state = match column {
                Column::Existing { id, name, category } => {
                    let old = remaining.remove(&id)?;
                    let renamed = name.filter(|name| name.trim() != old.en);
                    let next = states::edited(old, renamed, category.unwrap_or(old.category)).ok()?;
                    if old != &next {
                        events.push((
                            SpaceEventKind::StateEdited,
                            Change::State {
                                from: Some(old.clone()),
                                to: next.clone(),
                            },
                        ));
                    }
                    next
                }
                Column::New { name, category } => {
                    last = last.checked_add(1)?;
                    let next = states::new_column(last, Uuid::new_v4(), states::label(name).ok()?, category);
                    appended.push(last);
                    events.push((
                        SpaceEventKind::StateAdded,
                        Change::State {
                            from: None,
                            to: next.clone(),
                        },
                    ));
                    next
                }
            };
            states.push(state);
        }
        if !remaining.is_empty() {
            return None;
        }
        let order = ids(&states);
        if order != appended {
            events.push((
                SpaceEventKind::ColumnsReordered,
                Change::Columns {
                    from: appended,
                    to: order,
                },
            ));
        }
        Some(Self { states, events })
    }
}

async fn save(target: WritableColumns, plan: Plan, request: String) -> laravel::Result<i64> {
    let WritableColumns { mut space, stamp } = target;
    let Plan { states, events } = plan;
    update!(space {
        states: db::Json(states)
    })
    .await?;
    let mut last = 0;
    for (kind, change) in events {
        let mut detail = json!(change);
        detail["configuration"] = json!(request);
        let event = create!(SpaceEvent {
            space_id: space.id,
            kind,
            actor_id: stamp.author,
            client: &stamp.client,
            credential_id: stamp.credential,
            detail,
            created_at: stamp.at,
        })
        .await?;
        last = event.id;
        super::webhooks::space_event(event).await?;
    }
    Ok(last)
}
