use super::catalog::{failure, invalid, paginate, positive_integer, spaces_schema, uuid};
use crate::access::credentials::AgentPermit;
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::db::{self, col};
use laravel::str::Uuid;
use serde_json::{Value, json};

pub(super) fn input() -> Value {
    json!({"type":"object","required":["space","state"],"additionalProperties":false,"properties":{
        "space":{"type":"string","format":"uuid"},"state":{"type":"integer","minimum":1,"maximum":i32::MAX},
        "cursor":{"type":"string"}
    }})
}

pub(super) fn tool() -> Value {
    json!({
        "title":"List cards in a column",
        "description":"Read one column in board order, including finished columns. Use space and state from list_spaces. Collect cards across pages with the same arguments and next_cursor as cursor until null. Restart on stale_cursor. Use the card's movement and card_version with update_card to choose a position.",
        "outputSchema":{"type":"object","properties":{"spaces":spaces_schema(),
            "cards":{"type":"array","items":{"type":"object","required":["number","title","card_version","movement"],"properties":{
                "number":{"type":"integer"},"title":{"type":"string"},"card_version":{"type":"integer"},
                "movement":{"type":"string","format":"uuid"}
            }}}}}
    })
}

#[derive(db::FromRow, serde::Serialize)]
struct Card {
    number: i64,
    title: String,
    card_version: i32,
    movement: Uuid,
}

pub(super) async fn run(permit: AgentPermit, args: &Value, mut result: Value) -> laravel::Result<Value> {
    let Some(id) = uuid(&args["space"]) else {
        return Ok(invalid(result, "space"));
    };
    let Some(space) = permit.search_spaces(Some(id)).await?.pop() else {
        return Ok(failure(result, "not_found", "space"));
    };
    result["spaces"] = json!([{"id":id,"name":space.name}]);
    let Some(state) = positive_integer(&args["state"])
        .and_then(|n| i32::try_from(n).ok())
        .filter(|state| space.states.0.iter().any(|column| column.id == *state))
    else {
        return Ok(invalid(result, "state"));
    };
    let cards = db::table("notes")
        .join(
            "board_positions",
            col("board_space").eq(col("space_id"))
                & col("board_state").eq(col("state"))
                & col("board_number").eq(col("number")),
        )
        .filter(col("space_id").eq(id) & col("state").eq(state) & col("trashed_at").is_null())
        .select(["number", "title", "card_version", "movement"])
        .order_by(col("position").asc())
        .get::<Card>()
        .await?;
    let snapshot = serde_json::to_string(&(permit.agent(), &result["spaces"], state, &cards))?;
    let revision = URL_SAFE_NO_PAD.encode(secrets::digest(&snapshot));
    let mut page = Vec::new();
    let items = cards.into_iter().map(|card| ("cards", json!(card), None));
    let mut result = paginate(args, result, &revision, 0, items, |_, card| page.push(card));
    result["cards"] = json!(page);
    Ok(result)
}
