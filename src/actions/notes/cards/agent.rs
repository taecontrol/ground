use super::{Change, InitialCard, assignees};
use crate::access::{Refusal, credentials::AgentPermit};
use crate::actions::catalog::{
    failure, invalid, non_negative_integer, paginate, positive_integer, space_ids_schema, spaces_schema, uuid,
};
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::time::civil::Date;
use serde_json::{Value, json};

pub(in crate::actions) fn list_input() -> Value {
    json!({"type":"object","required":["space"],"additionalProperties":false,"properties":{
            "space":{"type":"string","format":"uuid"},"cursor":{"type":"string"}}})
}

pub(in crate::actions) fn list_tool() -> Value {
    json!({
        "title":"List assignees",
        "description":"Find eligible assignee IDs before creating or reassigning a card. Pass space from list_spaces. Requires write access. Results include active people and agents who can read the Space. Use assignees[].id for assignee. Pass next_cursor as cursor with the same space until null. Restart on stale_cursor.",
        "outputSchema":{"type":"object","properties":{"spaces":spaces_schema(),
            "assignees":{"type":"array","items":{"type":"object","required":["id","name","kind"],"properties":{
                "id":{"type":"integer"},"name":{"type":"string"},"kind":{"enum":["person","agent"]}
            }}}}}
    })
}

pub(in crate::actions) async fn list(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(space) = uuid(&args["space"]) else {
        return Ok(invalid(result, "space"));
    };
    let agent = permit.agent();
    let permit = match permit.for_notes(space).await {
        Ok(access) => access,
        Err(e) if matches!(e.downcast_ref::<Refusal>(), Some(Refusal::NotFound)) => {
            return Ok(failure(result, "not_found", "space"));
        }
        Err(e) => return Err(e),
    };
    result["spaces"] = json!([{"id":space,"name":permit.reached().space.name}]);
    if !permit.writable() {
        return Ok(failure(result, "read_only", "space"));
    }
    let roster = assignees(permit.reached()).await?;
    let snapshot = serde_json::to_string(&(agent, space, &roster))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let mut page = Vec::new();
    let items = roster.iter().map(|member| ("assignees", json!(member), None));
    let mut result = paginate(args, result, &revision, 0, items, |_, member| page.push(member));
    result["assignees"] = json!(page);
    Ok(result)
}

pub(in crate::actions) fn initial_schema() -> Value {
    json!({"type":"object","required":["state","assignee"],"additionalProperties":false,"properties":{
        "state":{"type":"integer","minimum":1,"maximum":i32::MAX},
        "assignee":{"type":"integer","minimum":1},
        "due":{"type":["string","null"],"format":"date"},
        "external_reference":{"type":["string","null"],"maxLength":2048,"description":"Unique in the Space, up to 2048 bytes."}
    }})
}

pub(in crate::actions) fn update_input() -> Value {
    let mut create = initial_schema();
    let fields = create["properties"].clone();
    create["properties"]["kind"] = json!({"const":"create"});
    create["required"] = json!(["kind", "state", "assignee"]);
    let single = |kind: &str, key: &str, field: Value| {
        json!({"type":"object","required":["kind",key],"additionalProperties":false,
        "properties":{"kind":{"const":kind},(key):field}})
    };
    let variants = json!([create,single("state","state",fields["state"].clone()),single("assignee","assignee",fields["assignee"].clone()),
        single("date","due",json!({"type":"string","format":"date"})),single("reference","external_reference",fields["external_reference"].clone()),
        {"type":"object","required":["kind"],"additionalProperties":false,"properties":{"kind":{"enum":["clear_date","remove"]}}}]);
    json!({"type":"object","required":["number","card_version","change"],"additionalProperties":false,"properties":{
        "number":{"type":"integer","minimum":1},"card_version":{"type":"integer","minimum":0},"change":{"oneOf":variants}
    }})
}

pub(in crate::actions) fn update_tool() -> Value {
    json!({
        "title":"Update card",
        "description":"Change one card property or convert a note. Pass number and card_version from read_note, even for plain notes. For a move, use change like {\"kind\":\"state\",\"state\":2} with a column ID from list_spaces. Use kind create with state and assignee to turn a note into a card. To reassign, use kind assignee and set assignee to an ID from list_assignees. Use date with due (YYYY-MM-DD), clear_date, or reference with external_reference (null to clear). Use remove to keep the note without a card. Moving unfinished work to Finished clears open requests. On stale_version, reread before retrying.",
        "outputSchema":{"type":"object","properties":{"spaces":space_ids_schema(),
            "note":{"type":["object","null"],"required":["number","card_version"],"properties":{"number":{"type":"integer"},"card_version":{"type":"integer"}}}
        }}
    })
}

fn parse(value: &Value, initial: bool) -> Result<Change, &'static str> {
    let invalid = if initial { "card" } else { "change" };
    let mut obj = value.as_object().ok_or(invalid)?.clone();
    if initial && obj.insert("kind".into(), json!("create")).is_some() {
        return Err(invalid);
    }
    let kind = obj.get("kind").and_then(Value::as_str).ok_or(invalid)?;
    if matches!(kind, "clear_date" | "remove") && obj.len() != 1 {
        return Err(invalid);
    }
    if kind == "date" || obj.get("due").is_some_and(|due| !due.is_null()) {
        let text = obj.get("due").and_then(Value::as_str).ok_or("due")?;
        let parsed = text.parse::<Date>().map_err(|_| "due")?;
        if parsed.year() < 1 || parsed.to_string() != text {
            return Err("due");
        }
    }
    match obj.get("external_reference") {
        Some(Value::Null | Value::String(_)) => {}
        None if kind != "reference" => {}
        _ => return Err("external_reference"),
    }
    for key in ["assignee", "state"] {
        if let Some(id) = obj.get_mut(key) {
            let number = positive_integer(id).ok_or(key)?;
            if key == "state" && number > i64::from(i32::MAX) {
                return Err(key);
            }
            *id = json!(number);
        }
    }
    serde_json::from_value(Value::Object(obj)).map_err(|_| invalid)
}

pub(in crate::actions) fn initial(value: &Value) -> Result<(InitialCard, Option<String>), &'static str> {
    let Change::Create {
        state,
        assignee,
        due,
        external_reference,
    } = parse(value, true)?
    else {
        return Err("card");
    };
    Ok((InitialCard { state, assignee, due }, external_reference))
}

pub(in crate::actions) async fn update(
    mut target: crate::access::WritableNote,
    args: &Value,
    mut result: Value,
) -> laravel::Result<Value> {
    let Some(version) = non_negative_integer(&args["card_version"]) else {
        return Ok(invalid(result, "card_version"));
    };
    if version != i64::from(target.note.card_version) {
        return crate::actions::catalog::stale_card(result, &target.note).await;
    }
    let change = match parse(&args["change"], false) {
        Ok(change) => change,
        Err(field) => return Ok(invalid(result, field)),
    };
    let updated = laravel::db::transaction(async |_| super::write(&mut target, change, None).await).await;
    match updated {
        Ok(_) => {
            result["note"] = json!({"number":target.note.number,"card_version":target.note.card_version});
            Ok(result)
        }
        Err(error) => rejected(result, error),
    }
}

pub(in crate::actions) fn rejected(result: Value, error: laravel::Error) -> laravel::Result<Value> {
    if super::reference_in_use(&error) {
        return Ok(failure(result, "reference_in_use", "external_reference"));
    }
    match error.downcast_ref::<super::InvalidCard>() {
        Some(problem) => Ok(invalid(result, problem.0)),
        None => Err(error),
    }
}
