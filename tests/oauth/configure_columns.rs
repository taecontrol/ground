use super::*;
use app::models::{AttentionRevision, Note};
use laravel::db::{self, col};
use laravel::str::Uuid;

const TOOL: &str = "configure_columns";

async fn board(app: &Application, token: &str) -> Value {
    invoke(app, token, "list_spaces", json!({})).await["spaces"][0].clone()
}

#[laravel::test]
async fn a_writer_can_set_up_a_board_and_retry_over_http_without_moving_cards(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let api = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = api["access_token"].as_str().unwrap();
    let space = space(&app, &owner, "members_only").await;
    create_note::allow(&app, &owner, &space, agent).await;
    let number = create(&app, &owner, &space, "Interview", "First draft").await;
    app.put(format!("/notes/{number}/card"))
        .with_cookies_from(&owner)
        .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":2,"assignee":agent}}))
        .await
        .assert_ok();
    let initial = board(&app, &mcp).await;
    let hidden = super::space(&app, &owner, "members_only").await;
    app.put(format!("/spaces/{hidden}/columns"))
        .with_cookies_from(&owner)
        .json(json!({"seen":[1,2,3],"order":[2,1,3]}))
        .await
        .assert_no_content();
    let input = json!({"space":space,"columns_version":initial["columns_version"],"columns":[
        {"id":1,"name":"Idea"},{"name":"Pitch","category":"pending"},{"id":2,"name":"Draft"},
        {"name":"Scheduled","category":"in_progress"},{"id":3,"name":"Published"}
    ]});
    let saved = invoke(&app, &mcp, TOOL, input.clone()).await;
    assert!(saved["error"].is_null(), "{saved}");
    assert_eq!(saved["column_ids"], json!([1, 4, 2, 5, 3]));
    assert_eq!(saved["columns_version"], format!("{space}:6"));
    let mut retry = input.clone();
    retry["columns"][0]["id"] = json!(1.0);
    retry.sort_all_objects();
    let replay = app.post("/api/configure_columns").token(api).json(retry).await;
    replay.assert_ok();
    assert_eq!(replay.json(), saved);
    let current = board(&app, &mcp).await;
    assert_eq!(current["columns_version"], saved["columns_version"]);
    assert_ne!(current["columns_version"], initial["columns_version"]);
    assert_eq!(
        current["columns"][2],
        json!({"id":2,"name":"Draft","category":"in_progress"})
    );
    let credential = db::table("credentials")
        .filter(col("resource").eq(resource("mcp")))
        .value::<i64>("id")
        .await?
        .unwrap();
    let events = db::table("space_events")
        .filter(col("actor_id").eq(agent) & col("credential_id").eq(credential) & col("client").eq("Atlas"));
    assert_eq!(events.count().await?, 6);
    let new = invoke(
        &app,
        &mcp,
        "create_note",
        json!({"space":space,"title":"Outline","body":"Plan","card":{"state":saved["column_ids"][1],"assignee":agent}}),
    )
    .await;
    assert!(new["note"]["number"].is_number(), "{new}");
    let finish = json!({"space":space,"columns_version":saved["columns_version"],"columns":[{"id":1},{"id":4},{"id":2,"category":"finished"},{"id":5},{"id":3}]});
    app.post("/api/configure_columns")
        .token(api)
        .json(finish)
        .await
        .assert_ok();
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    assert_eq!(
        (note.state, note.card_version, note.assignee),
        (Some(2), 1, Some(agent))
    );
    assert!(AttentionRevision::latest(note.id, agent).await?.unwrap().active);
    assert_eq!(board(&app, &mcp).await["columns"][2]["category"], "finished");
    let stale = invoke(&app, &mcp, TOOL, input).await;
    assert_eq!(stale["error"]["code"], "stale_version");
    assert_eq!(stale["error"]["by"]["name"], "Faro");
    assert!(stale["columns_version"].is_null());
    Ok(())
}

#[laravel::test]
async fn only_current_writers_can_change_the_exact_set_they_read(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let mcp = connect(&app, &owner, &register(&app).await, agent).await;
    let space = space(&app, &owner, "open").await;
    let configure = async |input: Value| invoke(&app, &mcp, TOOL, input).await;
    let hidden = configure(json!({"space":space})).await;
    assert_eq!(hidden["error"]["code"], "not_found");
    assert_eq!(hidden, configure(json!({"space":Uuid::new_v4()})).await);
    grant(&app, &owner, &space, agent).await;
    let initial = board(&app, &mcp).await;
    let request =
        |columns: Value| json!({"space":space,"columns_version":initial["columns_version"],"columns":columns});
    let order = request(json!([{"id":3},{"id":2},{"id":1}]));
    assert_eq!(configure(order.clone()).await["error"]["code"], "read_only");
    create_note::allow(&app, &owner, &space, agent).await;
    let same = configure(request(initial["columns"].clone())).await;
    assert_eq!(same["columns_version"], initial["columns_version"]);
    let mut oversized = initial["columns"].as_array().unwrap().clone();
    oversized.extend(vec![json!({"name":"Review","category":"pending"}); 3600]);
    let rejected = configure(request(json!(oversized))).await;
    assert_eq!(rejected["error"]["code"], "invalid_arguments");
    assert_eq!(rejected["column_ids"].as_array().unwrap().len(), 0);
    assert!(rejected["columns_version"].is_null());
    for columns in [
        json!([{"id":1,"name":"Change"},{"id":2}]),
        json!([{"id":1},{"id":2},{"id":2},{"id":3}]),
        json!([{"id":1},{"id":2},{"id":3},{"id":4}]),
        json!([{"id":1.5},{"id":2},{"id":3}]),
        json!([{"id":1},{"id":2},{"id":3},{"name":" ","category":"pending"}]),
        json!([{"id":1},{"id":2},{"id":3,"category":"unknown"}]),
        json!([{"id":1},{"id":2},{"id":3,"delete":true}]),
    ] {
        assert_eq!(configure(request(columns)).await["error"]["code"], "invalid_arguments");
    }
    assert_eq!(board(&app, &mcp).await, initial);
    app.put(format!("/spaces/{space}/columns"))
        .with_cookies_from(&owner)
        .json(json!({"seen":[1,2,3],"order":[2,1,3]}))
        .await
        .assert_no_content();
    let conflict = configure(order.clone()).await;
    assert_eq!(conflict["error"]["code"], "stale_version");
    assert_eq!(conflict["error"]["by"]["kind"], "person");
    assert_eq!(board(&app, &mcp).await["columns"][0]["id"], 2);
    db::table("space_members")
        .filter(col("member_id").eq(person.member_id))
        .delete()
        .await?;
    assert_eq!(configure(order).await["error"]["code"], "read_only");
    Ok(())
}
