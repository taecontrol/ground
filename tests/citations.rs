mod support;

use app::models::Person;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;

struct Acme {
    marta: TestResponse,
    li: TestResponse,
    li_person: Person,
    billing: String,
    partners: String,
}

async fn acme(app: &Application) -> laravel::Result<Acme> {
    support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let li = support::person("Li Wei", "li@acme.example", false).await?;
    let marta_session = support::sign_in(app, &marta).await;
    let li_session = support::sign_in(app, &li).await;

    let billing = space(app, &marta_session, "Billing", "open").await;
    let partners = space(app, &marta_session, "Partners", "members_only").await;
    app.post(format!("/spaces/{billing}/membership"))
        .with_cookies_from(&li_session)
        .await
        .assert_successful();

    Ok(Acme {
        marta: marta_session,
        li: li_session,
        li_person: li,
        billing,
        partners,
    })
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

async fn create(app: &Application, session: &TestResponse, space: &str, title: &str, body: &str) -> i64 {
    let created = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(session)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": title, "body": body, "tags": [] }))
        .await;
    created.assert_ok();

    created.json()["number"].as_i64().expect("the note has a number")
}

async fn save(app: &Application, session: &TestResponse, number: i64, seen_text: i64, body: &str) -> TestResponse {
    let saved = app
        .put(format!("/notes/{number}"))
        .with_cookies_from(session)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "seen_text": seen_text, "title": "Rollout", "body": body, "tags": [] }))
        .await;
    saved.assert_ok();
    saved
}

async fn shown(app: &Application, session: &TestResponse, number: i64) -> Value {
    let page = app.get(format!("/notes/{number}")).with_cookies_from(session).await;
    page.assert_ok();

    page.assert_inertia()
        .prop("note")
        .expect("the page shows the note")
        .clone()
}

fn citations(note: &Value) -> Vec<(i64, Option<String>)> {
    note["citations"]
        .as_array()
        .expect("a shown note lists its citations")
        .iter()
        .map(|citation| {
            (
                citation["number"].as_i64().expect("a citation has a number"),
                citation["title"].as_str().map(str::to_owned),
            )
        })
        .collect()
}

fn citers(note: &Value) -> Vec<(i64, String)> {
    note["cited_by"]
        .as_array()
        .expect("a shown note lists who cites it")
        .iter()
        .map(|citer| {
            (
                citer["number"].as_i64().expect("a citer has a number"),
                citer["space_name"]
                    .as_str()
                    .expect("a citer names its Space")
                    .to_owned(),
            )
        })
        .collect()
}

async fn citable(app: &Application, session: &TestResponse, query: &str) -> Vec<i64> {
    let found = app
        .get(format!(
            "/citable-notes?q={}",
            query.replace(' ', "%20").replace(':', "%3A")
        ))
        .with_cookies_from(session)
        .await;
    found.assert_ok();

    found
        .json()
        .as_array()
        .expect("the picker answers with a list")
        .iter()
        .map(|note| note["number"].as_i64().expect("a citable note has a number"))
        .collect()
}

#[laravel::test]
async fn a_citation_shows_its_title_only_to_readers_of_the_cited_note(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let refunds = create(&app, &acme.marta, &acme.billing, "Refund policy", "Thirty days.").await;
    let margins = create(&app, &acme.marta, &acme.partners, "Partner margins", "Private.").await;
    let missing = margins + 100;
    let rollout = create(
        &app,
        &acme.marta,
        &acme.billing,
        "Rollout",
        &format!("Follows #{refunds}, see #{margins} and #{missing}. Not `#{refunds}` in code."),
    )
    .await;

    assert_eq!(
        citations(&shown(&app, &acme.marta, rollout).await),
        vec![
            (refunds, Some("Refund policy".to_owned())),
            (margins, Some("Partner margins".to_owned())),
            (missing, None),
        ]
    );
    let for_li = shown(&app, &acme.li, rollout).await;
    assert_eq!(
        citations(&for_li),
        vec![
            (refunds, Some("Refund policy".to_owned())),
            (margins, None),
            (missing, None)
        ]
    );
    assert_eq!(for_li["citations"][1], json!({ "number": margins, "title": null }));
    assert_eq!(for_li["citations"][2], json!({ "number": missing, "title": null }));

    Ok(())
}

#[laravel::test]
async fn cited_in_lists_only_readable_notes_newest_first_and_never_the_note_itself(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let refunds = create(&app, &acme.marta, &acme.billing, "Refund policy", "Thirty days.").await;
    save(
        &app,
        &acme.marta,
        refunds,
        1,
        &format!("Thirty days. This is #{refunds}."),
    )
    .await;
    let rollout = create(
        &app,
        &acme.li,
        &acme.billing,
        "Rollout",
        &format!("Follows #{refunds}."),
    )
    .await;
    let margins = create(
        &app,
        &acme.marta,
        &acme.partners,
        "Partner margins",
        &format!("Unlike #{refunds}."),
    )
    .await;
    create(&app, &acme.marta, &acme.billing, "Unrelated", "Nothing cited.").await;

    assert_eq!(
        citers(&shown(&app, &acme.marta, refunds).await),
        vec![(margins, "Partners".to_owned()), (rollout, "Billing".to_owned())]
    );
    assert_eq!(
        citers(&shown(&app, &acme.li, refunds).await),
        vec![(rollout, "Billing".to_owned())]
    );

    Ok(())
}

#[laravel::test]
async fn a_save_replaces_the_citations_and_answers_with_their_titles(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let refunds = create(&app, &acme.marta, &acme.billing, "Refund policy", "Thirty days.").await;
    let credits = create(&app, &acme.marta, &acme.billing, "Credit notes", "Same day.").await;
    let rollout = create(
        &app,
        &acme.li,
        &acme.billing,
        "Rollout",
        &format!("Follows #{refunds}."),
    )
    .await;

    let saved = save(&app, &acme.li, rollout, 1, &format!("Follows #{credits} now.")).await;
    assert_eq!(
        saved.json()["citations"],
        json!([{ "number": credits, "title": "Credit notes" }])
    );
    assert!(citers(&shown(&app, &acme.marta, refunds).await).is_empty());
    assert_eq!(
        citers(&shown(&app, &acme.marta, credits).await),
        vec![(rollout, "Billing".to_owned())]
    );

    Ok(())
}

#[laravel::test]
async fn losing_a_space_hides_its_titles_and_citers_from_the_next_read(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let refunds = create(&app, &acme.marta, &acme.billing, "Refund policy", "Thirty days.").await;
    let margins = create(
        &app,
        &acme.marta,
        &acme.partners,
        "Partner margins",
        &format!("Unlike #{refunds}."),
    )
    .await;
    let rollout = create(&app, &acme.marta, &acme.billing, "Rollout", &format!("See #{margins}.")).await;
    save(&app, &acme.marta, rollout, 1, &format!("Check #{margins}.")).await;
    let previous = async || {
        let response = app
            .get(format!("/notes/{rollout}/versions/1"))
            .with_cookies_from(&acme.li)
            .await;
        response.assert_ok();
        citations(&response.json())
    };
    app.post(format!("/spaces/{}/people", acme.partners))
        .with_cookies_from(&acme.marta)
        .json(json!({ "person": acme.li_person.member_id }))
        .await
        .assert_successful();

    assert_eq!(
        citations(&shown(&app, &acme.li, rollout).await),
        vec![(margins, Some("Partner margins".to_owned()))]
    );
    assert_eq!(
        citers(&shown(&app, &acme.li, refunds).await),
        vec![(margins, "Partners".to_owned())]
    );
    assert_eq!(previous().await, vec![(margins, Some("Partner margins".to_owned()))]);
    assert_eq!(citable(&app, &acme.li, "partner").await, vec![margins]);

    app.delete(format!("/spaces/{}/people/{}", acme.partners, acme.li_person.member_id))
        .with_cookies_from(&acme.marta)
        .await
        .assert_successful();

    assert_eq!(citations(&shown(&app, &acme.li, rollout).await), vec![(margins, None)]);
    assert_eq!(previous().await, vec![(margins, None)]);
    assert!(citers(&shown(&app, &acme.li, refunds).await).is_empty());
    assert!(citable(&app, &acme.li, "partner").await.is_empty());

    Ok(())
}

#[laravel::test]
async fn the_picker_finds_readable_notes_by_title_words_or_number(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let refunds = create(
        &app,
        &acme.marta,
        &acme.billing,
        "Política de reembolsos",
        "Thirty days.",
    )
    .await;
    let queue = create(&app, &acme.marta, &acme.billing, "Refund queue triage", "Daily.").await;
    let margins = create(&app, &acme.marta, &acme.partners, "Refund margins", "Private.").await;
    let returns = create(
        &app,
        &acme.marta,
        &acme.billing,
        "Returns: what to check first",
        "Receipt.",
    )
    .await;

    assert_eq!(citable(&app, &acme.marta, "refund").await, vec![margins, queue]);
    assert_eq!(citable(&app, &acme.li, "refund").await, vec![queue]);
    assert_eq!(citable(&app, &acme.li, "REEMBOLSO").await, vec![refunds]);
    assert_eq!(citable(&app, &acme.li, "politica").await, vec![refunds]);
    assert_eq!(citable(&app, &acme.li, "queue tri").await, vec![queue]);
    assert_eq!(citable(&app, &acme.li, &queue.to_string()).await, vec![queue]);
    assert!(citable(&app, &acme.li, &margins.to_string()).await.is_empty());
    assert!(citable(&app, &acme.li, &(margins + 100).to_string()).await.is_empty());
    assert_eq!(
        citable(&app, &acme.li, "Returns: what to check first").await,
        vec![returns]
    );
    assert_eq!(citable(&app, &acme.li, "returns-what").await, vec![returns]);
    assert!(citable(&app, &acme.li, ":").await.is_empty());
    assert_eq!(citable(&app, &acme.li, "").await, vec![returns, queue, refunds]);

    Ok(())
}

#[laravel::test]
async fn the_picker_limits_recent_notes_and_ranks_title_starts_before_newer_matches(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let first = create(&app, &acme.marta, &acme.billing, "Invoice terms", "").await;
    let mut recent = Vec::new();
    for month in 1..=20 {
        recent.push(
            create(
                &app,
                &acme.marta,
                &acme.billing,
                &format!("Monthly invoice {month}"),
                "",
            )
            .await,
        );
    }
    recent.reverse();
    assert_eq!(citable(&app, &acme.li, "").await, recent[..8]);
    let mut expected = vec![first];
    expected.extend_from_slice(&recent[..19]);
    assert_eq!(citable(&app, &acme.li, "invoice").await, expected);
    assert_eq!(citable(&app, &acme.li, &first.to_string()).await.first(), Some(&first));
    Ok(())
}
