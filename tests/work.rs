mod note_support;
mod support;

use app::models::Attachment;
use laravel::http::client::Attachment as Upload;
use laravel::storage;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use note_support::{acme, join, space};
use serde_json::Value;

async fn assign(app: &Application, author: &TestResponse, space: &str, assignee: i64) -> i64 {
    let response = app.post(format!("/spaces/{space}/notes")).with_cookies_from(author)
        .json(json!({"request":Uuid::new_v4(),"opening":Uuid::new_v4(),"title":"Compare quotes","body":"For 500 boxes","tags":[],
            "card":{"state":1,"assignee":assignee}})).await;
    response.assert_ok();
    response.json()["number"].as_i64().unwrap()
}

async fn work(app: &Application, reader: &TestResponse) -> Value {
    let response = app.get("/work/cards").with_cookies_from(reader).await;
    response.assert_ok();
    response.json()
}

async fn change(app: &Application, author: &TestResponse, number: i64, seen: i32, change: Value) {
    app.put(format!("/notes/{number}/card"))
        .with_cookies_from(author)
        .json(json!({"request":Uuid::new_v4(),"seen_card":seen,"change":change}))
        .await
        .assert_ok();
}

#[laravel::test]
async fn work_keeps_the_current_assignment_through_moves_edits_and_files(app: Application) -> laravel::Result<()> {
    let _disk = storage::fake(Attachment::DISK)?;
    let a = acme(&app).await?;
    join(&app, &a.li, &a.billing).await;
    let agent = app
        .post("/agents")
        .with_cookies_from(&a.li)
        .json(json!({"name":"Atlas"}))
        .await
        .json()["id"]
        .as_i64()
        .unwrap();
    app.put(format!("/spaces/{}/agents/{agent}", a.billing))
        .with_cookies_from(&a.li)
        .json(json!({"access":"read"}))
        .await
        .assert_no_content();
    let number = assign(&app, &a.marta, &a.billing, a.li_id).await;
    app.delete(format!("/inbox/{number}"))
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":1}))
        .await
        .assert_no_content();
    let first = &work(&app, &a.li).await["rows"][0];
    assert_eq!(first["by"]["name"], "Marta Ruiz");
    assert_eq!(first["category"], "pending");
    app.travel(1.hours());
    change(&app, &a.li, number, 1, json!({"kind":"assignee","assignee":agent})).await;
    let delegated = &work(&app, &a.li).await["rows"][0];
    assert_ne!(first["assigned"], delegated["assigned"]);
    assert_eq!(delegated["category"], "pending");
    assert_eq!(delegated["own_agent"], true);
    assert_eq!(work(&app, &a.marta).await["rows"][0]["own_agent"], false);
    app.travel(1.hours());
    change(&app, &a.marta, number, 2, json!({"kind":"state","state":2})).await;
    let started = &work(&app, &a.li).await["rows"][0];
    assert_eq!(started["category"], "in_progress");
    assert_eq!(started["assignee"]["name"], "Atlas");
    assert_eq!(started["by"]["id"], a.li_id);
    assert_eq!(started["assigned"], delegated["assigned"]);
    assert_ne!(started["changed"], delegated["changed"]);
    app.travel(1.hours());
    app.put(format!("/notes/{number}")).with_cookies_from(&a.marta)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"seen_text":1,"title":"Rates","body":"Two quotes","tags":[]})).await.assert_ok();
    let edited = &work(&app, &a.li).await["rows"][0];
    assert_ne!(edited["changed"], started["changed"]);
    app.travel(1.hours());
    app.post(format!("/notes/{number}/attachments"))
        .with_cookies_from(&a.marta)
        .header("accept", "application/json")
        .attach("file", Upload::fake_image("quote.png", 8, 8))
        .await
        .assert_ok();
    let attached = &work(&app, &a.li).await["rows"][0];
    assert_ne!(attached["changed"], edited["changed"]);
    assert_eq!(attached["assigned"], delegated["assigned"]);
    change(&app, &a.marta, number, 3, json!({"kind":"state","state":3})).await;
    assert_eq!(work(&app, &a.li).await["rows"], json!([]));
    Ok(())
}

#[laravel::test]
async fn work_includes_unjoined_open_spaces_and_forgets_revoked_spaces_and_trash(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    app.get("/work/cards")
        .header("accept", "application/json")
        .await
        .assert_unauthorized();
    app.get("/work")
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .component("Work");
    let public = assign(&app, &a.marta, &a.billing, a.li_id).await;
    let before = work(&app, &a.li).await;
    assert_eq!(before["rows"][0]["number"], public);
    app.get("/work")
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .component("Work")
        .equals("work", before.clone());
    let private = space(&app, &a.marta, "Partners", "members_only").await;
    app.post(format!("/spaces/{private}/people"))
        .with_cookies_from(&a.marta)
        .json(json!({"person":a.li_id}))
        .await
        .assert_successful();
    assign(&app, &a.marta, &private, a.li_id).await;
    assert_eq!(work(&app, &a.li).await["rows"].as_array().unwrap().len(), 2);
    app.delete(format!("/spaces/{private}/people/{}", a.li_id))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    assert_eq!(work(&app, &a.li).await, before);
    app.delete(format!("/notes/{public}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    assert_eq!(work(&app, &a.li).await["rows"], json!([]));
    Ok(())
}
