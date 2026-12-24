mod support;

use app::actions::invites::{self, Redemption};
use app::models::{Invite, Passkey, Person};
use laravel::model::update;
use laravel::testing::prelude::*;

const HEADER: &str = "x-ground-invite";

#[laravel::test]
async fn an_admin_creates_a_link_that_ground_shows_once(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    app.freeze_second();

    let created = app.post("/invites").with_cookies_from(&session).await;
    created.assert_ok();
    let url = created.json()["url"].as_str().unwrap().to_owned();
    let (page, token) = url.split_once('#').unwrap();
    let expires = laravel::now().timestamp() + (7 * 24).hours();

    assert_eq!(
        page,
        format!("{}/invite", laravel::config().app.url.trim_end_matches('/'))
    );
    assert_eq!(created.json()["expires_at"], json!(expires));
    let invite = support::pending(token).await?.unwrap();
    assert_eq!(invite.created_by, admin.member_id);
    assert_eq!(invite.expires_at, expires);

    let listed = app.get("/people").with_cookies_from(&session).await;
    listed
        .assert_inertia()
        .equals("listing.links.0.id", invite.id)
        .equals("listing.links.0.created_by", "Ana Morales")
        .missing("listing.links.0.url")
        .missing("listing.links.0.token");
    listed.assert_dont_see(token);

    Ok(())
}

#[laravel::test]
async fn only_an_admin_creates_or_revokes_links(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let member = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let token = support::link(&app, &support::sign_in(&app, &admin).await).await;
    let invite = support::pending(&token).await?.unwrap();
    let session = support::sign_in(&app, &member).await;

    app.post("/invites")
        .with_cookies_from(&session)
        .await
        .assert_forbidden();
    app.delete(format!("/invites/{}", invite.id))
        .with_cookies_from(&session)
        .await
        .assert_forbidden();
    app.delete("/invites/999")
        .with_cookies_from(&session)
        .await
        .assert_forbidden();

    app.assert_database_count("invites", 1).await;
    assert!(support::pending(&token).await?.is_some());

    Ok(())
}

#[laravel::test]
async fn opening_a_link_does_not_use_it(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let token = support::link(&app, &support::sign_in(&app, &admin).await).await;

    app.get("/invite").await.assert_inertia().component("Join");
    for _ in 0..3 {
        app.get("/invite/status")
            .header(HEADER, &token)
            .await
            .assert_no_content();
    }

    assert!(support::pending(&token).await?.is_some());
    app.assert_database_count("people", 1).await;

    Ok(())
}

#[laravel::test]
async fn an_unknown_expired_used_or_revoked_link_gets_one_answer(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;

    let revoked = support::link(&app, &session).await;
    let id = support::pending(&revoked).await?.unwrap().id;
    app.delete(format!("/invites/{id}"))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    let used = support::link(&app, &session).await;
    let account = support::account(&used, "Marta Ruiz", "marta@acme.example").await?;
    assert!(matches!(
        invites::redeem(&used, &account, &support::credential()).await?,
        Redemption::Joined(_)
    ));

    let expired = support::link(&app, &session).await;
    let mut invite = support::pending(&expired).await?.unwrap();
    update!(invite {
        expires_at: laravel::now() - 1.minutes()
    })
    .await?;

    let answers = async |token: &str| {
        let status = app.get("/invite/status").header(HEADER, token).await;
        let options = app
            .post("/invite/passkey-options")
            .header(HEADER, token)
            .json(json!({ "name": "", "email": "ana@acme.example" }))
            .await;
        let finish = app.post("/invite").header(HEADER, token).json(json!({})).await;
        for answer in [&status, &options, &finish] {
            answer.assert_not_found();
        }

        [status.text(), options.text(), finish.text()]
    };
    let unknown = answers("nobody-made-this").await;

    for token in [revoked.as_str(), used.as_str(), expired.as_str()] {
        assert_eq!(answers(token).await, unknown);
    }
    app.get("/invite/status").await.assert_not_found();
    app.post("/invite").json(json!({})).await.assert_not_found();
    app.assert_database_count("webauthn_ceremonies", 0).await;

    Ok(())
}

#[laravel::test]
async fn a_live_link_refuses_the_email_of_a_current_person(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let token = support::link(&app, &support::sign_in(&app, &admin).await).await;

    app.post("/invite/passkey-options")
        .header(HEADER, &token)
        .json(json!({ "name": "Someone Else", "email": "ANA@acme.example" }))
        .await
        .assert_status(409);
    app.post("/invite/passkey-options")
        .header(HEADER, &token)
        .json(json!({ "name": "", "email": "not an address" }))
        .await
        .assert_status(422)
        .assert_json_structure(json!({ "errors": ["name", "email"] }));
    app.assert_database_count("webauthn_ceremonies", 0).await;

    app.post("/invite/passkey-options")
        .header(HEADER, &token)
        .json(json!({ "name": "Marta Ruiz", "email": "marta@acme.example" }))
        .await
        .assert_ok()
        .assert_json_structure(json!({ "publicKey": ["challenge", "user"] }));
    app.assert_database_has("webauthn_ceremonies", json!({ "purpose": "invite" }))
        .await;
    assert!(support::pending(&token).await?.is_some());

    Ok(())
}

#[laravel::test]
async fn each_address_can_try_only_so_many_accounts_on_one_link(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    let token = support::link(&app, &session).await;
    let attempt = |link: &str| {
        app.post("/invite/passkey-options")
            .header(HEADER, link)
            .json(json!({ "name": "Someone", "email": "ana@acme.example" }))
    };

    for _ in 0..10 {
        attempt(&token).await.assert_status(409);
    }
    attempt(&token).await.assert_status(429);
    attempt(&token).with_ip([203, 0, 113, 7]).await.assert_status(409);
    let other = support::link(&app, &session).await;
    attempt(&other).await.assert_status(409);

    Ok(())
}

#[laravel::test]
async fn an_ipv6_network_shares_its_tries_on_one_link(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    let token = support::link(&app, &session).await;
    let attempt = |address: [u16; 8]| {
        app.post("/invite/passkey-options")
            .with_ip(address)
            .header(HEADER, &token)
            .json(json!({ "name": "Someone", "email": "ana@acme.example" }))
    };

    for host in 1..=10 {
        attempt(support::address_on_one_ipv6_network(host))
            .await
            .assert_status(409);
    }
    attempt(support::address_on_one_ipv6_network(11))
        .await
        .assert_status(429);
    attempt(support::NEIGHBOURING_IPV6_NETWORK).await.assert_status(409);

    Ok(())
}

#[laravel::test]
async fn joining_creates_a_person_who_is_not_an_admin_and_uses_the_link(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let token = support::link(&app, &support::sign_in(&app, &admin).await).await;
    let account = support::account(&token, "Marta Ruiz", "marta@acme.example").await?;

    let Redemption::Joined(marta) = invites::redeem(&token, &account, &support::credential()).await? else {
        panic!("the link was live");
    };
    let again = support::account_for(account.invite_id, "Marta Ruiz", "other@acme.example");

    assert!(!marta.is_admin);
    assert_eq!(marta.webauthn_user_handle, account.user_handle);
    assert!(matches!(
        invites::redeem(&token, &again, &support::credential()).await?,
        Redemption::Gone
    ));
    assert!(support::pending(&token).await?.is_none());
    app.assert_database_count("people", 2).await;
    app.assert_database_has(
        "invites",
        json!({ "id": account.invite_id, "used_by": marta.member_id }),
    )
    .await;
    app.assert_database_has(
        "security_events",
        json!({ "person_id": marta.member_id, "kind": "account_created", "actor_id": marta.member_id, "client": "web" }),
    )
    .await;

    Ok(())
}

#[laravel::test]
async fn a_passkey_made_for_one_link_cannot_finish_another(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    let first = support::link(&app, &session).await;
    let second = support::link(&app, &session).await;
    let for_second = support::account(&second, "Marta Ruiz", "marta@acme.example").await?;

    assert!(matches!(
        invites::redeem(&first, &for_second, &support::credential()).await?,
        Redemption::Gone
    ));
    assert!(support::pending(&first).await?.is_some());
    assert!(support::pending(&second).await?.is_some());
    app.assert_database_count("people", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_link_stops_working_seven_days_after_it_was_made(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    app.freeze_second();
    let session = support::sign_in(&app, &admin).await;
    let token = support::link(&app, &session).await;
    let account = support::account(&token, "Marta Ruiz", "marta@acme.example").await?;

    app.travel((7 * 24 * 60 - 1).minutes());
    app.get("/invite/status")
        .header(HEADER, &token)
        .await
        .assert_no_content();
    app.travel(1.minutes());
    app.get("/invite/status")
        .header(HEADER, &token)
        .await
        .assert_not_found();

    app.get("/people")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .has_count("listing.links", 0);
    app.delete(format!("/invites/{}", account.invite_id))
        .with_cookies_from(&session)
        .await
        .assert_not_found();
    assert!(matches!(
        invites::redeem(&token, &account, &support::credential()).await?,
        Redemption::Gone
    ));
    app.assert_database_count("people", 1).await;

    Ok(())
}

#[laravel::test]
async fn redeeming_a_link_rechecks_the_email_without_regard_to_case(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    let taken = support::link(&app, &session).await;
    let account = support::account(&taken, "Ana Again", "Ana@Acme.Example").await?;

    assert!(matches!(
        invites::redeem(&taken, &account, &support::credential()).await?,
        Redemption::EmailTaken
    ));
    assert!(support::pending(&taken).await?.is_some());
    app.assert_database_count("people", 1).await;
    app.assert_database_count("members", 1).await;
    app.assert_database_count("passkeys", 0).await;

    Ok(())
}

#[laravel::test]
async fn a_passkey_that_already_belongs_to_someone_does_not_join(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    let first = support::link(&app, &session).await;
    let second = support::link(&app, &session).await;
    let marta = support::account(&first, "Marta Ruiz", "marta@acme.example").await?;
    let bruno = support::account(&second, "Bruno Paz", "bruno@acme.example").await?;

    assert!(matches!(
        invites::redeem(&first, &marta, &support::credential()).await?,
        Redemption::Joined(_)
    ));
    assert!(matches!(
        invites::redeem(&second, &bruno, &support::credential()).await?,
        Redemption::PasskeyRefused
    ));
    assert!(support::pending(&second).await?.is_some());
    app.assert_database_count("people", 2).await;
    app.assert_database_count("passkeys", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_former_members_email_joins_as_a_new_person(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let former = support::person("Marta Ruiz", "marta@acme.example", true).await?;
    let session = support::sign_in(&app, &admin).await;
    app.delete(format!("/people/{}", former.member_id))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    let token = support::link(&app, &session).await;
    let account = support::account(&token, "Marta Ruiz", "marta@acme.example").await?;
    let Redemption::Joined(returned) = invites::redeem(&token, &account, &support::credential()).await? else {
        panic!("a former member's email is free");
    };

    assert_ne!(returned.member_id, former.member_id);
    assert!(!returned.is_admin);
    assert!(Person::active(former.member_id).await?.is_none());
    assert_eq!(Passkey::query().count().await?, 1);
    assert_eq!(Invite::query().count().await?, 1);

    Ok(())
}

#[laravel::test]
async fn revoking_a_link_ends_it_and_records_who_did(app: Application) -> laravel::Result<()> {
    let admin = support::community().await?;
    let session = support::sign_in(&app, &admin).await;
    let token = support::link(&app, &session).await;
    let invite = support::pending(&token).await?.unwrap();

    app.delete(format!("/invites/{}", invite.id))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    app.get("/invite/status")
        .header(HEADER, &token)
        .await
        .assert_not_found();
    app.assert_database_has(
        "invites",
        json!({ "id": invite.id, "revoked_by": admin.member_id, "revoked_through": "web" }),
    )
    .await;
    app.get("/people")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .has_count("listing.links", 0);
    app.delete(format!("/invites/{}", invite.id))
        .with_cookies_from(&session)
        .await
        .assert_not_found();
    app.delete("/invites/999")
        .with_cookies_from(&session)
        .await
        .assert_not_found();

    Ok(())
}
