use super::*;
use laravel::db::{self, col};
use laravel::str::Uuid;

const PATH: &str = "/api/search_notes";

async fn search(app: &Application, token: &str, args: Value) -> Value {
    invoke(app, token, "search_notes", args).await
}

#[laravel::test]
async fn both_transports_intersect_keywords_and_filters_without_returning_web_choices(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let api = exchange(&app, &client, &code, "api", VERIFIER).await.json()["access_token"]
        .as_str()
        .unwrap()
        .to_owned();
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing, "Facturación", "Tarifas para **envíos**.").await;
    create(&app, &owner, &billing, "Facturación", "Otra nota").await;
    app.put(format!("/notes/{number}/card")).with_cookies_from(&owner)
        .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":2,"assignee":agent,"due":"2027-01-31","external_reference":"ACME-7"}})).await.assert_ok();
    let args = json!({"query":"FACTURACION env rat","space":billing,"tag":"rates","state":2,"category":"in_progress","assignee":agent,"due_from":"2027-01-31","due_to":"2027-01-31","external_reference":"ACME-7"});
    app.post(PATH).json(&args).await.assert_status(401);
    let http = app.post(PATH).token(&api).json(&args).await;
    http.assert_ok();
    let found = search(&app, &mcp, args.clone()).await;
    assert_eq!(http.json(), found);
    assert_eq!(found["total"], 1);
    assert_eq!(
        found["hits"],
        json!([{"number":number,"space":billing,"title":"Facturación","excerpt":"Tarifas para envíos.","finished":false}])
    );
    assert_eq!(found["spaces"], json!([{"id":billing,"name":"Billing"}]));
    assert!(found.get("assignees").is_none() && found.get("tags").is_none());
    assert_eq!(search(&app, &mcp, json!({"external_reference":"ACME-7"})).await, found);
    assert_eq!(search(&app, &mcp, json!({"query":"fact env rat"})).await, found);
    for (field, value) in [
        ("query", json!("missing")),
        ("tag", json!("rat")),
        ("state", json!(1)),
        ("category", json!("pending")),
        ("assignee", json!(agent + 1)),
        ("external_reference", json!("ACME")),
    ] {
        let mut other = args.clone();
        other[field] = value;
        assert_eq!(search(&app, &mcp, other).await["total"], 0, "{field}");
    }
    for args in [json!({"due_from":"2027-02-01"}), json!({"due_to":"2027-01-30"})] {
        assert_eq!(search(&app, &mcp, args).await["total"], 0);
    }
    for (args, field) in [
        (json!({}), "query"),
        (json!({"query":" !!! "}), "query"),
        (json!({"state":2}), "state"),
        (json!({"category":"open"}), "category"),
        (json!({"space":"bad"}), "space"),
        (json!({"tag":null}), "tag"),
        (json!({"due_from":"2027-02-29"}), "due_from"),
        (json!({"due_from":"2027-02-01","due_to":"2027-01-31"}), "due_to"),
        (json!({"assignee":1.5}), "assignee"),
        (json!({"external_reference":"x\u{0}"}), "external_reference"),
        (json!({"query":"rates","cursor":false}), "cursor"),
        (json!({"community":"other"}), "community"),
    ] {
        let http = app.post(PATH).token(&api).json(&args).await;
        http.assert_unprocessable();
        let error = search(&app, &mcp, args).await;
        assert_eq!(http.json(), error);
        assert_eq!(
            error["error"],
            json!({"code":"invalid_arguments","field":field,"retryable":false})
        );
    }
    Ok(())
}

#[laravel::test]
async fn pages_and_counts_depend_only_on_the_agents_current_readable_matches(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let second = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let token = connect(&app, &owner, &client, agent).await;
    let other = connect(&app, &owner, &client, second).await;
    let billing = space(&app, &owner, "members_only").await;
    let hidden = space(&app, &owner, "open").await;
    for id in [agent, second] {
        grant(&app, &owner, &billing, id).await;
    }
    let args = json!({"query":"invoice"});
    let mut expected = vec![];
    for _ in 0..18 {
        expected.push(
            create(
                &app,
                &owner,
                &billing,
                &"📦".repeat(200),
                &("Invoice ".to_owned() + &"📚".repeat(160)),
            )
            .await,
        );
    }
    expected.reverse();
    let first = search(&app, &token, args.clone()).await;
    assert!(first["next_cursor"].is_string());
    let next = json!({"query":"invoice","cursor":first["next_cursor"]});
    create(&app, &owner, &hidden, "Invoice", "Hidden").await;
    let trash = create(&app, &owner, &billing, "Invoice", "Discard").await;
    app.delete(format!("/notes/{trash}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert_eq!(search(&app, &token, args.clone()).await, first);
    assert_eq!(
        search(&app, &token, json!({"space":hidden})).await,
        search(&app, &token, json!({"space":Uuid::new_v4()})).await
    );
    let mut page = first;
    let mut seen = vec![];
    for _ in 0..18 {
        assert!(page.to_string().len() <= 16 * 1024);
        assert_eq!(page["spaces"], json!([{"id":billing,"name":"Billing"}]));
        assert_eq!(page["total"], expected.len());
        seen.extend(
            page["hits"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v["number"].as_i64().unwrap()),
        );
        if page["next_cursor"].is_null() {
            break;
        }
        page = search(&app, &token, json!({"query":"invoice","cursor":page["next_cursor"]})).await;
    }
    assert_eq!(seen, expected);
    assert_eq!(
        search(&app, &other, next.clone()).await["error"]["code"],
        "stale_cursor"
    );
    assert_eq!(
        search(&app, &token, json!({"query":"inv","cursor":next["cursor"]})).await["error"]["code"],
        "stale_cursor"
    );
    grant(&app, &owner, &hidden, agent).await;
    assert_eq!(
        search(&app, &token, next.clone()).await["error"]["code"],
        "stale_cursor"
    );
    assert_eq!(search(&app, &token, args.clone()).await["total"], 19);
    app.delete(format!("/spaces/{hidden}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    db::table("space_members")
        .filter(col("member_id").eq(person.member_id))
        .delete()
        .await?;
    let stale = search(&app, &token, next).await;
    assert_eq!(stale["error"]["code"], "stale_cursor");
    assert_eq!(stale["hits"], json!([]));
    let empty = search(&app, &token, args).await;
    assert_eq!(empty["spaces"], json!([]));
    assert_eq!(empty["total"], 0);
    Ok(())
}

#[laravel::test]
async fn category_search_follows_each_spaces_columns_even_when_ids_and_names_match(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let ongoing = space(&app, &owner, "members_only").await;
    let pending = space(&app, &owner, "members_only").await;
    for (space, category) in [(&ongoing, "in_progress"), (&pending, "pending")] {
        grant(&app, &owner, space, agent).await;
        let review = app
            .put(format!("/spaces/{space}/states"))
            .with_cookies_from(&owner)
            .json(json!({"change":{"kind":"add","request":Uuid::new_v4(),"name":"Review","category":category}}))
            .await;
        review.assert_ok();
        for state in [2, 4] {
            let number = create(&app, &owner, space, "Invoice", "Check the total.").await;
            app.put(format!("/notes/{number}/card")).with_cookies_from(&owner)
                .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":state,"assignee":agent}})).await.assert_ok();
        }
    }
    let results = search(&app, &token, json!({"category":"in_progress"})).await;
    assert_eq!(results["total"], 3);
    let waiting = search(&app, &token, json!({"category":"pending"})).await;
    assert_eq!(waiting["total"], 1);
    assert_eq!(waiting["hits"][0]["space"], pending);
    let states = invoke(&app, &token, "list_spaces", json!({})).await;
    let review = &states["spaces"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == ongoing)
        .unwrap()["columns"][3];
    assert_eq!(review["category"], "in_progress");
    Ok(())
}

fn with_embeddings() -> Application {
    app::testing::configure()
        .with_envs([
            ("SEMANTIC_SEARCH_ENABLED", "true"),
            ("OPENROUTER_API_KEY", "test-key"),
            ("AI_EMBEDDINGS_PROVIDER", "openrouter"),
        ])
        .create()
}

#[laravel::test(app = with_embeddings)]
async fn semantic_hits_are_filtered_before_paging_on_both_transports(app: Application) -> laravel::Result<()> {
    use laravel::http::client;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let api = exchange(&app, &client, &code, "api", VERIFIER).await.json()["access_token"]
        .as_str()
        .unwrap()
        .to_owned();
    let billing = space(&app, &owner, "members_only").await;
    let other = space(&app, &owner, "open").await;
    grant(&app, &owner, &billing, agent).await;
    let http = client::fake().with("*", json!({"data":[{"index":0,"embedding":vec![0.4;1536]}]}));
    let mut expected = vec![];
    for _ in 0..18 {
        expected.push(create(&app, &owner, &billing, &"🧾".repeat(200), &"📚".repeat(160)).await);
    }
    create(&app, &owner, &other, "Unlisted", "Prices").await;
    app::actions::search::semantic::index_pending().await?;
    let args = json!({"query":"facturación"});
    let first = search(&app, &mcp, args.clone()).await;
    assert_eq!(first["total"], 18);
    assert!(first["next_cursor"].is_string());
    assert_eq!(app.post(PATH).token(&api).json(args).await.json(), first);
    let next = search(&app, &mcp, json!({"query":"facturación","cursor":first["next_cursor"]})).await;
    let numbers = [&first, &next]
        .into_iter()
        .flat_map(|page| page["hits"].as_array().unwrap())
        .map(|h| h["number"].as_i64().unwrap())
        .collect::<Vec<_>>();
    expected.reverse();
    assert_eq!(numbers, expected);
    assert_eq!(
        search(&app, &mcp, json!({"query":"facturación","category":"finished"})).await["total"],
        0
    );
    assert_eq!(
        search(&app, &mcp, json!({"query":"costs","space":other})).await["total"],
        0
    );
    http.assert_sent_count(20);
    Ok(())
}
