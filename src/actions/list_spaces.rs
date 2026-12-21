use super::catalog::{PAGE_BYTES, continuation, failure, invalid};
use super::configure_columns;
use crate::access::credentials::AgentPermit;
use crate::models::State;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use serde_json::{Value, json};

const DESCRIPTION: &str = "Start here to find accessible Spaces, their purposes, optional guides and board columns. Call with {}. Use Space and column IDs, since names can repeat. Pass next_cursor as cursor until null. For each Space ID, join guide.body and columns in part order from zero. On stale_cursor, discard the pages and restart.";

pub fn tool() -> Value {
    let column = json!({
        "type":"object","required":["id","name","category"],
        "properties":{"id":{"type":"integer"},"name":{"type":"string"},"category":{"enum":["pending","in_progress","finished"]}}
    });
    let guide = json!({
        "type":["object","null"],"required":["number","title","body"],
        "properties":{"number":{"type":"integer"},"title":{"type":"string"},"body":{"type":"string"}}
    });
    let space = json!({
        "type":"object","required":["id","name","purpose","guide","columns","columns_version","part"],
        "properties":{
            "id":{"type":"string","format":"uuid"},"name":{"type":"string"},"purpose":{"type":["string","null"]},
            "columns_version":{"type":"string"},"guide":guide,"columns":{"type":"array","items":column},"part":{"type":"integer","minimum":0}
        }
    });
    json!({
        "title":"List Spaces","description":DESCRIPTION,
        "outputSchema":{"type":"object","properties":{"spaces":{"type":"array","items":space}}}
    })
}

#[derive(db::FromRow)]
struct Row {
    id: Uuid,
    name: String,
    purpose: Option<String>,
    states: db::Json<Vec<State>>,
    column_changes: i64,
    number: Option<i64>,
    title: Option<String>,
    body: Option<String>,
    text_version: Option<i32>,
}

const BODY_CHARS: usize = 2048;
const COLUMNS: usize = 8;

impl Row {
    fn revision(&self) -> String {
        let version = json!([
            self.name,
            self.purpose,
            self.states.0,
            self.column_changes,
            self.number,
            self.text_version
        ]);
        URL_SAFE_NO_PAD.encode(secrets::digest(&version.to_string()))
    }

    fn part(&self, part: usize) -> (Value, bool) {
        let mut columns = self.states.0.iter().skip(part * COLUMNS);
        let items: Vec<_> = columns
            .by_ref()
            .take(COLUMNS)
            .map(|state| json!({"id":state.id,"name":state.en,"category":state.category()}))
            .collect();
        let mut more = columns.next().is_some();
        let guide = self.number.map(|number| {
            let mut chars = self.body.as_deref().unwrap_or_default().chars().skip(part * BODY_CHARS);
            let body: String = chars.by_ref().take(BODY_CHARS).collect();
            more |= chars.next().is_some();
            json!({"number":number,"title":self.title,"body":body})
        });
        (
            json!({"id":self.id,"name":self.name,"purpose":self.purpose,"columns":items,"columns_version":configure_columns::version(self.id,self.column_changes),"guide":guide,"part":part}),
            more,
        )
    }
}

struct Cursor {
    id: Uuid,
    part: usize,
    revision: Option<String>,
}

impl Cursor {
    fn parse(value: &Value) -> Option<Self> {
        let raw = value.as_str()?;
        if let Ok(id) = Uuid::parse_str(raw) {
            return Some(Self {
                id,
                part: 0,
                revision: None,
            });
        }
        let (id, tail) = raw.split_once(':')?;
        let (part, revision) = continuation(tail)?;
        Some(Self {
            id: Uuid::parse_str(id).ok()?,
            part,
            revision: Some(revision.to_owned()),
        })
    }
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let cursor = match args.get("cursor") {
        None => None,
        Some(value) => match Cursor::parse(value) {
            Some(cursor) => Some(cursor),
            None => return Ok(invalid(result, "cursor")),
        },
    };
    let mut rows = permit
        .list_spaces()
        .left_join(
            "notes as n",
            col("n.space_id").eq(col("s.id")) & col("n.number").eq(col("s.guide_note")) & col("n.trashed_at").is_null(),
        )
        .filter(cursor.as_ref().map(|c| col("s.id").ge(c.id)))
        .order_by(col("s.id").asc())
        .select([
            "s.id",
            "s.name",
            "s.purpose",
            "s.states",
            "n.number",
            "n.title",
            "n.body",
            "n.text_version",
        ])
        .add_select([configure_columns::events()
            .filter(col("space_id").eq(col("s.id")))
            .select([col("*").count()])
            .alias("column_changes")])
        .cursor::<Row>();
    let mut next = rows.try_next().await?;
    let mut part = 0;
    if let Some(c) = cursor
        && let Some(revision) = c.revision
    {
        let Some(row) = next.as_ref().filter(|row| row.id == c.id && row.revision() == revision) else {
            return Ok(failure(result, "stale_cursor", "cursor"));
        };
        part = c.part;
        if part * COLUMNS >= row.states.0.len()
            && part * BODY_CHARS >= row.body.as_deref().unwrap_or_default().chars().count()
        {
            return Ok(invalid(result, "cursor"));
        }
    }
    let mut spaces = Vec::new();
    let mut bytes = 0;
    while let Some(row) = next {
        let (item, more) = row.part(part);
        bytes += item.to_string().len() + 1;
        if !spaces.is_empty() && bytes > PAGE_BYTES {
            result["next_cursor"] = json!(row.id);
            break;
        }
        spaces.push(item);
        if more {
            result["next_cursor"] = json!(format!("{}:{}:{}", row.id, part + 1, row.revision()));
            break;
        }
        part = 0;
        next = rows.try_next().await?;
    }
    result["spaces"] = Value::Array(spaces);
    Ok(result)
}
