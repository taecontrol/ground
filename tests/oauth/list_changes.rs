use super::*;
use laravel::str::Uuid;

fn start() -> Value {
    json!({"since":"2020-01-01T00:00:00Z"})
}

async fn changes(app: &Application, token: &str, args: Value) -> Value {
    invoke(app, token, "list_changes", args).await
}

async fn create(app: &Application, owner: &TestResponse, space: &str) -> i64 {
    let result = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(owner)
        .json(
            json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Terms","body":"Private terms","tags":[]}),
        )
        .await;
    result.assert_ok();
    result.json()["number"].as_i64().unwrap()
}

#[laravel::test]
async fn one_creation_survives_retries_and_both_connections_can_resume(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let credentials = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = credentials["access_token"].as_str().unwrap();
    let billing = space(&app, &owner, "members_only").await;
    app.put(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .json(json!({"access":"write"}))
        .await
        .assert_no_content();
    let empty = changes(&app, &mcp, start()).await;
    assert_eq!(empty["changes"], json!([]));
    assert_eq!(empty["caught_up"], true);
    assert_eq!(empty["spaces"][0]["id"], billing);
    let input = json!({"space":billing,"title":"Terms","body":"Confidential","retry_key":Uuid::new_v4()});
    let first = invoke(&app, &mcp, "create_note", input.clone()).await;
    app.post("/api/create_note").token(api).json(input).await.assert_ok();
    let result = app
        .post("/api/list_changes")
        .token(api)
        .json(json!({"cursor":empty["next_cursor"]}))
        .await;
    result.assert_ok();
    let page = result.json();
    assert_eq!(page["changes"], changes(&app, &mcp, start()).await["changes"]);
    assert_eq!(page["changes"].as_array().unwrap().len(), 1);
    let line = &page["changes"][0];
    assert_eq!(line["number"], first["note"]["number"]);
    assert_eq!(line["kind"], "created");
    assert_eq!(line["by"]["client"], "Atlas");
    let note = invoke(&app, &mcp, "read_note", json!({"number":line["number"]})).await;
    assert_eq!(line["at"], note["note"]["created_at"]);
    assert!(!page.to_string().contains("Confidential"));
    let future = changes(&app, &mcp, json!({"since":"9999-12-31T23:59:59Z"})).await;
    assert_eq!(future["error"], Value::Null);
    assert_eq!(future["changes"], json!([]));
    assert_eq!(future["caught_up"], true);
    let other = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &client, other).await;
    let invalid = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    assert_eq!(invalid["error"]["code"], "stale_cursor");
    assert_eq!(invalid, changes(&app, &mcp, json!({"cursor":"broken"})).await);
    for bad in [
        json!({}),
        json!({"since":"2026-12-01"}),
        json!({"since":"2026-12-19T12:34Z"}),
        json!({"since":"2026-12-19X12:34:00Z"}),
        json!({"cursor":"abc","since":"2020-01-01T00:00:00Z"}),
    ] {
        assert_eq!(changes(&app, &mcp, bad).await["error"]["code"], "invalid_arguments");
    }
    Ok(())
}

#[laravel::test]
async fn trash_hides_changes_and_purge_removes_even_the_old_pages(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let trash = format!("/spaces/{billing}/trash/{number}");
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let page = changes(&app, &token, start()).await;
    assert_eq!(page["changes"].as_array().unwrap().len(), 1);
    assert_eq!(page["changes"][0]["kind"], "note_trashed");
    app.put(&trash).with_cookies_from(&owner).await.assert_no_content();
    let restored = changes(&app, &token, start()).await;
    assert_eq!(restored["changes"][0]["kind"], "created");
    assert_eq!(restored["changes"][2]["kind"], "note_restored");
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(&trash).with_cookies_from(&owner).await.assert_no_content();
    let page = changes(&app, &token, start()).await;
    let line = &page["changes"][0];
    assert_eq!(
        page["changes"],
        json!([{"kind":"note_purged","space":billing,"number":number,"by":{"name":"Ana Morales","kind":"person"},"at":line["at"]}])
    );
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let hidden = changes(&app, &token, start()).await;
    assert_eq!(hidden["changes"], json!([]));
    assert_eq!(hidden["spaces"], json!([]));
    Ok(())
}

#[laravel::test]
async fn the_window_groups_moves_before_paging_and_excludes_later_commits(app: Application) -> laravel::Result<()> {
    app.travel_to("2026-12-19T23:59:55Z".parse::<laravel::time::Timestamp>().unwrap());
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let update = async |version: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":version,"change":change}))
            .await
            .assert_ok();
    };
    update(0, json!({"kind":"create","state":1,"assignee":agent})).await;
    update(1, json!({"kind":"state","state":2})).await;
    update(2, json!({"kind":"state","state":2})).await;
    for _ in 0..88 {
        create(&app, &owner, &billing).await;
    }
    update(2, json!({"kind":"date","due":"2027-01-20"})).await;
    update(3, json!({"kind":"state","state":3})).await;
    let first = changes(&app, &token, json!({"since":"2026-12-19T20:59:55-03:00"})).await;
    assert_eq!(first["caught_up"], false);
    assert!(
        first["changes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v["kind"] != "moved")
    );
    update(4, json!({"kind":"state","state":1})).await;
    app.travel(5.seconds());
    update(5, json!({"kind":"state","state":2})).await;
    let mut all = Vec::new();
    let mut page = first.clone();
    loop {
        assert!(page.to_string().len() <= 16384);
        all.extend_from_slice(page["changes"].as_array().unwrap());
        assert!(all.len() <= 92);
        if page["caught_up"] == true {
            break;
        }
        page = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    }
    assert_eq!(all.len(), 92);
    assert_eq!(all[90]["kind"], "due_changed");
    assert_eq!(all[91]["moves"], 2);
    assert_eq!(all[91]["from"], 1);
    assert_eq!(all[91]["to"], 3);
    let later = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    assert_eq!(later["changes"].as_array().unwrap().len(), 2);
    assert_eq!(later["changes"][0]["from"], 3);
    assert_eq!(later["changes"][1]["to"], 2);
    let midnight = changes(&app, &token, json!({"since":"2026-12-20T00:00:00Z"})).await;
    assert_eq!(midnight["changes"].as_array().unwrap().len(), 1);
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let removed = changes(&app, &token, json!({"cursor":first["next_cursor"]})).await;
    assert_eq!(removed["changes"], json!([]));
    assert_eq!(removed["spaces"], json!([]));
    assert_eq!(removed["caught_up"], true);
    Ok(())
}

#[laravel::test]
async fn saves_share_one_session_but_a_late_save_and_files_are_visible_on_resume(
    app: Application,
) -> laravel::Result<()> {
    let _disk = laravel::storage::fake("attachments")?;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "open").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let opening = Uuid::new_v4();
    let save = async |text: &str| {
        app.put(format!("/notes/{number}")).with_cookies_from(&owner)
            .json(json!({"opening":opening,"request":Uuid::new_v4(),"seen_text":1,"title":"Terms","body":text,"tags":["terms"]}))
            .await.assert_ok();
    };
    save("Draft").await;
    save("Revised").await;
    let initial = changes(&app, &token, start()).await;
    assert_eq!(initial["changes"].as_array().unwrap().len(), 2);
    assert_eq!(initial["changes"][1]["text_version"], 3);
    save("Revised").await;
    save("Final").await;
    let file = app
        .post(format!("/notes/{number}/attachments"))
        .with_cookies_from(&owner)
        .header("accept", "application/json")
        .attach(
            "file",
            laravel::http::client::Attachment::from_data(b"invoice".to_vec(), "invoice.txt"),
        )
        .await;
    file.assert_ok();
    let id = file.json()["id"].as_str().unwrap().to_owned();
    app.delete(format!("/notes/{number}/attachments/{id}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let next = changes(&app, &token, json!({"cursor":initial["next_cursor"]})).await;
    let lines = next["changes"].as_array().unwrap();
    assert_eq!(lines.len(), 3);
    assert_eq!(lines[0]["text_version"], 4);
    assert_eq!(lines[1]["kind"], "file_added");
    assert_eq!(lines[2]["kind"], "file_removed");
    assert_eq!(lines[2]["file"], id);
    Ok(())
}
