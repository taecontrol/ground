mod support;

use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

async fn space(app: &Application, session: &TestResponse, name: &str, visibility: &str) -> String {
    let response = app
        .post("/spaces")
        .with_cookies_from(session)
        .json(json!({"name":name,"visibility":visibility}))
        .await;
    response.assert_ok();
    response.json()["id"].as_str().unwrap().to_owned()
}

async fn create(app: &Application, session: &TestResponse, space: &str, title: &str, body: &str, tag: &str) -> i64 {
    let response = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(session)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":title,"body":body,"tags":[tag]}))
        .await;
    response.assert_ok();
    response.json()["number"].as_i64().unwrap()
}

async fn search(app: &Application, session: &TestResponse, query: &Value) -> Value {
    let response = app.post("/note-search").json(query).with_cookies_from(session).await;
    response.assert_ok();
    response.json()
}

fn numbers(found: &Value) -> Vec<i64> {
    found["hits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|hit| hit["number"].as_i64().unwrap())
        .collect()
}

#[laravel::test]
async fn a_reader_searches_open_spaces_but_a_hidden_space_changes_neither_results_nor_choices(
    app: Application,
) -> laravel::Result<()> {
    let ana = support::community().await?;
    let leo = support::person("Leo Ruiz", "leo@acme.example", true).await?;
    let author = support::sign_in(&app, &ana).await;
    let reader = support::sign_in(&app, &leo).await;
    let open = space(&app, &author, "Finance", "open").await;
    let public = create(
        &app,
        &author,
        &open,
        "Facturación",
        "Al final del **mes**. En**ví**os.",
        "cobros",
    )
    .await;
    let query = &json!({"q":"MES facturacion cob"});
    let before = search(&app, &reader, query).await;
    assert_eq!(numbers(&before), [public]);
    assert_eq!(before["hits"][0]["tags"], json!(["cobros"]));
    assert_eq!(
        numbers(&search(&app, &reader, &json!({"q":format!("#{public}")})).await),
        [public]
    );
    assert!(numbers(&search(&app, &reader, &json!({"q":"fact year"})).await).is_empty());
    for phrase in [format!("#{public} envios"), "fact mes".into(), "cobros".into()] {
        assert_eq!(numbers(&search(&app, &reader, &json!({"q":phrase})).await), [public]);
    }
    for phrase in [
        format!("#{public} #{}", public + 1),
        "#999999999999999999999999".into(),
        "mes año".into(),
    ] {
        assert!(numbers(&search(&app, &reader, &json!({"q":phrase})).await).is_empty());
    }
    let private = space(&app, &author, "Partners", "members_only").await;
    let hidden = create(
        &app,
        &author,
        &private,
        "Facturación especial",
        "Este mes",
        "cobros-privados",
    )
    .await;
    assert_eq!(search(&app, &reader, query).await, before);
    let by_number = json!({"q":hidden.to_string()});
    let unavailable = search(&app, &reader, &by_number).await;
    assert!(numbers(&unavailable).is_empty());
    app.post(format!("/spaces/{private}/people"))
        .with_cookies_from(&author)
        .json(json!({"person":leo.member_id}))
        .await
        .assert_successful();
    let preview = format!("/note-search/{hidden}");
    let both = search(&app, &reader, query).await;
    assert_eq!(numbers(&search(&app, &reader, &by_number).await), [hidden]);
    assert_eq!(numbers(&both), [hidden, public]);
    assert_eq!(both["spaces"][&private]["name"], "Partners");
    assert_eq!(both["tags"], json!(["cobros", "cobros-privados"]));
    for filter in [json!({"space":open}), json!({"q":format!("#{public}")})] {
        assert_eq!(numbers(&search(&app, &reader, &filter).await), [public]);
    }
    app.get(&preview)
        .with_cookies_from(&reader)
        .await
        .assert_ok()
        .assert_json_path("number", hidden);
    app.delete(format!("/spaces/{private}/people/{}", leo.member_id))
        .with_cookies_from(&author)
        .await
        .assert_successful();
    assert_eq!(search(&app, &reader, query).await, before);
    assert_eq!(search(&app, &reader, &by_number).await, unavailable);
    assert_eq!(
        search(&app, &reader, &json!({"space":private})).await,
        search(&app, &reader, &json!({"space":Uuid::new_v4()})).await
    );
    app.get(&preview).with_cookies_from(&reader).await.assert_not_found();
    app.post("/note-search")
        .json(json!({"q":"mes"}))
        .await
        .assert_unauthorized();
    Ok(())
}

#[laravel::test]
async fn a_bare_number_puts_the_note_first_and_keeps_text_matches(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let author = support::sign_in(&app, &ana).await;
    let ops = space(&app, &author, "Operations", "open").await;
    let original = create(&app, &author, &ops, "Inventory", "", "stock").await;
    let mention = create(&app, &author, &ops, &format!("Check {original} orders"), "", "orders").await;
    let query = json!({"q":format!(" {original} ")});
    assert_eq!(numbers(&search(&app, &author, &query).await), [original, mention]);
    for (query, expected) in [
        (json!({"q":format!("#{original}")}), original),
        (json!({"q":format!("check {original}")}), mention),
        (json!({"q":original.to_string(),"tag":"orders"}), mention),
    ] {
        assert_eq!(numbers(&search(&app, &author, &query).await), [expected]);
    }
    app.delete(format!("/notes/{original}"))
        .with_cookies_from(&author)
        .await
        .assert_successful();
    assert_eq!(numbers(&search(&app, &author, &query).await), [mention]);
    Ok(())
}

#[laravel::test]
async fn filters_intersect_and_only_current_untrashed_notes_contribute(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let author = support::sign_in(&app, &ana).await;
    let ops = space(&app, &author, "Operations", "open").await;
    let card = create(&app, &author, &ops, "Invoices", "Send by email", "mail").await;
    create(&app, &author, &ops, "Invoices", "Plain note", "paper").await;
    app.put(format!("/notes/{card}/card")).with_cookies_from(&author)
        .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":3,"assignee":ana.member_id,"due":"2026-12-14","external_reference":"OPS-87"}})).await.assert_ok();
    let filters = json!({"space":ops,"tag":"mail","state":"3","assignee":ana.member_id,"from":"2026-12-14","to":"2026-12-14","reference":"OPS-87"});
    let matched = search(&app, &author, &filters).await;
    assert_eq!(numbers(&matched), [card]);
    assert_eq!(matched["assignees"][ana.member_id.to_string()]["name"], "Ana Morales");
    for (key, value) in [("state", "1"), ("tag", "paper")] {
        let mut mixed = filters.clone();
        mixed[key] = json!(value);
        assert!(numbers(&search(&app, &author, &mixed).await).is_empty(), "{mixed}");
    }
    let found = search(&app, &author, &json!({"q":"inv","state":"finished"})).await;
    assert_eq!(numbers(&found), [card]);
    assert_eq!(found["hits"][0]["finished"], true);
    for filter in [
        json!({"state":"pending"}),
        json!({"tag":"mai"}),
        json!({"assignee":999999}),
        json!({"from":"2026-12-15"}),
        json!({"to":"2026-12-13"}),
        json!({"reference":"OPS-8"}),
    ] {
        assert!(numbers(&search(&app, &author, &filter).await).is_empty(), "{filter}");
    }
    app.put(format!("/notes/{card}")).with_cookies_from(&author)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"seen_text":1,"title":"New","body":"Updated","tags":["paid"]})).await.assert_ok();
    assert!(numbers(&search(&app, &author, &json!({"q":"email"})).await).is_empty());
    let query = &json!({"q":"updated"});
    let updated = search(&app, &author, query).await;
    assert_eq!(numbers(&updated), [card]);
    assert_eq!(updated["tags"], json!(["paid", "paper"]));
    app.delete(format!("/notes/{card}"))
        .with_cookies_from(&author)
        .await
        .assert_successful();
    let trashed = search(&app, &author, query).await;
    assert!(numbers(&trashed).is_empty());
    assert_eq!(trashed["tags"], json!(["paper"]));
    assert_eq!(trashed["assignees"], json!({}));
    app.get(format!("/note-search/{card}"))
        .with_cookies_from(&author)
        .await
        .assert_not_found();
    let trash = format!("/spaces/{ops}/trash/{card}");
    app.put(&trash).with_cookies_from(&author).await.assert_successful();
    assert_eq!(numbers(&search(&app, &author, query).await), [card]);
    app.delete(format!("/notes/{card}"))
        .with_cookies_from(&author)
        .await
        .assert_successful();
    app.delete(&trash).with_cookies_from(&author).await.assert_successful();
    assert_eq!(search(&app, &author, query).await, trashed);
    app.post("/note-search")
        .json(json!({"q":"inv","space":"broken"}))
        .with_cookies_from(&author)
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn search_and_citations_handle_stale_vectors_long_tokens_and_tsvector_overflow(
    app: Application,
) -> laravel::Result<()> {
    let ana = support::community().await?;
    let author = support::sign_in(&app, &ana).await;
    let ops = space(&app, &author, "Operations", "open").await;

    let long_word = format!("prefix{}", "a".repeat(2500));
    let long_note = create(&app, &author, &ops, "Long token", &long_word, "long").await;
    let indexed: Option<bool> = laravel::db::query!(
        "SELECT search_vector IS NOT NULL AND search_vector_version = text_version FROM notes WHERE number = {long_note}"
    )
    .scalar()
    .await?;
    assert_eq!(indexed, Some(true));
    assert_eq!(
        numbers(&search(&app, &author, &json!({"q":"prefixaaa"})).await),
        [long_note]
    );
    assert_eq!(
        numbers(&search(&app, &author, &json!({"q":&long_word[..200]})).await),
        [long_note]
    );

    let mut huge = String::with_capacity(190_000);
    for i in 0..12_000 {
        huge.push_str("각각각각각각각각각각");
        huge.push_str(&i.to_string());
        huge.push(' ');
    }
    huge.push_str("needleword");
    let overflow = create(&app, &author, &ops, "Overflow note", &huge, "big").await;
    let is_null: Option<bool> =
        laravel::db::query!("SELECT search_vector IS NULL FROM notes WHERE number = {overflow}")
            .scalar()
            .await?;
    assert_eq!(is_null, Some(true));
    assert_eq!(
        numbers(&search(&app, &author, &json!({"q":"needleword"})).await),
        [overflow]
    );

    let stale = create(&app, &author, &ops, "Rolling deploy", "Old text", "deploy").await;
    laravel::db::query!(
        "UPDATE notes SET title = 'Rolling updated', body = 'Fresh text', text_version = text_version + 1 WHERE number = {stale}"
    )
    .update()
    .await?;
    let cleared: Option<bool> = laravel::db::query!("SELECT search_vector IS NULL FROM notes WHERE number = {stale}")
        .scalar()
        .await?;
    assert_eq!(cleared, Some(true));
    assert_eq!(numbers(&search(&app, &author, &json!({"q":"fresh"})).await), [stale]);
    let citable = app.get("/citable-notes?q=Rolling").with_cookies_from(&author).await;
    citable.assert_ok();
    assert!(
        citable
            .json()
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["number"] == stale)
    );

    Ok(())
}

fn semantic() -> Application {
    app::testing::configure()
        .with_envs([
            ("SEMANTIC_SEARCH_ENABLED", "true"),
            ("AI_EMBEDDINGS_PROVIDER", "local"),
            ("LOCAL_EMBEDDINGS_URL", "http://127.0.0.1:11434/v1/embeddings"),
            ("LOCAL_EMBEDDINGS_MODEL", "multilingual"),
            ("LOCAL_EMBEDDINGS_MIN_SIMILARITY", "0.8"),
        ])
        .create()
}

#[laravel::test(app = semantic)]
async fn meaning_respects_visibility_filters_and_the_current_text(app: Application) -> laravel::Result<()> {
    use laravel::http::client;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let reader = support::sign_in(&app, &support::person("Leo Ruiz", "leo@acme.example", false).await?).await;
    let open = space(&app, &owner, "Billing", "open").await;
    let hidden = space(&app, &owner, "Partners", "members_only").await;
    let first = create(
        &app,
        &owner,
        &open,
        "Billing",
        "We [bill](https://example.org/hidden) monthly.",
        "policy",
    )
    .await;
    let both = create(&app, &owner, &open, "Cómo cobramos", "Mensualmente.", "payments").await;
    let private = create(&app, &owner, &hidden, "Pricing", "Monthly fees.", "private").await;
    let vector = json!({"data":[{"index":0,"embedding":[1.0,0.0]}]});
    let http = client::fake().with(
        "*",
        client::sequence()
            .push(vector.clone())
            .push(vector.clone())
            .push(vector.clone())
            .push(vector)
            .push(json!({"data":[{"index":0,"embedding":[0.75,0.6614]}]}))
            .push(client::failed_connection()),
    );
    app::actions::search::semantic::index_pending().await?;
    let indexed: Option<i64> = laravel::db::query!(
        "SELECT count(*) FROM notes WHERE embedding_vectors IS NOT NULL AND embedding_attempt IS NULL"
    )
    .scalar()
    .await?;
    assert_eq!(indexed, Some(3));
    let query = json!({"q":"¿Cómo cobramos?"});
    assert_eq!(numbers(&search(&app, &reader, &query).await), [both, first]);
    assert_eq!(numbers(&search(&app, &owner, &query).await), [private, both, first]);
    assert_eq!(
        numbers(&search(&app, &reader, &json!({"q":"¿Cómo cobramos?","tag":"policy"})).await),
        [first]
    );
    assert!(numbers(&search(&app, &reader, &json!({"q":"prices","space":hidden})).await).is_empty());
    assert_eq!(
        numbers(&search(&app, &reader, &json!({"q":format!("#{first}")})).await),
        [first]
    );
    assert!(numbers(&search(&app, &reader, &json!({"q":"gardening"})).await).is_empty());
    assert_eq!(numbers(&search(&app, &reader, &json!({"q":"bill"})).await), [first]);
    http.assert_sent_count(6);
    http.assert_sent(|request| request.data()["input"] == json!(["Billing\nWe bill monthly."]));
    app.put(format!("/notes/{first}")).with_cookies_from(&owner)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"seen_text":1,"title":"Gardening","body":"Plants","tags":[]})).await.assert_ok();
    assert_eq!(numbers(&search(&app, &reader, &query).await), [both]);
    Ok(())
}

#[laravel::test(app = semantic)]
async fn a_failed_note_does_not_block_other_notes_or_revive_a_trashed_index(app: Application) -> laravel::Result<()> {
    use app::actions::search::semantic::index_pending;
    use laravel::http::client;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let open = space(&app, &owner, "Billing", "open").await;
    let retry = create(&app, &owner, &open, "Terms", "Monthly", "policy").await;
    let long = create(
        &app,
        &owner,
        &open,
        "Policy",
        &format!("{} Billing schedule", "物".repeat(682)),
        "payments",
    )
    .await;
    let vector = json!({"data":[{"index":0,"embedding":[1.0,0.0]}]});
    let http = client::fake().with(
        "*",
        client::sequence()
            .push(client::failed_connection())
            .push(json!({"data":[{"index":0,"embedding":[0.0,1.0]},{"index":1,"embedding":[1.0,0.0]}]}))
            .push(vector.clone())
            .push(vector),
    );
    index_pending().await?;
    index_pending().await?;
    let query = json!({"q":"facturación"});
    let found = search(&app, &owner, &query).await;
    assert_eq!(numbers(&found), [long]);
    assert!(
        found["hits"][0]["excerpt"]
            .as_str()
            .unwrap()
            .contains("Billing schedule")
    );
    app.delete(format!("/notes/{long}"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    app.travel(6.minutes());
    index_pending().await?;
    app.put(format!("/spaces/{open}/trash/{long}"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    assert_eq!(numbers(&search(&app, &owner, &query).await), [retry]);
    http.assert_sent_count(4);
    Ok(())
}

fn openrouter() -> Application {
    app::testing::configure()
        .with_envs([
            ("SEMANTIC_SEARCH_ENABLED", "true"),
            ("AI_EMBEDDINGS_PROVIDER", "openrouter"),
            ("OPENROUTER_API_KEY", "test-key"),
        ])
        .create()
}

#[laravel::test(app = openrouter)]
async fn cloud_search_keeps_keywords_and_close_matches_relative_to_the_filtered_notes(
    app: Application,
) -> laravel::Result<()> {
    use laravel::http::client;
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let reader = support::sign_in(&app, &support::person("Leo Ruiz", "leo@acme.example", false).await?).await;
    let open = space(&app, &owner, "Billing", "open").await;
    let private = space(&app, &owner, "Partners", "members_only").await;
    let best = create(&app, &owner, &open, "Payment terms", "Monthly", "policy").await;
    let close = create(&app, &owner, &open, "Invoices", "Pay by card", "policy").await;
    let weak = create(&app, &owner, &open, "Expenses", "Quarterly", "budget").await;
    create(&app, &owner, &open, "Inventory", "Weekly", "stock").await;
    let literal = create(&app, &owner, &open, "Cobros", "Archive", "records").await;
    let hidden = create(&app, &owner, &private, "Rates", "By customer", "policy").await;
    for (number, state) in [(weak, 1), (hidden, 3)] {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":state,"assignee":ana.member_id}}))
            .await
            .assert_ok();
    }

    let vector = |score: f64| {
        let mut embedding = vec![0.0; 1536];
        embedding[0] = score;
        embedding[1] = (1.0 - score * score).sqrt();
        json!({"data":[{"index":0,"embedding":embedding}]})
    };
    let http = client::fake().with(
        "*",
        client::sequence()
            .push(vector(0.50))
            .push(vector(0.46))
            .push(vector(0.44))
            .push(vector(0.34))
            .push(vector(0.20))
            .push(vector(0.95))
            .push(vector(1.0)),
    );
    app::actions::search::semantic::index_pending().await?;
    let query = json!({"q":"cobros"});
    assert_eq!(numbers(&search(&app, &reader, &query).await), [literal, close, best]);
    assert_eq!(numbers(&search(&app, &owner, &query).await), [hidden, literal, best]);
    assert_eq!(
        numbers(&search(&app, &owner, &json!({"q":"cobros","state":"pending"})).await),
        [weak]
    );
    assert_eq!(
        numbers(&search(&app, &owner, &json!({"q":"cobros","tag":"budget"})).await),
        [weak]
    );
    assert!(numbers(&search(&app, &owner, &json!({"q":"cobros","tag":"stock"})).await).is_empty());
    http.assert_sent_count(7);
    Ok(())
}
