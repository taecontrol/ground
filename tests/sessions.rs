mod support;

use app::actions::sessions;
use app::models::Community;
use laravel::model::create;
use laravel::testing::prelude::*;

#[laravel::test]
async fn sign_in_sends_a_new_installation_to_the_setup(app: Application) {
    app.get("/")
        .follow_redirects()
        .await
        .assert_inertia()
        .component("Setup");
}

#[laravel::test]
async fn a_guest_is_asked_to_sign_in(app: Application) -> laravel::Result<()> {
    create!(Community { name: "Acme" }).await?;

    app.get("/")
        .follow_redirects()
        .await
        .assert_inertia()
        .component("SignIn")
        .equals("ended", false);

    Ok(())
}

#[laravel::test]
async fn a_person_whose_session_ended_is_told_once(app: Application) -> laravel::Result<()> {
    create!(Community { name: "Acme" }).await?;

    let first = app.get("/sign-in").cookie(sessions::SIGNED_IN_COOKIE, "1").await;
    first.assert_inertia().equals("ended", true);
    first.assert_cookie_expired(sessions::SIGNED_IN_COOKIE);

    Ok(())
}

#[laravel::test]
async fn an_ended_session_resumes_the_requested_page(app: Application) -> laravel::Result<()> {
    create!(Community { name: "Acme" }).await?;
    let guest = app.get("/about?from=setup&tab=team").await;
    let entry = app
        .get("/sign-in")
        .with_cookies_from(&guest)
        .cookie(sessions::SIGNED_IN_COOKIE, "1")
        .await;
    entry
        .assert_inertia()
        .equals("ended", true)
        .equals("resume", "/about?from=setup&tab=team");
    app.get("/sign-in")
        .with_cookies_from(&entry)
        .await
        .assert_inertia()
        .equals("ended", false)
        .equals("resume", "/about?from=setup&tab=team");

    Ok(())
}

#[laravel::test]
async fn the_sign_in_page_drops_earlier_pages_from_the_browser_history(app: Application) -> laravel::Result<()> {
    create!(Community { name: "Acme" }).await?;

    app.get("/sign-in")
        .await
        .assert_ok()
        .assert_see("\"clearHistory\":true");

    Ok(())
}

#[laravel::test]
async fn a_signed_in_person_lands_on_home(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;

    app.get("/")
        .with_cookies_from(&support::sign_in(&app, &person).await)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Home")
        .equals("is_admin", true)
        .equals("person.id", person.member_id)
        .missing("person.is_admin")
        .equals("community", "Acme");

    Ok(())
}

#[laravel::test]
async fn signing_out_ends_the_session_and_records_it(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;

    app.post("/sign-out")
        .with_cookies_from(&support::sign_in(&app, &person).await)
        .await
        .assert_redirect_to("/sign-in")
        .assert_guest()
        .assert_cookie_expired(sessions::SIGNED_IN_COOKIE);
    app.assert_database_has(
        "security_events",
        json!({ "person_id": person.member_id, "kind": "signed_out" }),
    )
    .await;

    Ok(())
}

fn unknown_passkey() -> serde_json::Value {
    json!({
        "id": "dW5rbm93bg",
        "rawId": "dW5rbm93bg",
        "type": "public-key",
        "response": {
            "authenticatorData": "AAAA",
            "clientDataJSON": "AAAA",
            "signature": "AAAA",
            "userHandle": null
        },
        "extensions": {}
    })
}

#[laravel::test]
async fn a_failed_sign_in_says_only_that_it_did_not_work(app: Application) -> laravel::Result<()> {
    support::community().await?;

    app.post("/sign-in")
        .json(unknown_passkey())
        .await
        .assert_status(422)
        .assert_json(json!({ "errors": { "passkey": ["Sign-in did not work."] } }))
        .assert_guest();

    Ok(())
}

#[laravel::test]
async fn each_address_can_start_only_so_many_sign_ins_a_minute(app: Application) -> laravel::Result<()> {
    support::community().await?;

    for _ in 0..30 {
        app.post("/sign-in/options").await.assert_ok();
    }
    app.post("/sign-in/options").await.assert_status(429);
    app.assert_database_count("webauthn_ceremonies", 30).await;

    app.post("/sign-in/options").with_ip([203, 0, 113, 7]).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn an_ipv6_network_shares_its_failed_sign_ins(app: Application) -> laravel::Result<()> {
    support::community().await?;
    let attempt = |address: [u16; 8]| app.post("/sign-in").with_ip(address).json(unknown_passkey());

    for host in 1..=10 {
        attempt(support::address_on_one_ipv6_network(host))
            .await
            .assert_status(422);
    }
    attempt(support::address_on_one_ipv6_network(11))
        .await
        .assert_status(429);
    attempt(support::NEIGHBOURING_IPV6_NETWORK).await.assert_status(422);

    Ok(())
}

#[laravel::test]
async fn nobody_can_sign_in_before_the_community_exists(app: Application) {
    app.post("/sign-in/options").await.assert_not_found();
    app.post("/sign-in").json(json!({})).await.assert_not_found();
    app.assert_database_count("webauthn_ceremonies", 0).await;
}

#[laravel::test]
async fn a_session_ends_ninety_days_after_sign_in_even_when_active(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;

    app.get("/")
        .with_cookies_from(&support::sign_in_started(&app, &person, 89 * 24 * 60 * 60).await)
        .await
        .assert_ok();
    app.get("/")
        .with_cookies_from(&support::sign_in_started(&app, &person, 90 * 24 * 60 * 60).await)
        .await
        .assert_redirect_to("/sign-in");

    Ok(())
}

fn behind_a_trusted_proxy() -> Application {
    app::testing::configure()
        .with_env("TRUSTED_PROXIES", "203.0.113.7")
        .create()
}

#[laravel::test(app = behind_a_trusted_proxy)]
async fn only_a_trusted_proxy_can_forward_https(app: Application) {
    for (address, scheme) in [([203, 0, 113, 7], "https://"), ([198, 51, 100, 9], "http://")] {
        app.get("/")
            .with_ip(address)
            .header("x-forwarded-proto", "https")
            .await
            .assert_redirect_contains(scheme);
    }
}

#[laravel::test]
async fn community_name_is_a_once_prop_only_after_sign_in(app: Application) -> laravel::Result<()> {
    let setup = app.get("/setup").await;
    setup.assert_ok().assert_dont_see("\"onceProps\"");
    setup.assert_inertia().equals("community", serde_json::Value::Null);

    let person = support::community().await?;
    let session = support::sign_in(&app, &person).await;

    let home = app.get("/").with_cookies_from(&session).await;
    home.assert_ok().assert_see("\"onceProps\":{\"community\"");
    let body = home.text();
    let version_start = body.find("\"version\":\"").expect("inertia version") + "\"version\":\"".len();
    let version = body[version_start..]
        .split('"')
        .next()
        .expect("inertia version value")
        .to_owned();

    let next = app
        .get("/work")
        .with_cookies_from(&session)
        .header("x-inertia", "true")
        .header("x-inertia-version", version)
        .header("x-inertia-except-once-props", "community")
        .await;
    next.assert_ok();
    let next_json = next.json();
    assert!(next_json["props"].get("community").is_none());
    assert!(next_json["onceProps"]["community"].is_object());

    Ok(())
}
