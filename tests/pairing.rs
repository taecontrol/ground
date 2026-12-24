mod support;

use app::actions::pairing::{self, Redemption};
use app::actions::passkeys::PasskeyRefused;
use app::models::{PairingLink, Passkey, Person, SecurityEventKind};
use app::services::Pairing;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

const HEADER: &str = "x-ground-pairing";

struct Linked {
    ana: Person,
    session: TestResponse,
    token: String,
    link: PairingLink,
}

async fn linked(app: &Application) -> laravel::Result<Linked> {
    let ana = support::community().await?;
    let first = support::passkey(&ana, None, "first").await?;
    let session = support::sign_in(app, &ana).await;
    let token = support::pairing_link(app, &session, &support::confirmed(&ana, &first).await?).await;
    let link = PairingLink::query().first().await?.expect("the link is stored");

    Ok(Linked {
        ana,
        session,
        token,
        link,
    })
}

async fn redeem(token: &str, link: i64) -> laravel::Result<Redemption> {
    pairing::redeem(token, &Pairing { link_id: link }, &support::credential()).await
}

#[laravel::test]
async fn a_pairing_link_lasts_fifteen_minutes_and_spends_the_confirmation(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let first = support::passkey(&ana, None, "first").await?;
    let session = support::sign_in(&app, &ana).await;
    let confirmed = support::confirmed(&ana, &first).await?;
    app.freeze_second();
    let create = || {
        app.post("/account/pairing-links")
            .json(json!({ "name": "Phone" }))
            .with_cookies_from(&session)
            .with_session(confirmed.clone())
    };

    let created = create().await;
    created.assert_ok();
    let expires = (laravel::now().timestamp() + 15.minutes()).to_string();
    assert_eq!(created.json()["expires_at"], json!(expires));
    let address = format!("{}/pair#", laravel::config().app.url.trim_end_matches('/'));
    assert!(
        created.json()["url"]
            .as_str()
            .is_some_and(|url| url.starts_with(&address))
    );
    create().await.assert_forbidden();

    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("link.name", "Phone")
        .equals("link.expires_at", expires.as_str())
        .missing("link.token_digest");
    app.assert_database_count("pairing_links", 1).await;
    let created = support::events(&ana, SecurityEventKind::PairingLinkCreated).await?;
    assert_eq!(created.len(), 1);
    assert_eq!(created[0].actor_id, Some(ana.member_id));

    Ok(())
}

#[laravel::test]
async fn the_new_device_sees_whose_passkey_it_creates(app: Application) -> laravel::Result<()> {
    let Linked {
        ana, session, token, ..
    } = linked(&app).await?;

    app.get("/pair").await.assert_inertia().component("Pair");
    app.get("/pair")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .component("Pair");
    app.get("/pair/status")
        .header(HEADER, &token)
        .await
        .assert_ok()
        .assert_exact_json(json!({ "passkey": "Phone", "name": "Ana Morales", "email": "ana@acme.example" }));
    app.get("/pair/status").await.assert_not_found();
    app.get("/pair/status")
        .header(HEADER, "not-the-link")
        .await
        .assert_not_found();

    let options = app.post("/pair/passkey-options").header(HEADER, &token).await;
    options.assert_ok();
    assert_eq!(
        options.json()["publicKey"]["user"]["id"],
        json!(support::base64_url(ana.webauthn_user_handle.as_bytes()))
    );
    assert_eq!(
        options.json()["publicKey"]["excludeCredentials"][0]["id"],
        json!(support::base64_url(b"first"))
    );
    app.post("/pair/passkey-options").await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn an_ipv6_network_shares_its_tries_on_one_pairing_link(app: Application) -> laravel::Result<()> {
    let Linked { token, .. } = linked(&app).await?;
    let attempt = |address: [u16; 8]| {
        app.post("/pair/passkey-options")
            .with_ip(address)
            .header(HEADER, &token)
    };

    for host in 1..=10 {
        attempt(support::address_on_one_ipv6_network(host)).await.assert_ok();
    }
    attempt(support::address_on_one_ipv6_network(11))
        .await
        .assert_status(429);
    attempt(support::NEIGHBOURING_IPV6_NETWORK).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_pairing_link_creates_one_passkey_and_then_stops_working(app: Application) -> laravel::Result<()> {
    let Linked { ana, token, link, .. } = linked(&app).await?;

    let paired = redeem(&token, link.id).await?;
    let again = redeem(&token, link.id).await?;

    assert!(matches!(paired, Redemption::Paired { ref person, .. } if person.member_id == ana.member_id));
    assert!(matches!(again, Redemption::Gone));
    app.assert_database_has("passkeys", json!({ "person_id": ana.member_id, "name": "Phone" }))
        .await;
    app.assert_database_count("passkeys", 2).await;
    app.assert_database_count("pairing_links", 0).await;
    app.get("/pair/status").header(HEADER, &token).await.assert_not_found();
    let added = support::events(&ana, SecurityEventKind::PasskeyAdded).await?;
    assert_eq!(added.len(), 1);
    assert_eq!(added[0].actor_id, Some(ana.member_id));
    assert_eq!(
        added[0].detail.as_ref().map(|detail| &detail["through"]),
        Some(&json!("pairing_link"))
    );
    assert!(
        support::events(&ana, SecurityEventKind::PairingLinkCancelled)
            .await?
            .is_empty()
    );

    Ok(())
}

#[laravel::test]
async fn a_pairing_link_stops_working_after_fifteen_minutes(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let Linked {
        session, token, link, ..
    } = linked(&app).await?;

    app.travel(15.minutes());

    app.get("/pair/status").header(HEADER, &token).await.assert_not_found();
    app.post("/pair/passkey-options")
        .header(HEADER, &token)
        .await
        .assert_not_found();
    app.post("/pair").header(HEADER, &token).await.assert_not_found();
    assert!(matches!(redeem(&token, link.id).await?, Redemption::Gone));
    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("link", json!(null));
    app.assert_database_count("passkeys", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_new_pairing_link_cancels_the_earlier_one(app: Application) -> laravel::Result<()> {
    let Linked {
        ana, session, token, ..
    } = linked(&app).await?;
    let first = Passkey::query().first().await?.expect("the first passkey");

    let newer = support::pairing_link(&app, &session, &support::confirmed(&ana, &first).await?).await;

    app.get("/pair/status").header(HEADER, &token).await.assert_not_found();
    app.get("/pair/status").header(HEADER, &newer).await.assert_ok();
    app.assert_database_count("pairing_links", 1).await;
    assert_eq!(
        support::events(&ana, SecurityEventKind::PairingLinkCancelled)
            .await?
            .len(),
        1
    );

    Ok(())
}

#[laravel::test]
async fn a_person_cancels_only_their_own_pairing_link(app: Application) -> laravel::Result<()> {
    let Linked {
        ana,
        session,
        token,
        link,
    } = linked(&app).await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let hers = support::sign_in(&app, &marta).await;

    app.delete(format!("/account/pairing-links/{}", link.id))
        .with_cookies_from(&hers)
        .await
        .assert_not_found();
    app.delete(format!("/account/pairing-links/{}", link.id))
        .await
        .assert_redirect_to("/sign-in");
    app.get("/pair/status").header(HEADER, &token).await.assert_ok();

    app.delete(format!("/account/pairing-links/{}", link.id))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    app.get("/pair/status").header(HEADER, &token).await.assert_not_found();
    assert!(matches!(redeem(&token, link.id).await?, Redemption::Gone));
    let cancelled = support::events(&ana, SecurityEventKind::PairingLinkCancelled).await?;
    assert_eq!(cancelled.len(), 1);
    assert_eq!(
        cancelled[0].detail,
        Some(json!({ "pairing_link": link.id, "name": "Phone" }))
    );

    Ok(())
}

#[laravel::test]
async fn a_pairing_link_dies_with_the_membership(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let first = support::passkey(&marta, None, "first").await?;
    let session = support::sign_in(&app, &marta).await;
    let token = support::pairing_link(&app, &session, &support::confirmed(&marta, &first).await?).await;
    let link = PairingLink::query().first().await?.expect("the link is stored");

    app.delete(format!("/people/{}", marta.member_id))
        .with_cookies_from(&support::sign_in(&app, &ana).await)
        .await
        .assert_no_content();

    app.get("/pair/status").header(HEADER, &token).await.assert_not_found();
    assert!(matches!(redeem(&token, link.id).await?, Redemption::Gone));
    app.assert_database_count("pairing_links", 0).await;
    app.assert_database_count("passkeys", 1).await;
    let cancelled = support::events(&marta, SecurityEventKind::PairingLinkCancelled).await?;
    assert_eq!(cancelled.len(), 1);
    assert_eq!(cancelled[0].actor_id, Some(ana.member_id));

    Ok(())
}

#[laravel::test]
async fn a_pairing_link_only_answers_to_its_own_secret(app: Application) -> laravel::Result<()> {
    let Linked { token, link, .. } = linked(&app).await?;

    assert!(matches!(redeem("not-the-link", link.id).await?, Redemption::Gone));
    assert!(matches!(redeem(&token, link.id + 1).await?, Redemption::Gone));
    app.post("/pair").await.assert_not_found();
    app.post("/pair")
        .header(HEADER, &token)
        .json(json!({ "id": "not a passkey" }))
        .await
        .assert_status(422);

    app.assert_database_count("pairing_links", 1).await;
    app.assert_database_count("passkeys", 1).await;
    app.get("/pair/status").header(HEADER, &token).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_passkey_that_already_exists_leaves_the_pairing_link_pending(app: Application) -> laravel::Result<()> {
    let Linked { ana, token, link, .. } = linked(&app).await?;
    let first = Passkey::query().first().await?.expect("the first passkey");

    let refused = pairing::redeem(&token, &Pairing { link_id: link.id }, &first.credential.0).await;

    assert!(refused.is_err_and(|error| error.downcast_ref::<PasskeyRefused>().is_some()));
    app.assert_database_count("passkeys", 1).await;
    app.get("/pair/status").header(HEADER, &token).await.assert_ok();
    assert!(support::events(&ana, SecurityEventKind::PasskeyAdded).await?.is_empty());

    Ok(())
}
