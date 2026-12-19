use super::*;
use laravel::str::Uuid;

#[laravel::test]
async fn a_card_move_preserves_a_text_edit_but_an_intervening_save_requires_a_new_read(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let token = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = token["access_token"].as_str().unwrap();
    let billing = space(&app, &owner, "members_only").await;
    create_note::allow(&app, &owner, &billing, agent).await;
    let first = invoke(
        &app,
        &mcp,
        "create_note",
        json!({"space":billing,"title":"Terms","body":"Monthly."}),
    )
    .await;
    let number = first["note"]["number"].as_i64().unwrap();
    let edit = async |args: Value| invoke(&app, &mcp, "edit_note", args).await;
    for (version, change) in [
        (0, json!({"kind":"create","state":1,"assignee":agent})),
        (1, json!({"kind":"state","state":2})),
    ] {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":version,"change":change}))
            .await
            .assert_ok();
    }
    let append = json!({"number":number,"text_version":1,"append":"  \nSee #42.","tags":["terms"]});
    assert_eq!(
        edit(append.clone()).await["note"],
        json!({"number":number,"text_version":2})
    );
    let patch =
        json!({"number":number,"text_version":2,"replace":{"find":"Monthly","with":"Quarterly"},"title":"Dates"});
    let response = app.post("/api/edit_note").token(api).json(patch).await;
    response.assert_ok();
    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let note = &read["note"];
    assert_eq!(note["body"], "Quarterly.  \nSee #42.");
    assert_eq!(note["title"], "Dates");
    assert_eq!(note["tags"], json!(["terms"]));
    assert_eq!(note["card"]["state"], 2);
    assert_eq!(note["citations"][0]["number"], 42);
    assert_eq!(note["text_version"], 3);
    let history = app
        .get(format!("/notes/{number}/versions"))
        .with_cookies_from(&owner)
        .await
        .json();
    assert_eq!(history["earlier"].as_array().unwrap().len(), 2);
    assert_eq!(history["earlier"][0]["by"], note["by"]);
    let web=app.put(format!("/notes/{number}")).with_cookies_from(&owner)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"seen_text":1,"title":"Dates","body":"Paid.","tags":[]})).await;
    web.assert_ok();
    assert_eq!(web.json()["also_changed_by"][0]["name"], "Faro");
    let saved = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let stale = app.post("/api/edit_note").token(api).json(append.clone()).await;
    stale.assert_status(409);
    assert_eq!(stale.json(), edit(append.clone()).await);
    assert_eq!(
        stale.json()["error"],
        json!({"code":"stale_version","field":"text_version","retryable":false,"by":web.json()["by"],"at":saved["note"]["at"]})
    );
    assert!(stale.json()["note"].is_null());
    grant(&app, &owner, &billing, agent).await;
    let denied = edit(append.clone()).await;
    assert_eq!(denied["error"]["code"], "read_only");
    assert_eq!(denied["spaces"], json!([{"id":billing}]));
    assert_eq!(
        denied,
        app.post("/api/edit_note").token(api).json(append.clone()).await.json()
    );
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    let hidden = edit(append).await;
    assert_eq!(hidden["error"]["code"], "not_found");
    assert_eq!(hidden["spaces"], json!([]));
    assert_eq!(hidden, edit(json!({"number":number+1})).await);
    app.assert_database_has("notes", json!({"number":number,"body":"Paid.","text_version":4}))
        .await;
    Ok(())
}

#[laravel::test]
async fn invalid_or_ambiguous_edits_leave_the_text_and_change_feed_alone(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let mcp = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "open").await;
    create_note::allow(&app, &owner, &billing, agent).await;
    let first = invoke(
        &app,
        &mcp,
        "create_note",
        json!({"space":billing,"title":"Terms","body":"ababa"}),
    )
    .await;
    let number = &first["note"]["number"];
    let edit = async |mut args: Value| {
        args["number"] = number.clone();
        invoke(&app, &mcp, "edit_note", args).await
    };
    for (args, field) in [
        (json!({"body":"new"}), "text_version"),
        (json!({"text_version":1,"body":"new","append":"extra"}), "body"),
        (json!({"text_version":1,"replace":{"find":"aba","with":"X"}}), "replace"),
        (
            json!({"text_version":1,"replace":{"find":"missing","with":"X"}}),
            "replace",
        ),
        (json!({"text_version":1,"replace":{"find":"","with":"X"}}), "replace"),
        (json!({"text_version":1,"title":null}), "title"),
        (json!({"text_version":1,"tags":["a","a"]}), "tags"),
        (json!({"text_version":1,"append":"x".repeat(200000)}), "body"),
        (json!({"text_version":1,"author":agent}), "author"),
    ] {
        let response = edit(args).await;
        assert_eq!(response["error"]["field"], field, "{response}");
    }
    app.assert_database_count("note_versions", 0).await;
    app.assert_database_count("note_changes", 1).await;
    assert_eq!(
        edit(json!({"text_version":1,"body":"Replaced."})).await["note"]["text_version"],
        2
    );
    app.assert_database_count("note_changes", 2).await;
    Ok(())
}
