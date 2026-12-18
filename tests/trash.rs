mod support;

use app::models::Note;
use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

struct Acme {
    marta: TestResponse,
    li: TestResponse,
    billing: String,
}

async fn acme(app: &Application) -> laravel::Result<Acme> {
    support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let li = support::person("Li Wei", "li@acme.example", false).await?;
    let marta = support::sign_in(app, &marta).await;
    let li = support::sign_in(app, &li).await;

    let billing = space(app, &marta, "Billing", "open").await;

    Ok(Acme { marta, li, billing })
}

async fn space(app: &Application, session: &TestResponse, name: &str, visibility: &str) -> String {
    let created = app
        .post("/spaces")
        .with_cookies_from(session)
        .json(json!({ "name": name, "visibility": visibility }))
        .await;
    created.assert_ok();

    created.json()["id"].as_str().expect("the Space has an id").to_owned()
}

async fn create(app: &Application, session: &TestResponse, space: &str, title: &str, body: &str) -> (i64, Uuid) {
    let request = Uuid::new_v4();
    let created = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(session)
        .json(
            json!({ "opening": Uuid::new_v4(), "request": request, "title": title, "body": body, "tags": ["billing"] }),
        )
        .await;
    created.assert_ok();

    (
        created.json()["number"].as_i64().expect("the note has a number"),
        request,
    )
}

async fn save(app: &Application, session: &TestResponse, number: i64, seen_text: i64, body: &str) -> TestResponse {
    app.put(format!("/notes/{number}"))
        .with_cookies_from(session)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "seen_text": seen_text, "title": "Terms", "body": body, "tags": ["billing"] }))
        .await
}

async fn trash(app: &Application, session: &TestResponse, number: i64) -> TestResponse {
    app.delete(format!("/notes/{number}")).with_cookies_from(session).await
}

async fn restore(app: &Application, session: &TestResponse, space: &str, number: i64) -> TestResponse {
    app.put(format!("/spaces/{space}/trash/{number}"))
        .with_cookies_from(session)
        .await
}

async fn purge(app: &Application, session: &TestResponse, space: &str, number: i64) -> TestResponse {
    app.delete(format!("/spaces/{space}/trash/{number}"))
        .with_cookies_from(session)
        .await
}

async fn page(app: &Application, session: &TestResponse, path: &str) -> Value {
    let page = app.get(path).with_cookies_from(session).await;
    page.assert_ok();

    Value::Object(page.assert_inertia().page().props.clone())
}

fn listed(page: &Value) -> Vec<i64> {
    page["notes"]
        .as_array()
        .expect("the Space lists its notes")
        .iter()
        .map(|row| row["number"].as_i64().expect("a row has a number"))
        .collect()
}

fn trashed(page: &Value) -> Vec<i64> {
    page["space"]["trash"]
        .as_array()
        .expect("the trash panel lists the trash")
        .iter()
        .map(|row| row["number"].as_i64().expect("a trashed note has a number"))
        .collect()
}

async fn history(app: &Application, session: &TestResponse, space: &str) -> Vec<Value> {
    let page = page(app, session, &format!("/spaces/{space}/history")).await;

    page["space"]["history"]
        .as_array()
        .expect("the history panel lists the history")
        .iter()
        .filter(|line| {
            line["kind"]
                .as_str()
                .is_some_and(|kind| kind.starts_with("note_") || kind.starts_with("guide_"))
        })
        .map(|line| {
            assert!(line["at"].is_string());
            json!([line["kind"], line["actor"], line["from"], line["to"]])
        })
        .collect()
}

#[laravel::test]
async fn a_note_in_the_trash_leaves_the_space_and_a_restore_brings_it_back_whole(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (terms, _) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let (refunds, _) = create(&app, &acme.marta, &acme.billing, "Refunds", "Thirty days").await;
    save(&app, &acme.marta, terms, 1, "Monthly, in advance")
        .await
        .assert_ok();

    trash(&app, &acme.marta, terms).await.assert_no_content();
    trash(&app, &acme.marta, terms).await.assert_no_content();

    let space = page(&app, &acme.marta, &format!("/spaces/{}/trash", acme.billing)).await;
    assert_eq!(listed(&space), [refunds]);
    assert_eq!(trashed(&space), [terms]);
    assert_eq!(space["space"]["trash_count"], 1);
    assert_eq!(space["space"]["trash"][0]["title"], "Terms");
    assert_eq!(space["space"]["trash"][0]["by"]["name"], "Marta Ruiz");

    let shown = page(&app, &acme.marta, &format!("/notes/{terms}")).await;
    assert_eq!(shown["note"]["body"], "Monthly, in advance");
    assert_eq!(shown["note"]["can_write"], false);
    assert_eq!(shown["note"]["trashed"]["by"]["name"], "Marta Ruiz");
    save(&app, &acme.marta, terms, 2, "Quarterly").await.assert_not_found();

    restore(&app, &acme.marta, &acme.billing, terms)
        .await
        .assert_no_content();
    restore(&app, &acme.marta, &acme.billing, terms)
        .await
        .assert_no_content();

    let space = page(&app, &acme.marta, &format!("/spaces/{}/trash", acme.billing)).await;
    assert_eq!(listed(&space), [terms, refunds]);
    assert_eq!(trashed(&space), Vec::<i64>::new());
    let shown = page(&app, &acme.marta, &format!("/notes/{terms}")).await;
    assert_eq!(shown["note"]["title"], "Terms");
    assert_eq!(shown["note"]["body"], "Monthly, in advance");
    assert_eq!(shown["note"]["tags"], json!(["billing"]));
    assert_eq!(shown["note"]["text_version"], 2);
    assert_eq!(shown["note"]["can_write"], true);
    assert_eq!(shown["note"]["trashed"], Value::Null);

    assert_eq!(
        history(&app, &acme.marta, &acme.billing).await,
        [
            json!(["note_restored", "Marta Ruiz", null, terms.to_string()]),
            json!(["note_trashed", "Marta Ruiz", null, terms.to_string()]),
        ]
    );

    Ok(())
}

#[laravel::test]
async fn a_reader_who_has_not_joined_sees_no_trash_and_cannot_reach_a_trashed_note(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (terms, _) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let (refunds, _) = create(&app, &acme.marta, &acme.billing, "Refunds", "Thirty days").await;
    let missing = refunds + 100;

    trash(&app, &acme.li, refunds).await.assert_forbidden();
    trash(&app, &acme.marta, terms).await.assert_no_content();

    let space = page(&app, &acme.li, &format!("/spaces/{}/trash", acme.billing)).await;
    assert_eq!(space["space"]["trash"], Value::Null);
    assert_eq!(space["space"]["trash_count"], Value::Null);
    assert_eq!(listed(&space), [refunds]);

    for number in [terms, missing] {
        app.get(format!("/notes/{number}"))
            .with_cookies_from(&acme.li)
            .await
            .assert_not_found();
        trash(&app, &acme.li, number).await.assert_not_found();
        restore(&app, &acme.li, &acme.billing, number).await.assert_not_found();
        purge(&app, &acme.li, &acme.billing, number).await.assert_not_found();
    }
    assert!(note(terms).await?.trashed_at.is_some());

    Ok(())
}

#[laravel::test]
async fn restore_and_purge_answer_only_in_the_space_that_holds_the_note(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let payroll = space(&app, &acme.marta, "Payroll", "members_only").await;
    let (terms, _) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    trash(&app, &acme.marta, terms).await.assert_no_content();

    restore(&app, &acme.marta, &payroll, terms).await.assert_not_found();
    purge(&app, &acme.marta, &payroll, terms).await.assert_not_found();
    assert!(note(terms).await?.trashed_at.is_some());

    Ok(())
}

#[laravel::test]
async fn a_trashed_note_is_bare_in_citations_and_absent_from_cited_in_and_the_picker(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (terms, _) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let (refunds, _) = create(&app, &acme.marta, &acme.billing, "Refunds", &format!("See #{terms}")).await;
    let (invoices, _) = create(&app, &acme.marta, &acme.billing, "Invoices", &format!("Also #{terms}")).await;
    let citable = async || -> Vec<i64> {
        let found = app.get("/citable-notes?q=").with_cookies_from(&acme.marta).await;
        found.assert_ok();
        found
            .json()
            .as_array()
            .expect("the picker answers with a list")
            .iter()
            .map(|note| note["number"].as_i64().expect("a citable note has a number"))
            .collect()
    };

    trash(&app, &acme.marta, terms).await.assert_no_content();
    trash(&app, &acme.marta, invoices).await.assert_no_content();

    let shown = page(&app, &acme.marta, &format!("/notes/{refunds}")).await;
    assert_eq!(shown["note"]["citations"], json!([{ "number": terms, "title": null }]));
    assert_eq!(citable().await, [refunds]);

    restore(&app, &acme.marta, &acme.billing, terms)
        .await
        .assert_no_content();

    let shown = page(&app, &acme.marta, &format!("/notes/{refunds}")).await;
    assert_eq!(
        shown["note"]["citations"],
        json!([{ "number": terms, "title": "Terms" }])
    );
    let cited = page(&app, &acme.marta, &format!("/notes/{terms}")).await;
    assert_eq!(cited["note"]["cited_by"][0]["number"], refunds);
    assert_eq!(cited["note"]["cited_by"].as_array().map(Vec::len), Some(1));
    assert_eq!(citable().await, [refunds, terms]);

    Ok(())
}

#[laravel::test]
async fn a_trashed_guide_is_hidden_and_returns_with_its_note(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (guide, _) = create(&app, &acme.marta, &acme.billing, "How we write here", "").await;
    app.put(format!("/spaces/{}/guide", acme.billing))
        .with_cookies_from(&acme.marta)
        .json(json!({ "note": guide }))
        .await
        .assert_no_content();

    trash(&app, &acme.marta, guide).await.assert_no_content();
    let space = page(&app, &acme.marta, &format!("/spaces/{}", acme.billing)).await;
    assert_eq!(listed(&space), Vec::<i64>::new());

    restore(&app, &acme.marta, &acme.billing, guide)
        .await
        .assert_no_content();
    let space = page(&app, &acme.marta, &format!("/spaces/{}", acme.billing)).await;
    assert_eq!(space["notes"][0]["guide"], true);

    Ok(())
}

#[laravel::test]
async fn a_purge_removes_the_note_and_its_versions_and_history_keeps_only_who_purged_which_number(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (guide, request) = create(&app, &acme.marta, &acme.billing, "How we write here", "Plainly").await;
    let (refunds, _) = create(&app, &acme.marta, &acme.billing, "Refunds", &format!("See #{guide}")).await;
    save(&app, &acme.marta, guide, 1, &format!("Short, like #{refunds}"))
        .await
        .assert_ok();
    let set = async |note: i64| {
        app.put(format!("/spaces/{}/guide", acme.billing))
            .with_cookies_from(&acme.marta)
            .json(json!({ "note": note }))
            .await
            .assert_no_content();
    };
    set(guide).await;
    app.delete(format!("/spaces/{}/guide/{guide}", acme.billing))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();
    set(guide).await;
    set(refunds).await;
    set(guide).await;
    let id = note(guide).await?.id;
    let left = |table: &'static str| async move { db::table(table).filter(col("note_id").eq(id)).count().await };
    assert_eq!(left("note_versions").await?, 1);
    assert_eq!(left("note_citations").await?, 1);

    purge(&app, &acme.marta, &acme.billing, guide).await.assert_not_found();
    trash(&app, &acme.marta, guide).await.assert_no_content();
    restore(&app, &acme.marta, &acme.billing, guide)
        .await
        .assert_no_content();
    trash(&app, &acme.marta, guide).await.assert_no_content();
    app.post(format!("/spaces/{}/membership", acme.billing))
        .with_cookies_from(&acme.li)
        .await
        .assert_successful();
    purge(&app, &acme.li, &acme.billing, guide).await.assert_no_content();

    assert!(Note::query().filter(Note::number.eq(guide)).first().await?.is_none());
    assert_eq!(left("note_versions").await?, 0);
    assert_eq!(left("note_citations").await?, 0);
    let guide_note: Option<i64> = db::table("spaces")
        .filter(col("id").eq(acme.billing.parse::<Uuid>().expect("a Space id is a uuid")))
        .value("guide_note")
        .await?;
    assert_eq!(guide_note, None);

    assert_eq!(
        history(&app, &acme.marta, &acme.billing).await,
        [
            json!(["note_purged", "Li Wei", null, guide.to_string()]),
            json!(["guide_set", "Marta Ruiz", null, refunds.to_string()]),
        ]
    );
    let purged: Option<Value> = db::table("space_events")
        .filter(col("kind").eq("note_purged"))
        .value("detail")
        .await?;
    assert_eq!(purged, Some(json!({ "from": null, "to": guide.to_string() })));
    let set_refunds: Option<Value> = db::table("space_events")
        .filter(col("kind").eq("guide_set"))
        .value("detail")
        .await?;
    assert_eq!(set_refunds, Some(json!({ "from": null, "to": refunds.to_string() })));

    app.get(format!("/notes/{guide}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_not_found();
    app.post(format!("/spaces/{}/notes", acme.billing))
        .with_cookies_from(&acme.marta)
        .json(json!({ "opening": Uuid::new_v4(), "request": request, "title": "How we write here", "body": "Plainly", "tags": ["billing"] }))
        .await
        .assert_not_found();
    let shown = page(&app, &acme.marta, &format!("/notes/{refunds}")).await;
    assert_eq!(shown["note"]["citations"], json!([{ "number": guide, "title": null }]));

    Ok(())
}

#[laravel::test]
async fn a_resent_create_does_not_return_a_note_in_the_trash(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (terms, request) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    trash(&app, &acme.marta, terms).await.assert_no_content();

    app.post(format!("/spaces/{}/notes", acme.billing))
        .with_cookies_from(&acme.marta)
        .json(json!({ "opening": Uuid::new_v4(), "request": request, "title": "Terms", "body": "Monthly", "tags": ["billing"] }))
        .await
        .assert_not_found();

    Ok(())
}

async fn note(number: i64) -> laravel::Result<Note> {
    Note::query().filter(Note::number.eq(number)).first_or_fail().await
}
