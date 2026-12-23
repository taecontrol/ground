use super::{FindNotes, current_notes, search_spaces, semantic};
use crate::access::credentials::AgentPermit;
use crate::actions::catalog::{Output, continuation, invalid, paginate, positive_integer, spaces_schema};
use crate::actions::notes::cards;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::db::col;
use laravel::str::Uuid;
use laravel::time::civil::Date;
use serde_json::{Value, json};

const DESCRIPTION: &str = "Find readable notes and cards by query or filters. Words match prefixes in titles, text and tags regardless of case or accents. When enabled, search also finds notes by meaning. Try {\"query\":\"billing\"} or {\"query\":\"#142\"}. Filters combine. Use space with a state ID, or category across Spaces. Newest text edits come first. Open a hit by number with read_note. Repeat the arguments with next_cursor as cursor until null. Collect Spaces by ID, including those with no matches. Restart on stale_cursor.";

pub(in crate::actions) fn input(schema: &mut Value) {
    let fields = &mut schema["properties"];
    fields["query"] = json!({"type":"string","minLength":1,"maxLength":200});
    fields["space"] = json!({"type":"string","format":"uuid","description":"Space ID from list_spaces."});
    fields["tag"] = json!({"type":"string","minLength":1,"maxLength":60,"description":"Exact tag."});
    fields["state"] = json!({"type":"integer","minimum":1,"maximum":i32::MAX,"description":"Column ID from list_spaces. Requires space."});
    fields["category"] = json!({"enum":["pending","in_progress","finished"]});
    fields["assignee"] = json!({"type":"integer","minimum":1,"description":"Member ID."});
    fields["due_from"] = json!({"type":"string","format":"date","description":"First due date, inclusive."});
    fields["due_to"] = json!({"type":"string","format":"date","description":"Last due date, inclusive."});
    fields["external_reference"] = json!({"type":"string","minLength":1,"maxLength":2048,"description":"Exact tracker reference, up to 2048 bytes."});
}

pub(in crate::actions) fn tool() -> Value {
    let hit = json!({"type":"object","required":["number","space","title","excerpt","finished"],"properties":{
        "number":{"type":"integer"},"space":{"type":"string","format":"uuid"},"title":{"type":"string"},
        "excerpt":{"type":"string"},"finished":{"type":"boolean"}
    }});
    json!({
        "title":"Search notes","description":DESCRIPTION,
        "outputSchema":{"type":"object","properties":{
            "spaces":spaces_schema(),
            "total":{"type":"integer","minimum":0,"description":"Matching notes across all pages."},
            "hits":{"type":"array","items":hit}
        }}
    })
}

pub(crate) struct Pending {
    search: FindNotes,
    args: Value,
    category: Option<String>,
    result: Value,
}

impl Pending {
    pub(crate) async fn embed(&mut self) {
        self.search.meaning = semantic::Query::embed(&self.search.query).await;
    }

    pub(crate) async fn read(self, permit: AgentPermit) -> laravel::Result<Value> {
        results(permit, &self.args, self.result, self.search, self.category.as_deref()).await
    }
}

pub(in crate::actions) async fn run(permit: AgentPermit, args: &Value, result: Value) -> laravel::Result<Output> {
    let (search, category) = match filters(args) {
        Ok(filters) => filters,
        Err(field) => return Ok(Output::Ready(invalid(result, field))),
    };
    if args
        .get("cursor")
        .is_some_and(|v| v.as_str().and_then(continuation).is_none())
    {
        return Ok(Output::Ready(invalid(result, "cursor")));
    }
    if search.by_meaning() && search.has_index(permit.readable_spaces()).await? {
        return Ok(Output::Search(Box::new(Pending {
            search,
            args: args.clone(),
            category: category.map(str::to_owned),
            result,
        })));
    }
    results(permit, args, result, search, category).await.map(Output::Ready)
}

async fn results(
    permit: AgentPermit,
    args: &Value,
    result: Value,
    search: FindNotes,
    category: Option<&str>,
) -> laravel::Result<Value> {
    let spaces = search_spaces(permit.search_spaces(search.space).await?);
    let visible = current_notes().filter(col("space_id").is_in(spaces.keys().copied().collect::<Vec<_>>()));
    let hits = search.hits(visible, &spaces, category, None).await?;
    let covered = spaces.iter().map(|(id, s)| (id, &s.name)).collect::<Vec<_>>();
    let numbers = hits.iter().map(|hit| hit.number).collect::<Vec<_>>();
    let snapshot = serde_json::to_string(&(permit.agent(), &search, category, &covered, &numbers))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let scope = covered
        .iter()
        .map(|(id, name)| ("spaces", json!({"id":id,"name":name}), None));
    let matches = hits.iter().map(|h| {
        let source = json!({"id":h.space,"name":spaces[&h.space].name});
        let hit = json!({"number":h.number,"title":h.title,"space":h.space,"excerpt":h.excerpt,"finished":h.finished});
        ("hits", hit, Some(source))
    });
    let mut page = Vec::new();
    let mut result = paginate(
        args,
        result,
        &revision,
        hits.len().to_string().len(),
        scope.chain(matches),
        |_, item| page.push(item),
    );
    if result["error"].is_null() {
        result["total"] = json!(hits.len());
        result["hits"] = Value::Array(page);
    }
    Ok(result)
}

fn filters(args: &Value) -> Result<(FindNotes, Option<&str>), &'static str> {
    let text = |field: &'static str, max: usize| {
        args.get(field)
            .map(|v| {
                v.as_str()
                    .filter(|s| !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(char::is_control))
                    .ok_or(field)
            })
            .transpose()
    };
    let date = |field: &'static str| {
        text(field, 10)?
            .map(|s| {
                s.parse::<Date>()
                    .ok()
                    .filter(|d| d.year() > 0 && d.to_string() == s)
                    .ok_or(field)
            })
            .transpose()
    };
    let query = text("query", 200)?.unwrap_or_default().trim();
    if !query.is_empty() && !query.chars().any(char::is_alphanumeric) {
        return Err("query");
    }
    let space = text("space", 36)?
        .map(|s| Uuid::parse_str(s).ok().filter(|_| s.len() == 36).ok_or("space"))
        .transpose()?;
    let state = args
        .get("state")
        .map(|v| {
            positive_integer(v)
                .and_then(|n| i32::try_from(n).ok())
                .filter(|_| space.is_some())
                .ok_or("state")
        })
        .transpose()?;
    let category = text("category", 11)?;
    if category.is_some_and(|s| !matches!(s, "pending" | "in_progress" | "finished")) {
        return Err("category");
    }
    let from = date("due_from")?;
    let to = date("due_to")?;
    if from.zip(to).is_some_and(|(start, end)| start > end) {
        return Err("due_to");
    }
    let reference = cards::reference(text("external_reference", 2048)?).map_err(|_| "external_reference")?;
    let search = FindNotes {
        meaning: None,
        query: query.to_owned(),
        space,
        tag: text("tag", 60)?.map(str::to_owned),
        state: state.map(|id| id.to_string()),
        assignee: args
            .get("assignee")
            .map(|v| positive_integer(v).ok_or("assignee"))
            .transpose()?,
        from,
        to,
        reference: reference.map(str::to_owned),
    };
    if query.is_empty() && !search.filtered() && category.is_none() {
        return Err("query");
    }
    Ok((search, category))
}
