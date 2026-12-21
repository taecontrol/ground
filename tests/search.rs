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
    app.post(format!("/spaces/{private}/people"))
        .with_cookies_from(&author)
        .json(json!({"person":leo.member_id}))
        .await
        .assert_successful();
    let preview = format!("/note-search/{hidden}");
    let both = search(&app, &reader, query).await;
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
