use crate::support;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

pub struct Acme {
    pub marta: TestResponse,
    pub li: TestResponse,
    pub li_id: i64,
    pub billing: String,
}

pub async fn acme(app: &Application) -> laravel::Result<Acme> {
    support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let li = support::person("Li Wei", "li@acme.example", false).await?;
    let marta_session = support::sign_in(app, &marta).await;
    let li_session = support::sign_in(app, &li).await;

    let billing = space(app, &marta_session, "Billing", "open").await;

    Ok(Acme {
        marta: marta_session,
        li: li_session,
        li_id: li.member_id,
        billing,
    })
}

pub async fn join(app: &Application, session: &TestResponse, space: &str) {
    app.post(format!("/spaces/{space}/membership"))
        .with_cookies_from(session)
        .await
        .assert_successful();
}

pub async fn space(app: &Application, session: &TestResponse, name: &str, visibility: &str) -> String {
    let created = app
        .post("/spaces")
        .with_cookies_from(session)
        .json(json!({ "name": name, "visibility": visibility }))
        .await;
    created.assert_ok();

    created.json()["id"].as_str().expect("the Space has an id").to_owned()
}
