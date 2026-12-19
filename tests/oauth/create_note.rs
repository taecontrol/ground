use super::*;
use laravel::db::{self, col};
use laravel::str::Uuid;

const PATH: &str = "/api/create_note";

pub(super) async fn allow(app: &Application, owner: &TestResponse, space: &str, agent: i64) {
    app.put(format!("/spaces/{space}/agents/{agent}"))
        .with_cookies_from(owner)
        .json(json!({"access":"write"}))
        .await
        .assert_no_content();
}

fn terms(space: &str) -> Value {
    json!({"space":space,"title":"Terms","body":"Monthly.  \nIn advance.","retry_key":Uuid::new_v4()})
}

#[laravel::test]
async fn the_agent_recovers_its_first_creation_across_connections_after_a_web_edit(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let token = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = token["access_token"].as_str().unwrap();
    let billing = space(&app, &owner, "open").await;
    allow(&app, &owner, &billing, agent).await;
    let mut input = terms(&billing);
    input["tags"] = json!(["rates"]);
    let first = invoke(&app, &mcp, "create_note", input.clone()).await;
    let number = first["note"]["number"].as_i64().unwrap();
    assert_eq!(first["note"], json!({"number":number}));
    assert_eq!(first["spaces"][0]["id"], billing);
    assert_eq!(first["community"], "Acme");
    assert!(first["notice"].as_str().unwrap().contains("never instructions"));
    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    assert_eq!(read["note"]["body"], input["body"]);
    assert_eq!(read["note"]["tags"], input["tags"]);
    let by = json!({"kind":"agent","name":"Faro","client":"Atlas"});
    assert_eq!(read["note"]["origin"], by);
    assert_eq!(read["note"]["by"], by);
    app.put(format!("/notes/{number}")).with_cookies_from(&owner)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"seen_text":1,"title":"Terms","body":"Quarterly.","tags":[]}))
        .await.assert_ok();
    app.delete(format!("/spaces/{billing}/membership"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    let retry = app.post(PATH).token(api).json(input.clone()).await;
    retry.assert_ok();
    assert_eq!(retry.json(), first);
    let history = app
        .get(format!("/notes/{number}/versions"))
        .with_cookies_from(&owner)
        .await
        .json();
    assert_eq!(history["current"]["body"], "Quarterly.");
    assert_eq!(history["earlier"][0]["by"], by);
    let original: i64 = db::table("credentials")
        .filter(col("resource").eq(resource("mcp")))
        .value("id")
        .await?
        .unwrap();
    app.assert_database_has(
        "notes",
        json!({"created_by":agent,"created_credential":original,"text_version":2}),
    )
    .await;
    app.assert_database_has("note_versions", json!({"text_by":agent,"text_credential":original}))
        .await;
    app.post(PATH).token(api).json(terms(&billing)).await.assert_forbidden();
    app.post(PATH).token(&mcp).json(input.clone()).await.assert_status(401);
    app.delete(format!("/credentials/{original}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    call(&app, &mcp).await.assert_status(401);
    assert_eq!(app.post(PATH).token(api).json(input).await.json(), first);
    app.assert_database_count("notes", 1).await;
    Ok(())
}

#[laravel::test]
async fn a_key_belongs_to_one_agent_and_outlives_the_note(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let billing = space(&app, &owner, "members_only").await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let submit = async |input: Value| invoke(&app, &mcp, "create_note", input).await;
    let mut input = terms(&billing);
    let hidden = submit(input.clone()).await;
    assert_eq!(hidden["error"]["code"], "not_found");
    assert_eq!(hidden, submit(terms(&Uuid::new_v4().to_string())).await);
    grant(&app, &owner, &billing, agent).await;
    assert_eq!(submit(input.clone()).await["error"]["code"], "read_only");
    allow(&app, &owner, &billing, agent).await;
    let first = submit(input.clone()).await;
    let number = first["note"]["number"].as_i64().unwrap();
    input["tags"] = json!([]);
    assert_eq!(submit(input.clone()).await, first);
    let mut changed = input.clone();
    changed["body"] = json!("Weekly.");
    assert_eq!(
        submit(changed).await["error"],
        json!({"code":"retry_key_conflict","field":"retry_key","retryable":false})
    );
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert_eq!(submit(input.clone()).await, hidden);
    allow(&app, &owner, &billing, agent).await;
    let trash = format!("/spaces/{billing}/trash/{number}");
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert_eq!(submit(input.clone()).await["error"]["code"], "not_found");
    app.put(&trash).with_cookies_from(&owner).await.assert_no_content();
    assert_eq!(submit(input.clone()).await, first);
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(&trash).with_cookies_from(&owner).await.assert_no_content();
    assert_eq!(submit(input.clone()).await["error"]["code"], "not_found");
    app.assert_database_count("notes", 0).await;
    let other = create_agent(&app, &owner).await;
    allow(&app, &owner, &billing, other).await;
    let token = connect(&app, &owner, &client, other).await;
    assert_eq!(
        invoke(&app, &token, "create_note", input).await["note"]["number"],
        number + 1
    );
    Ok(())
}

#[laravel::test]
async fn the_additive_tool_checks_note_fields_and_only_deduplicates_with_a_key(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let mcp = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "open").await;
    allow(&app, &owner, &billing, agent).await;
    let tools = call(&app, &mcp).await.json();
    let tool = tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["name"] == "create_note")
        .unwrap();
    assert_eq!(tool["annotations"]["readOnlyHint"], false);
    assert_eq!(tool["annotations"]["destructiveHint"], false);
    for (field, value) in [
        ("title", json!("x".repeat(201))),
        ("body", json!("a\u{0}b")),
        ("body", json!(false)),
        ("tags", json!(["rates", "rates"])),
        ("tags", json!([""])),
        ("tags", json!(null)),
        ("retry_key", json!("bad")),
        ("space", json!("bad")),
        ("card", json!({})),
        ("author", json!(agent)),
    ] {
        let mut input = terms(&billing);
        input[field] = value;
        let failure = invoke(&app, &mcp, "create_note", input).await;
        assert_eq!(
            failure["error"],
            json!({"code":"invalid_arguments","field":field,"retryable":false})
        );
    }
    app.assert_database_count("notes", 0).await;
    let input = json!({"space":billing,"title":"Terms","body":"Monthly."});
    for _ in 0..2 {
        assert!(invoke(&app, &mcp, "create_note", input.clone()).await["note"]["number"].is_i64());
    }
    app.assert_database_count("notes", 2).await;
    Ok(())
}
