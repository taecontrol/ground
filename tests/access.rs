mod support;

use app::access::{self, Evidence};
use app::actions::invites::CreateInvite;
use app::models::Person;
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn a_request_without_a_live_session_gets_no_permit(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;

    app.post("/invites")
        .acting_as(&admin)
        .with_session(support::started(0))
        .await
        .assert_status(401);
    let refused = access::execute(
        Evidence::PersonSession {
            person: admin.member_id,
            session: "signed-out".into(),
        },
        CreateInvite,
    )
    .await;

    assert!(refused.is_err());
    app.assert_database_count("invites", 0).await;

    Ok(())
}

#[laravel::test]
async fn signing_out_ends_what_the_session_could_do(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;

    app.post("/invites").with_cookies_from(&session).await.assert_ok();
    app.post("/sign-out").with_cookies_from(&session).await;
    app.post("/invites")
        .with_cookies_from(&session)
        .await
        .assert_redirect_to("/sign-in");
    app.assert_database_count("invites", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_removed_person_gets_no_permit_even_with_a_session(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let mut other = support::person("Bruno Paz", "bruno@acme.example", true).await?;
    let session = support::sign_in(&app, &other).await;

    update!(other {
        removed_at: laravel::now(),
        removed_by: admin.member_id,
        removed_through: app::models::Client::Web,
    })
    .await?;

    app.post("/invites")
        .with_cookies_from(&session)
        .await
        .assert_redirect_to("/sign-in");
    let refused = access::execute(
        Evidence::PersonSession {
            person: other.member_id,
            session: "any".into(),
        },
        CreateInvite,
    )
    .await;

    assert!(refused.is_err());
    assert!(Person::active(other.member_id).await?.is_none());
    app.assert_database_count("invites", 0).await;

    Ok(())
}

#[laravel::test]
async fn every_signed_in_page_passes_the_same_boundary(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;

    for page in ["/", "/about", "/people", "/account"] {
        app.get(page).with_cookies_from(&session).await.assert_ok();
        app.get(page)
            .acting_as(&admin)
            .with_session(support::started(0))
            .await
            .assert_status(401);
    }

    Ok(())
}
