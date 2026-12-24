mod support;

use app::actions::setup::{self, Approval};
use app::models::{Community, EnrolmentGrant, Person};
use app::services::SetupAccount;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_first_visit_shows_the_opening(app: Application) {
    app.get("/setup")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Setup")
        .equals("status", json!(null));
}

#[laravel::test]
async fn a_setup_request_waits_with_a_reference_and_reuses_it(app: Application) -> laravel::Result<()> {
    let status = || app.get("/setup/request").header("accept", "application/json");
    status().await.assert_not_found();

    let first = app.post("/setup/requests").json(json!({})).await;
    first
        .assert_ok()
        .assert_json_path("state", "waiting")
        .assert_cookie_present(setup::COOKIE);
    let reference = first.json()["reference"].as_str().unwrap().to_owned();

    let expiry = first.json()["expires_at"].as_str().unwrap().to_owned();
    app.travel(20.minutes());

    app.post("/setup/requests")
        .json(json!({}))
        .with_cookies_from(&first)
        .await
        .assert_ok()
        .assert_json_path("reference", reference.as_str())
        .assert_json_path("expires_at", expiry.as_str());
    status().await.assert_not_found();
    status()
        .with_cookies_from(&first)
        .await
        .assert_ok()
        .assert_json(json!({ "state": "waiting", "reference": reference, "expires_at": expiry }));
    app.assert_database_count("enrolment_grants", 1).await;

    Ok(())
}

#[laravel::test]
async fn only_the_requesting_browser_can_replace_a_pending_reference(app: Application) -> laravel::Result<()> {
    let original = app.post("/setup/requests").json(json!({})).await;
    let reference = original.json()["reference"].as_str().unwrap().to_owned();
    let path = format!("/setup/requests/{reference}");
    let other = app.post("/setup/requests").json(json!({})).await;
    app.put(&path)
        .json(json!({}))
        .with_cookies_from(&other)
        .await
        .assert_not_found();

    let next = app.put(&path).json(json!({})).with_cookies_from(&original).await;
    next.assert_ok().assert_json_path("state", "waiting");
    let replacement = next.json()["reference"].as_str().unwrap().to_owned();
    assert_ne!(replacement, reference);
    assert!(matches!(setup::approve(&reference).await?, Approval::NotFound));
    app.get("/setup/request")
        .with_cookies_from(&original)
        .await
        .assert_not_found();
    app.put(&path)
        .json(json!({}))
        .with_cookies_from(&next)
        .await
        .assert_not_found();
    app.put(format!("/setup/requests/{replacement}"))
        .json(json!({}))
        .with_cookies_from(&next)
        .await
        .assert_status(429);
    app.get("/setup/request")
        .with_cookies_from(&next)
        .await
        .assert_json_path("reference", replacement.as_str());
    Ok(())
}

#[laravel::test]
async fn an_ipv6_network_shares_its_setup_requests(app: Application) {
    let attempt = |address: [u16; 8]| app.post("/setup/requests").with_ip(address).json(json!({}));

    for host in 1..=5 {
        attempt(support::address_on_one_ipv6_network(host)).await.assert_ok();
    }
    attempt(support::address_on_one_ipv6_network(6))
        .await
        .assert_status(429);
    attempt(support::NEIGHBOURING_IPV6_NETWORK).await.assert_ok();
}

#[laravel::test]
async fn repeat_approval_does_not_renew_or_replace_the_request(app: Application) {
    let request = app.post("/setup/requests").json(json!({})).await;
    let reference = request.json()["reference"].as_str().unwrap().to_owned();
    let approve = format!("setup:approve {reference}");
    app.command(&approve).await.assert_successful();
    app.travel(5.minutes());
    app.command(&approve)
        .await
        .assert_successful()
        .assert_error_output_contains("Already approved");
    app.put(format!("/setup/requests/{reference}"))
        .json(json!({}))
        .with_cookies_from(&request)
        .await
        .assert_not_found();
    app.get("/setup/request")
        .with_cookies_from(&request)
        .await
        .assert_json_path("state", "approved");
    app.travel((setup::GRANT_MINUTES - 4).minutes());
    app.command(&approve).await.assert_exit_code(1);
}

#[laravel::test]
async fn the_reference_alone_grants_nothing_until_the_operator_approves(app: Application) {
    let request = app.post("/setup/requests").json(json!({})).await;
    let reference = request.json()["reference"].as_str().unwrap().to_owned();
    let account = json!({ "community": "Acme", "name": "Ana Morales", "email": "ana@acme.example" });

    app.post("/setup/passkey-options")
        .json(account.clone())
        .with_cookies_from(&request)
        .await
        .assert_not_found();

    let cookie = request.cookie(setup::COOKIE).expect("the setup request set its cookie");
    app.command(&format!("setup:approve {}", reference.to_lowercase()))
        .await
        .assert_successful()
        .assert_output_missing(&cookie)
        .assert_error_output_missing(&cookie)
        .assert_error_output_contains("Approved");

    app.post("/setup/passkey-options")
        .json(account.clone())
        .await
        .assert_not_found();
    app.post("/setup/passkey-options")
        .json(account)
        .with_cookies_from(&request)
        .await
        .assert_ok()
        .assert_json_path("publicKey.rp.name", "Ground")
        .assert_json_path("publicKey.user.name", "ana@acme.example")
        .assert_json(json!({ "publicKey": { "authenticatorSelection": {
            "residentKey": "required", "requireResidentKey": true, "userVerification": "required"
        } } }));
    app.get("/setup/request")
        .header("accept", "application/json")
        .with_cookies_from(&request)
        .await
        .assert_json_path("state", "approved");
}

#[laravel::test]
async fn the_operator_cannot_approve_an_unknown_or_expired_reference(app: Application) -> laravel::Result<()> {
    app.command("setup:approve ABC-DEF").await.assert_exit_code(1);

    let created = setup::request().await?;
    app.travel((setup::GRANT_MINUTES + 1).minutes());

    assert!(matches!(setup::approve(&created.reference).await?, Approval::NotFound));

    Ok(())
}

#[laravel::test]
async fn invalid_account_details_are_refused(app: Application) -> laravel::Result<()> {
    let request = app.post("/setup/requests").json(json!({})).await;
    setup::approve(request.json()["reference"].as_str().unwrap()).await?;

    app.post("/setup/passkey-options")
        .json(json!({ "community": "", "name": "Ana Morales", "email": "not an address" }))
        .with_cookies_from(&request)
        .await
        .assert_status(422)
        .assert_json_structure(json!({ "errors": ["community", "email"] }));

    Ok(())
}

#[laravel::test]
async fn only_one_browser_creates_the_first_admin(_app: Application) -> laravel::Result<()> {
    let credential = support::credential();
    let first = approved_request().await?;
    let second = approved_request().await?;

    let winner = setup::complete(Some(&first.0), &account(first.1, "Acme"), &credential).await?;
    let loser = setup::complete(Some(&second.0), &account(second.1, "Other"), &credential).await?;
    let replay = setup::complete(Some(&first.0), &account(first.1, "Acme"), &credential).await?;

    assert!(winner.is_some_and(|person| person.is_admin));
    assert!(loser.is_none());
    assert!(replay.is_none());
    assert_eq!(Person::query().count().await?, 1);
    assert_eq!(
        Community::current().await?.map(|community| community.name),
        Some("Acme".into())
    );

    Ok(())
}

#[laravel::test]
async fn a_wrong_secret_cannot_finish_the_setup(_app: Application) -> laravel::Result<()> {
    let credential = support::credential();
    let (_, grant_id) = approved_request().await?;

    let person = setup::complete(Some("guessed"), &account(grant_id, "Acme"), &credential).await?;

    assert!(person.is_none());
    assert!(!Community::exists().await?);

    Ok(())
}

#[laravel::test]
async fn the_setup_pages_are_gone_once_the_community_exists(app: Application) -> laravel::Result<()> {
    let request = setup::request().await?;
    create!(Community { name: "Acme" }).await?;

    app.get("/setup").await.assert_not_found();
    app.get("/setup/request")
        .cookie(setup::COOKIE, &request.secret)
        .await
        .assert_not_found();
    app.put(format!("/setup/requests/{}", request.reference))
        .cookie(setup::COOKIE, &request.secret)
        .json(json!({}))
        .await
        .assert_not_found();
    app.post("/setup/requests").json(json!({})).await.assert_not_found();
    app.post("/setup/passkey-options")
        .json(json!({}))
        .await
        .assert_not_found();
    app.post("/setup").json(json!({})).await.assert_not_found();
    app.command("setup:approve ABC-DEF")
        .await
        .assert_exit_code(1)
        .assert_error_output_contains("already set up");

    Ok(())
}

async fn approved_request() -> laravel::Result<(String, i64)> {
    let created = setup::request().await?;
    setup::approve(&created.reference).await?;
    let grant = EnrolmentGrant::query()
        .filter(EnrolmentGrant::reference.eq(&created.reference))
        .first()
        .await?
        .unwrap();

    Ok((created.secret, grant.id))
}

fn account(grant_id: i64, community: &str) -> SetupAccount {
    SetupAccount {
        grant_id,
        community: community.into(),
        name: "Ana Morales".into(),
        email: "ana@acme.example".into(),
        user_handle: Uuid::new_v4(),
    }
}
