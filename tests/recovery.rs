mod support;

use app::actions::recovery::{self, Approval, Completion};
use app::models::{EnrolmentGrant, GrantKind, Passkey, SecurityActor, SecurityEvent, SecurityEventKind};
use app::services::RecoveryAccount;
use laravel::model::update;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

const PAIRING_HEADER: &str = "x-ground-pairing";

async fn grant_by_reference(reference: &str) -> laravel::Result<EnrolmentGrant> {
    Ok(EnrolmentGrant::query()
        .filter(EnrolmentGrant::reference.eq(reference))
        .first()
        .await?
        .expect("the grant exists"))
}

fn recovery_account(grant_id: i64, person: &app::models::Person) -> RecoveryAccount {
    RecoveryAccount {
        grant_id,
        person_id: person.member_id,
        user_handle: person.webauthn_user_handle,
        email: person.email.clone(),
        name: person.name().to_owned(),
    }
}

#[laravel::test]
async fn recovery_is_unavailable_before_setup(app: Application) {
    app.get("/recover").await.assert_redirect_to("/setup");
    app.post("/recover/requests").json(json!({})).await.assert_not_found();
    app.get("/recover/request")
        .header("accept", "application/json")
        .await
        .assert_not_found();
    app.post("/recover/passkey-options")
        .json(json!({}))
        .await
        .assert_not_found();
    app.post("/recover").json(json!({})).await.assert_not_found();
    app.command("recovery:approve ana@acme.example ABC-DEF")
        .await
        .assert_exit_code(1)
        .assert_error_output_contains("not set up");
}

#[laravel::test]
async fn a_signed_in_person_is_sent_home_from_recovery(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let session = support::sign_in(&app, &ana).await;

    app.get("/recover")
        .with_cookies_from(&session)
        .await
        .assert_redirect_to("/");

    Ok(())
}

#[laravel::test]
async fn a_recovery_request_waits_with_a_reference_and_reuses_it(app: Application) -> laravel::Result<()> {
    support::community().await?;

    app.get("/recover").await.assert_redirect_to("/sign-in");
    app.assert_database_count("enrolment_grants", 0).await;

    let first = app.post("/recover/requests").json(json!({})).await;
    first
        .assert_ok()
        .assert_json_path("state", "waiting")
        .assert_cookie_present(recovery::COOKIE);
    let reference = first.json()["reference"].as_str().unwrap().to_owned();

    app.post("/recover/requests")
        .json(json!({}))
        .with_cookies_from(&first)
        .await
        .assert_ok()
        .assert_json_path("reference", reference.as_str());
    app.get("/recover/request")
        .header("accept", "application/json")
        .with_cookies_from(&first)
        .await
        .assert_ok()
        .assert_json(json!({ "state": "waiting", "reference": reference }));
    app.get("/recover/request")
        .header("accept", "application/json")
        .await
        .assert_not_found();
    app.assert_database_count("enrolment_grants", 1).await;

    Ok(())
}

#[laravel::test]
async fn the_reference_alone_grants_nothing_until_the_operator_approves(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::passkey(&ana, Some("Old laptop"), "old-laptop").await?;

    let request = app.post("/recover/requests").json(json!({})).await;
    let reference = request.json()["reference"].as_str().unwrap().to_owned();
    let cookie = request
        .cookie(recovery::COOKIE)
        .expect("the recovery request set its cookie");
    let options = || {
        app.post("/recover/passkey-options")
            .header("x-ground-reference", &reference)
    };

    options().with_cookies_from(&request).await.assert_not_found();

    let compact = reference.replace('-', "").to_lowercase();
    app.command(&format!("recovery:approve ANA@ACME.EXAMPLE {compact}"))
        .await
        .assert_successful()
        .assert_output_missing(&cookie)
        .assert_error_output_missing(&cookie)
        .assert_error_output_contains("Approved");

    app.post("/recover/passkey-options").await.assert_not_found();

    options().await.assert_not_found();
    app.post("/recover/passkey-options")
        .with_cookies_from(&request)
        .await
        .assert_not_found();
    let options = options().with_cookies_from(&request).await;
    options
        .assert_ok()
        .assert_json_path("publicKey.rp.name", "Ground")
        .assert_json_path("publicKey.user.name", "ana@acme.example")
        .assert_json_path("publicKey.user.displayName", "Ana Morales");
    assert_eq!(
        options.json()["publicKey"]["user"]["id"],
        json!(support::base64_url(ana.webauthn_user_handle.as_bytes()))
    );
    assert!(
        options.json()["publicKey"]
            .get("excludeCredentials")
            .is_none_or(serde_json::Value::is_null)
    );

    app.get("/recover/request")
        .header("accept", "application/json")
        .with_cookies_from(&request)
        .await
        .assert_ok()
        .assert_exact_json(json!({
            "state": "approved",
            "reference": reference,
            "name": "Ana Morales",
            "email": "ana@acme.example",
        }));

    app.get("/recover")
        .with_cookies_from(&request)
        .await
        .assert_ok()
        .assert_inertia()
        .component("SignIn")
        .equals("status.state", "approved")
        .equals("status.email", "ana@acme.example");

    Ok(())
}

#[laravel::test]
async fn the_operator_cannot_approve_an_unknown_former_or_expired_request(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let admin = support::sign_in(&app, &ana).await;

    app.delete(format!("/people/{}", marta.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();

    let request = app.post("/recover/requests").json(json!({})).await;
    let reference = request.json()["reference"].as_str().unwrap().to_owned();

    app.command(&format!("recovery:approve nobody@acme.example {reference}"))
        .await
        .assert_exit_code(1)
        .assert_error_output_contains("No active person");
    app.command(&format!("recovery:approve marta@acme.example {reference}"))
        .await
        .assert_exit_code(1)
        .assert_error_output_contains("No active person");
    app.command("recovery:approve ana@acme.example ABC-DEF")
        .await
        .assert_exit_code(1)
        .assert_error_output_contains("No waiting recovery request");

    app.travel((recovery::GRANT_MINUTES + 1).minutes());

    assert!(matches!(
        recovery::approve("ana@acme.example", &reference).await?,
        Approval::RequestNotFound
    ));
    app.get("/recover/request")
        .header("accept", "application/json")
        .cookie(recovery::COOKIE, request.cookie(recovery::COOKIE).unwrap())
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn completing_recovery_replaces_passkeys_ends_sessions_cancels_links_and_other_requests(
    app: Application,
) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let ana_first = support::passkey(&ana, Some("Old laptop"), "ana-old-1").await?;
    let mut phone = support::passkey(&ana, Some("Old phone"), "ana-old-2").await?;
    update!(phone {
        last_used_at: phone.created_at
    })
    .await?;
    let marta_key = support::passkey(&marta, Some("Marta laptop"), "marta-key").await?;

    let ana_old_session = support::sign_in(&app, &ana).await;
    let marta_session = support::sign_in(&app, &marta).await;

    let ana_pairing_token =
        support::pairing_link(&app, &ana_old_session, &support::confirmed(&ana, &ana_first).await?).await;
    let marta_pairing_token =
        support::pairing_link(&app, &marta_session, &support::confirmed(&marta, &marta_key).await?).await;

    let first_req = recovery::request().await?;
    let second_req = recovery::request().await?;
    let marta_req = recovery::request().await?;

    assert!(matches!(
        recovery::approve("ana@acme.example", &first_req.reference).await?,
        Approval::Approved
    ));
    assert!(matches!(
        recovery::approve("ana@acme.example", &second_req.reference).await?,
        Approval::Approved
    ));
    assert!(matches!(
        recovery::approve("marta@acme.example", &marta_req.reference).await?,
        Approval::Approved
    ));

    let first_grant = grant_by_reference(&first_req.reference).await?;
    let second_grant = grant_by_reference(&second_req.reference).await?;
    let new_credential = support::credential();

    let completed = recovery::complete(
        &first_req.secret,
        "recovering-browser",
        &recovery_account(first_grant.id, &ana),
        &new_credential,
    )
    .await?;

    assert!(matches!(completed, Completion::Recovered { .. }));
    assert_eq!(support::events(&ana, SecurityEventKind::SignedIn).await?.len(), 1);

    let replay = recovery::complete(
        &first_req.secret,
        "recovering-browser",
        &recovery_account(first_grant.id, &ana),
        &new_credential,
    )
    .await?;
    assert!(matches!(replay, Completion::Gone));

    let second = recovery::complete(
        &second_req.secret,
        "recovering-browser",
        &recovery_account(second_grant.id, &ana),
        &new_credential,
    )
    .await?;
    assert!(matches!(second, Completion::Gone));

    let ana_passkeys = Passkey::query()
        .filter(Passkey::person_id.eq(ana.member_id))
        .get()
        .await?;
    assert_eq!(ana_passkeys.len(), 1);
    assert_eq!(ana_passkeys[0].credential_id, new_credential.cred_id().to_vec());
    assert_eq!(ana_passkeys[0].name, None);

    app.get("/account")
        .with_cookies_from(&ana_old_session)
        .await
        .assert_redirect_to("/sign-in");

    app.get("/pair/status")
        .header(PAIRING_HEADER, &ana_pairing_token)
        .await
        .assert_not_found();

    assert!(recovery::status(Some(&second_req.secret)).await?.is_none());

    let recovered_events = support::events(&ana, SecurityEventKind::AccountRecovered).await?;
    assert_eq!(recovered_events.len(), 1);
    assert_eq!(recovered_events[0].actor, SecurityActor::Console);
    assert_eq!(recovered_events[0].actor_id, None);
    assert_eq!(
        recovered_events[0].detail,
        Some(json!({
            "passkey": ana_passkeys[0].id,
            "replaced": [
                {
                    "passkey": ana_first.id,
                    "name": "Old laptop",
                    "created_at": ana_first.created_at,
                    "last_used_at": null,
                },
                {
                    "passkey": phone.id,
                    "name": "Old phone",
                    "created_at": phone.created_at,
                    "last_used_at": phone.last_used_at,
                }
            ]
        }))
    );

    let cancelled_links = support::events(&ana, SecurityEventKind::PairingLinkCancelled).await?;
    assert_eq!(cancelled_links.len(), 1);
    assert_eq!(cancelled_links[0].actor, SecurityActor::Console);
    assert_eq!(cancelled_links[0].actor_id, None);

    app.get("/account").with_cookies_from(&marta_session).await.assert_ok();
    app.get("/pair/status")
        .header(PAIRING_HEADER, &marta_pairing_token)
        .await
        .assert_ok();
    assert!(recovery::status(Some(&marta_req.secret)).await?.is_some());
    assert_eq!(
        Passkey::query()
            .filter(Passkey::person_id.eq(marta.member_id))
            .count()
            .await?,
        1
    );

    Ok(())
}

#[laravel::test]
async fn a_wrong_secret_or_removed_person_cannot_finish_recovery(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    support::passkey(&marta, Some("Laptop"), "marta-laptop").await?;

    let req = recovery::request().await?;
    assert!(matches!(
        recovery::approve("marta@acme.example", &req.reference).await?,
        Approval::Approved
    ));
    let grant = grant_by_reference(&req.reference).await?;

    let wrong = recovery::complete(
        "guessed-secret",
        "recovering-browser",
        &recovery_account(grant.id, &marta),
        &support::credential(),
    )
    .await?;
    assert!(matches!(wrong, Completion::Gone));
    assert_eq!(
        Passkey::query()
            .filter(Passkey::person_id.eq(marta.member_id))
            .count()
            .await?,
        1
    );

    app.delete(format!("/people/{}", marta.member_id))
        .with_cookies_from(&support::sign_in(&app, &ana).await)
        .await
        .assert_no_content();

    assert!(recovery::status(Some(&req.secret)).await?.is_none());
    let removed = recovery::complete(
        &req.secret,
        "recovering-browser",
        &recovery_account(grant.id, &marta),
        &support::credential(),
    )
    .await?;
    assert!(matches!(removed, Completion::Gone));

    Ok(())
}

#[laravel::test]
async fn a_duplicate_passkey_from_another_person_rolls_back_recovery(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    support::passkey(&ana, Some("Ana laptop"), "ana-laptop").await?;
    let credential_id = base64::Engine::decode(
        &base64::engine::general_purpose::URL_SAFE_NO_PAD,
        registration()["rawId"].as_str().unwrap(),
    )?;
    support::passkey(&marta, Some("Marta laptop"), credential_id).await?;

    let req = recovery::request().await?;
    recovery::approve("ana@acme.example", &req.reference).await?;
    let grant = grant_by_reference(&req.reference).await?;

    let refused = finish(&app, &req).await;
    refused.assert_status(422);
    app.get("/account")
        .with_cookies_from(&refused)
        .await
        .assert_redirect_to("/sign-in");
    let unchanged = app::models::Person::active(ana.member_id).await?.unwrap();
    assert_eq!(unchanged.sessions_ended_at, ana.sessions_ended_at);
    assert_eq!(unchanged.kept_session, ana.kept_session);
    app.assert_database_has("passkeys", json!({"person_id": ana.member_id, "name": "Ana laptop"}))
        .await;
    assert_eq!(
        Passkey::query()
            .filter(Passkey::person_id.eq(ana.member_id))
            .count()
            .await?,
        1
    );
    assert!(recovery::status(Some(&req.secret)).await?.is_some());
    assert!(
        support::events(&ana, SecurityEventKind::AccountRecovered)
            .await?
            .is_empty()
    );
    app.assert_database_has(
        "enrolment_grants",
        json!({ "id": grant.id, "kind": GrantKind::Recovery }),
    )
    .await;

    Ok(())
}

#[laravel::test]
async fn a_person_sees_their_own_security_history_on_account(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", true).await?;
    support::passkey(&ana, Some("Work laptop"), "ana-laptop").await?;

    SecurityEvent::by_console(ana.member_id, SecurityEventKind::AccountCreated).await?;
    SecurityEvent::by_person(
        ana.member_id,
        SecurityEventKind::AdminGranted,
        marta.member_id,
        app::models::Client::Web,
    )
    .await?;
    SecurityEvent::by_person_about(
        ana.member_id,
        SecurityEventKind::PasskeyAdded,
        ana.member_id,
        app::models::Client::Web,
        json!({ "passkey": 99, "name": "Work laptop", "through": "account" }),
    )
    .await?;
    SecurityEvent::by_console_about(
        ana.member_id,
        SecurityEventKind::AccountRecovered,
        json!({ "passkey": 100 }),
    )
    .await?;
    SecurityEvent::by_person_about(
        marta.member_id,
        SecurityEventKind::PasskeyAdded,
        marta.member_id,
        app::models::Client::Web,
        json!({ "passkey": 101, "name": "Marta secret phone", "through": "account" }),
    )
    .await?;

    let response = app
        .get("/account")
        .with_cookies_from(&support::sign_in(&app, &ana).await)
        .await;

    response
        .assert_ok()
        .assert_inertia()
        .component("Account")
        .has_count("history", 4)
        .equals("history.0.kind", "account_recovered")
        .equals("history.0.actor", "console")
        .equals("history.0.actor_name", json!(null))
        .equals("history.1.kind", "passkey_added")
        .equals("history.1.subject", "Work laptop")
        .equals("history.2.kind", "admin_granted")
        .equals("history.2.actor_name", "Marta Ruiz")
        .equals("history.3.kind", "account_created")
        .equals("history.3.actor", "console")
        .missing("history.0.detail");
    response.assert_dont_see("Marta secret phone");

    Ok(())
}

#[laravel::test]
async fn fresh_recovery_requests_are_rate_limited(app: Application) -> laravel::Result<()> {
    support::community().await?;

    for _ in 0..5 {
        app.post("/recover/requests").json(json!({})).await.assert_ok();
    }
    app.post("/recover/requests").json(json!({})).await.assert_status(429);
    app.post("/recover/requests")
        .with_ip([203, 0, 113, 9])
        .json(json!({}))
        .await
        .assert_ok();

    Ok(())
}

#[laravel::test]
async fn an_ipv6_network_shares_its_recovery_requests(app: Application) -> laravel::Result<()> {
    support::community().await?;
    let attempt = |address: [u16; 8]| app.post("/recover/requests").with_ip(address).json(json!({}));

    for host in 1..=5 {
        attempt(support::address_on_one_ipv6_network(host)).await.assert_ok();
    }
    attempt(support::address_on_one_ipv6_network(6))
        .await
        .assert_status(429);
    attempt(support::NEIGHBOURING_IPV6_NETWORK).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_setup_reference_cannot_be_approved_as_recovery(_app: Application) -> laravel::Result<()> {
    let setup_req = app::actions::setup::request().await?;
    support::community().await?;

    assert!(matches!(
        recovery::approve("ana@acme.example", &setup_req.reference).await?,
        Approval::RequestNotFound
    ));

    Ok(())
}

#[laravel::test]
async fn expired_recovery_requests_are_pruned_when_a_new_one_starts(app: Application) -> laravel::Result<()> {
    support::community().await?;

    recovery::request().await?;
    app.assert_database_count("enrolment_grants", 1).await;

    app.travel((recovery::GRANT_MINUTES + 1).minutes());
    let fresh = recovery::request().await?;
    app.assert_database_count("enrolment_grants", 1).await;
    app.assert_database_has("enrolment_grants", json!({ "reference": fresh.reference }))
        .await;

    Ok(())
}

#[laravel::test]
async fn a_recovered_session_stays_alive_in_the_same_second_that_old_sessions_end(
    app: Application,
) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::passkey(&ana, Some("Old laptop"), "ana-old").await?;
    app.freeze_second();

    let old_session = support::sign_in(&app, &ana).await;
    let req = recovery::request().await?;
    recovery::approve("ana@acme.example", &req.reference).await?;
    let response = finish(&app, &req).await;
    response
        .assert_no_content()
        .assert_cookie_present(app::actions::sessions::SIGNED_IN_COOKIE)
        .assert_cookie_expired(recovery::COOKIE);
    app.get("/account")
        .with_cookies_from(&response)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("person.email", ana.email)
        .equals("history.0.kind", "signed_in")
        .equals("history.1.kind", "account_recovered");
    app.get("/account")
        .with_cookies_from(&old_session)
        .await
        .assert_redirect_to("/sign-in");

    Ok(())
}

fn registration() -> serde_json::Value {
    serde_json::from_str(include_str!("fixtures/registration.json")).unwrap()
}

async fn finish(app: &Application, request: &recovery::NewRequest) -> TestResponse {
    let options = app
        .post("/recover/passkey-options")
        .header("x-ground-reference", &request.reference)
        .cookie(recovery::COOKIE, &request.secret)
        .await;
    options.assert_ok();
    let client = json!({
        "type": "webauthn.create",
        "challenge": options.json()["publicKey"]["challenge"],
        "origin": laravel::config().app.url.trim_end_matches('/'),
        "crossOrigin": false,
    });
    let mut response = registration();
    response["response"]["clientDataJSON"] = json!(support::base64_url(client.to_string().as_bytes()));
    app.post("/recover")
        .cookie(recovery::COOKIE, &request.secret)
        .with_cookies_from(&options)
        .json(response)
        .await
}

#[laravel::test]
async fn cancelling_only_ends_the_request_shown_in_this_browser(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let session = support::sign_in(&app, &ana).await;
    let waiting = recovery::request().await?;
    let approved = recovery::request().await?;
    recovery::approve(&ana.email, &approved.reference).await?;
    let cancel = |reference: &str| {
        app.delete(format!("/recover/requests/{reference}"))
            .header("accept", "application/json")
    };
    app.post("/recover/passkey-options")
        .header("x-ground-reference", &waiting.reference)
        .cookie(recovery::COOKIE, &approved.secret)
        .await
        .assert_not_found();
    cancel(&waiting.reference).await.assert_not_found();
    cancel(&waiting.reference)
        .cookie(recovery::COOKIE, &approved.secret)
        .await
        .assert_ok()
        .assert_cookie_missing(recovery::COOKIE)
        .assert_json_path("reference", &approved.reference)
        .assert_json_path("state", "approved");
    for request in [waiting, approved] {
        cancel(&request.reference)
            .cookie(recovery::COOKIE, &request.secret)
            .await
            .assert_no_content()
            .assert_cookie_expired(recovery::COOKIE);
        assert!(recovery::status(Some(&request.secret)).await?.is_none());
        assert!(matches!(
            recovery::approve(&ana.email, &request.reference).await?,
            Approval::RequestNotFound
        ));
    }
    app.get("/account").with_cookies_from(&session).await.assert_ok();
    assert!(
        support::events(&ana, SecurityEventKind::AccountRecovered)
            .await?
            .is_empty()
    );
    Ok(())
}
