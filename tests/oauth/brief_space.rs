use super::*;
use laravel::str::Uuid;

async fn brief(app: &Application, token: &str, space: &str) -> Value {
    invoke(app, token, "brief_space", json!({"space":space})).await
}

#[laravel::test]
async fn the_brief_follows_one_spaces_guide_open_cards_and_grouped_changes(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let issued = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = issued["access_token"].as_str().unwrap();
    let billing = space(&app, &owner, "members_only").await;
    let other = space(&app, &owner, "open").await;
    grant(&app, &owner, &other, agent).await;
    create(&app, &owner, &other, "Unrelated", "Another Space").await;
    let missing = brief(&app, &mcp, &Uuid::new_v4().to_string()).await;
    assert_eq!(missing["error"]["code"], "not_found");
    assert_eq!(missing["spaces"], json!([]));
    assert_eq!(brief(&app, &mcp, &billing).await, missing);
    grant(&app, &owner, &billing, agent).await;
    let empty = brief(&app, &mcp, &billing).await;
    assert_eq!(empty["spaces"], json!([{"id":billing,"name":"Billing"}]));
    assert!(empty["guide"].is_null());
    assert_eq!(empty["cards"], json!([]));
    assert_eq!(empty["changes"], json!([]));
    let guide = list_spaces::guide(&app, &owner, &billing, "Bill monthly").await;
    let terms = create(&app, &owner, &billing, "Terms", "Current rates").await;
    let done = create(&app, &owner, &billing, "Settled", "Completed").await;
    let trashed = create(&app, &owner, &billing, "Mistake", "Discard").await;
    let update = async |number: i64, version: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":version,"change":change}))
            .await
            .assert_ok();
    };
    for number in [terms, done, trashed] {
        update(
            number,
            0,
            json!({"kind":"create","state":1,"assignee":agent,"due":"2027-01-20"}),
        )
        .await;
    }
    update(done, 1, json!({"kind":"state","state":3})).await;
    update(terms, 1, json!({"kind":"state","state":2})).await;
    update(terms, 2, json!({"kind":"state","state":1})).await;
    app.delete(format!("/notes/{trashed}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let result = brief(&app, &mcp, &billing).await;
    let http = app
        .post("/api/brief_space")
        .token(api)
        .json(json!({"space":billing}))
        .await;
    http.assert_ok();
    assert_eq!(http.json(), result);
    assert_eq!(
        result["guide"],
        json!({"number":guide,"title":"Guide","body":"Bill monthly"})
    );
    assert_eq!(result["cards"].as_array().unwrap().len(), 1);
    let card = &result["cards"][0];
    assert_eq!(card["number"], terms);
    assert_eq!(card["title"], "Terms");
    assert_eq!(card["card"]["state"], 1);
    assert_eq!(card["card"]["assignee"]["id"], agent);
    assert_eq!(card["card"]["due"], "2027-01-20");
    let lines = result["changes"].as_array().unwrap();
    assert_eq!(lines[0]["kind"], "note_trashed");
    assert_eq!(lines[0]["number"], trashed);
    assert_eq!(lines[0]["space"], billing);
    assert_eq!(lines[1]["kind"], "moved");
    assert_eq!(lines[1]["moves"], 2);
    assert_eq!(lines[1]["number"], terms);
    assert!(
        lines[1..]
            .iter()
            .all(|line| line["space"] == billing && line["number"] != trashed)
    );
    assert!(result.get("assignees").is_none());
    Ok(())
}

#[laravel::test]
async fn a_brief_can_finish_after_an_unrelated_edit_but_not_after_its_card_set_or_access_changes(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let body = "Monthly 📘\n".repeat(5000);
    list_spaces::guide(&app, &owner, &billing, &body).await;
    let number = create(&app, &owner, &billing, "Next bill", "Review").await;
    let first = brief(&app, &token, &billing).await;
    let args = json!({"space":billing,"cursor":first["next_cursor"]});
    assert!(args["cursor"].is_string());
    create(&app, &owner, &billing, "New note", "News").await;
    let mut page = first;
    let mut joined = page["guide"]["body"].as_str().unwrap().to_owned();
    while !page["next_cursor"].is_null() {
        page = invoke(
            &app,
            &token,
            "brief_space",
            json!({"space":billing,"cursor":page["next_cursor"]}),
        )
        .await;
        assert!(page.to_string().len() <= 16384);
        assert_eq!(page["changes"], json!([]));
        joined.push_str(page["guide"]["body"].as_str().unwrap());
    }
    assert_eq!(joined, body);
    app.put(format!("/notes/{number}/card"))
        .with_cookies_from(&owner)
        .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":1,"assignee":agent}}))
        .await
        .assert_ok();
    assert_eq!(
        invoke(&app, &token, "brief_space", args.clone()).await["error"]["code"],
        "stale_cursor"
    );
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert_eq!(
        invoke(&app, &token, "brief_space", args).await,
        brief(&app, &token, &Uuid::new_v4().to_string()).await
    );
    Ok(())
}
