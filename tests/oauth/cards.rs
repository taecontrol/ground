use super::*;
use laravel::db::{self, col};
use laravel::str::Uuid;

#[laravel::test]
async fn only_writers_can_discover_and_assign_current_readers(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let other = create_agent(&app, &owner).await;
    let mcp = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    let list = async || invoke(&app, &mcp, "list_assignees", json!({"space":billing})).await;
    let hidden = list().await;
    assert_eq!(
        hidden,
        invoke(&app, &mcp, "list_assignees", json!({"space":Uuid::new_v4()})).await
    );
    grant(&app, &owner, &billing, agent).await;
    let denied = list().await;
    assert_eq!(denied["error"]["code"], "read_only");
    assert_eq!(denied["assignees"], json!([]));
    create_note::allow(&app, &owner, &billing, agent).await;
    grant(&app, &owner, &billing, other).await;
    let eligible = list().await;
    let members = eligible["assignees"].as_array().unwrap();
    assert_eq!(members.len(), 3);
    assert!(members.iter().any(|m| m["id"] == other && m["kind"] == "agent"));
    let n = create(&app, &owner, &billing, "Terms", "Monthly.").await;
    let assign = async |id: i64| {
        invoke(
            &app,
            &mcp,
            "update_card",
            json!({"number":n,"card_version":0,"change":{"kind":"create","state":1,"assignee":id}}),
        )
        .await
    };
    app.put(format!("/agents/{other}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    assert_eq!(list().await["assignees"].as_array().unwrap().len(), 2);
    assert_eq!(assign(other).await, assign(99999999).await);
    assert_eq!(assign(other).await["error"]["field"], "assignee");
    assert_eq!(assign(agent).await["note"]["card_version"], 1);
    grant(&app, &owner, &billing, agent).await;
    assert_eq!(assign(agent).await["error"]["code"], "read_only");
    Ok(())
}

#[laravel::test]
async fn card_creation_and_updates_keep_their_own_history_and_reject_stale_moves(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let api = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let token = api["access_token"].as_str().unwrap();
    let space = space(&app, &owner, "open").await;
    create_note::allow(&app, &owner, &space, agent).await;
    let mut input = json!({"space":space,"retry_key":Uuid::new_v4(),"title":"Quote","body":"Terms","card":{"state":1,"assignee":agent,"due":"2028-02-29","external_reference":"Q-12"}});
    let first = invoke(&app, &mcp, "create_note", input.clone()).await;
    let number = first["note"]["number"].as_i64().unwrap();
    let read = async || invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    assert_eq!(read().await["note"]["card"]["external_reference"], "Q-12");
    for (change, field) in [
        (json!({"kind":"date","due":null}), "due"),
        (
            json!({"kind":"reference","external_reference":123}),
            "external_reference",
        ),
    ] {
        let invalid = invoke(
            &app,
            &mcp,
            "update_card",
            json!({"number":number,"card_version":1,"change":change}),
        )
        .await;
        assert_eq!(invalid["error"]["field"], field);
    }
    let edit = invoke(
        &app,
        &mcp,
        "edit_note",
        json!({"number":number,"text_version":1,"body":"New terms"}),
    )
    .await;
    assert_eq!(edit["note"]["text_version"], 2);
    let movement = json!({"number":number,"card_version":1,"change":{"kind":"state","state":2}});
    let moved = app.post("/api/update_card").token(token).json(movement.clone()).await;
    moved.assert_ok();
    assert_eq!(moved.json()["note"], json!({"number":number,"card_version":2}));
    let credential = async |destination: &str| {
        db::table("credentials")
            .filter(col("resource").eq(resource(destination)))
            .value::<i64>("id")
            .await
            .unwrap()
            .unwrap()
    };
    app.assert_database_has(
        "note_versions",
        json!({"card_version":1,"card_by":agent,"card_credential":credential("mcp").await}),
    )
    .await;
    app.assert_database_has(
        "notes",
        json!({"number":number,"card_by":agent,"card_credential":credential("api").await}),
    )
    .await;
    let stale = invoke(&app, &mcp, "update_card", movement.clone()).await;
    assert_eq!(stale["error"]["code"], "stale_version");
    assert_eq!(stale["error"]["by"]["name"], "Faro");
    assert!(stale["error"]["at"].is_string());
    assert!(stale["note"].is_null());
    let conflict = app.post("/api/update_card").token(token).json(movement).await;
    conflict.assert_status(409);
    assert_eq!(conflict.json(), stale);
    assert_eq!(
        app.post("/api/create_note")
            .token(token)
            .json(input.clone())
            .await
            .json(),
        first
    );
    input["card"]["state"] = json!(2);
    assert_eq!(
        invoke(&app, &mcp, "create_note", input.clone()).await["error"]["code"],
        "retry_key_conflict"
    );
    let note = read().await;
    assert_eq!(note["note"]["body"], "New terms");
    assert_eq!(note["note"]["card"]["state"], 2);
    let history = app
        .get(format!("/notes/{number}/versions"))
        .with_cookies_from(&owner)
        .await
        .json();
    assert_eq!(history["cards"].as_array().unwrap().len(), 2);
    for card in history["cards"].as_array().unwrap() {
        assert_eq!(card["by"], json!({"kind":"agent","name":"Faro","client":"Atlas"}));
    }
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    input["retry_key"] = json!(Uuid::new_v4());
    let duplicate = app.post("/api/create_note").token(token).json(input).await;
    duplicate.assert_status(409);
    assert_eq!(duplicate.json()["error"]["code"], "reference_in_use");
    app.assert_database_count("notes", 1).await;
    Ok(())
}
