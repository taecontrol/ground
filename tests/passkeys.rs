mod support;

use app::access::{self, Evidence, Refusal};
use app::actions::confirmations::Confirm;
use app::actions::passkeys::{AddPasskey, PasskeyRefused, RemovePasskey};
use app::actions::sessions::{self, Through};
use app::models::{Passkey, SecurityEventKind, WebauthnCeremony};
use app::services::Addition;
use laravel::db::{self, col};
use laravel::testing::prelude::*;
use laravel::time::Timestamp;

const HEADER: &str = "x-ground-pairing";

fn addition(person: i64) -> Addition {
    Addition {
        person_id: person,
        name: "Work laptop".into(),
    }
}

#[laravel::test]
async fn a_person_sees_only_their_own_passkeys(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    support::passkey(&ana, None, "first").await?;
    support::passkey(&ana, Some("Laptop"), "laptop").await?;
    support::passkey(&marta, Some("Marta's phone"), "phone").await?;

    let seen = app
        .get("/account")
        .with_cookies_from(&support::sign_in(&app, &ana).await)
        .await;
    seen.assert_inertia()
        .component("Account")
        .has_count("passkeys", 2)
        .equals("passkeys.0.name", json!(null))
        .equals("passkeys.1.name", "Laptop")
        .equals("passkeys.1.last_used_at", json!(null))
        .missing("passkeys.1.credential")
        .missing("passkeys.1.credential_id")
        .equals("link", json!(null));
    seen.assert_inertia()
        .reload_only(&["passkeys", "link", "history"])
        .await
        .has_count("passkeys", 2)
        .equals("link", json!(null))
        .has("history")
        .missing("standing");
    seen.assert_dont_see("Marta's phone");

    Ok(())
}

#[laravel::test]
async fn renaming_a_passkey_keeps_its_earlier_name_in_the_history(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let session = support::sign_in(&app, &ana).await;

    app.put(format!("/account/passkeys/{}", laptop.id))
        .json(json!({ "name": "  Work laptop  " }))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    app.assert_database_has("passkeys", json!({ "id": laptop.id, "name": "Work laptop" }))
        .await;
    let renamed = support::events(&ana, SecurityEventKind::PasskeyRenamed).await?;
    assert_eq!(renamed.len(), 1);
    assert_eq!(renamed[0].actor_id, Some(ana.member_id));
    assert_eq!(
        renamed[0].detail,
        Some(json!({ "passkey": laptop.id, "from": "Laptop", "to": "Work laptop" }))
    );

    Ok(())
}

#[laravel::test]
async fn a_passkey_name_has_one_to_sixty_characters(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let session = support::sign_in(&app, &ana).await;
    let rename = |name: String| {
        app.put(format!("/account/passkeys/{}", laptop.id))
            .json(json!({ "name": name }))
            .with_cookies_from(&session)
    };

    for invalid in ["   ".into(), "ñ".repeat(61)] {
        rename(invalid)
            .await
            .assert_status(422)
            .assert_json_structure(json!({ "errors": ["name"] }));
    }
    rename("ñ".into()).await.assert_no_content();
    rename("ñ".repeat(60)).await.assert_no_content();
    app.assert_database_has("passkeys", json!({ "id": laptop.id, "name": "ñ".repeat(60) }))
        .await;

    Ok(())
}

#[laravel::test]
async fn nobody_renames_or_removes_the_passkey_of_someone_else(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    support::passkey(&ana, None, "first").await?;
    support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let hers = support::passkey(&marta, Some("Phone"), "phone").await?;
    support::passkey(&marta, Some("Tablet"), "tablet").await?;
    let session = support::sign_in(&app, &ana).await;

    app.put(format!("/account/passkeys/{}", hers.id))
        .json(json!({ "name": "Mine now" }))
        .with_cookies_from(&session)
        .await
        .assert_not_found();
    app.delete(format!("/account/passkeys/{}", hers.id))
        .with_cookies_from(&session)
        .await
        .assert_not_found();
    app.put(format!("/account/passkeys/{}", hers.id))
        .json(json!({ "name": "Mine now" }))
        .await
        .assert_status(401);

    app.assert_database_has("passkeys", json!({ "id": hers.id, "name": "Phone" }))
        .await;
    app.assert_database_count("passkeys", 4).await;
    app.assert_database_count("security_events", 0).await;

    Ok(())
}

#[laravel::test]
async fn removing_a_passkey_ends_every_other_session_and_keeps_this_one(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::passkey(&ana, None, "first").await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let other = support::sign_in(&app, &ana).await;
    let here = support::sign_in(&app, &ana).await;

    app.delete(format!("/account/passkeys/{}", laptop.id))
        .with_cookies_from(&here)
        .await
        .assert_no_content();

    app.assert_database_missing("passkeys", json!({ "id": laptop.id }))
        .await;
    app.get("/account")
        .with_cookies_from(&here)
        .await
        .assert_ok()
        .assert_inertia()
        .has_count("passkeys", 1);
    app.get("/account")
        .with_cookies_from(&other)
        .await
        .assert_redirect_to("/sign-in");
    let removed = support::events(&ana, SecurityEventKind::PasskeyRemoved).await?;
    assert_eq!(removed.len(), 1);
    assert_eq!(
        removed[0].detail,
        Some(json!({
            "passkey": laptop.id,
            "name": "Laptop",
            "created_at": laptop.created_at,
            "last_used_at": null,
        }))
    );

    Ok(())
}

#[laravel::test]
async fn the_history_keeps_each_use_of_a_passkey_after_it_is_removed(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::passkey(&ana, None, "first").await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let session = support::sign_in(&app, &ana).await;
    let used = support::used(&laptop);

    let last_use = async || -> laravel::Result<Option<Timestamp>> {
        let stored = Passkey::query().filter(Passkey::id.eq(laptop.id)).first().await?;
        Ok(stored.and_then(|passkey| passkey.last_used_at))
    };

    assert!(sessions::admit(&ana, Through::Passkey(&used)).await?.is_some());
    let signed_in = support::events(&ana, SecurityEventKind::SignedIn).await?;
    assert_eq!(
        signed_in[0].detail,
        Some(json!({ "passkey": laptop.id, "used_before": null }))
    );
    let first_use = last_use().await?.expect("the sign-in used the passkey");

    app.travel(1.seconds());
    access::execute(support::evidence(&ana, None).await?, Confirm { result: used.result }).await?;
    let confirmed = support::events(&ana, SecurityEventKind::IdentityConfirmed).await?;
    assert_eq!(confirmed.len(), 1);
    assert_eq!(confirmed[0].actor_id, Some(ana.member_id));
    assert_eq!(
        confirmed[0].detail,
        Some(json!({ "passkey": laptop.id, "used_before": first_use }))
    );

    let last_used = last_use().await?.expect("the confirmation used the passkey");
    assert!(last_used > first_use);
    app.delete(format!("/account/passkeys/{}", laptop.id))
        .with_cookies_from(&session)
        .await
        .assert_no_content();
    let removed = support::events(&ana, SecurityEventKind::PasskeyRemoved).await?;
    assert_eq!(
        removed[0].detail.as_ref().map(|detail| &detail["last_used_at"]),
        Some(&json!(last_used))
    );

    Ok(())
}

#[laravel::test]
async fn a_passkey_name_holds_no_control_characters(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let session = support::sign_in(&app, &ana).await;
    let confirmed = support::confirmed(&ana, &laptop).await?;
    let named = json!({ "name": "Work\u{0}laptop" });

    app.put(format!("/account/passkeys/{}", laptop.id))
        .json(named.clone())
        .with_cookies_from(&session)
        .await
        .assert_status(422)
        .assert_json_structure(json!({ "errors": ["name"] }));
    for path in ["/account/passkeys/options", "/account/pairing-links"] {
        app.post(path)
            .json(named.clone())
            .with_cookies_from(&session)
            .with_session(confirmed.clone())
            .await
            .assert_status(422)
            .assert_json_structure(json!({ "errors": ["name"] }));
    }
    app.assert_database_has("passkeys", json!({ "id": laptop.id, "name": "Laptop" }))
        .await;
    app.assert_database_count("pairing_links", 0).await;

    Ok(())
}

#[laravel::test]
async fn a_session_is_over_unless_it_began_after_the_removal(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::passkey(&ana, None, "first").await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    support::sign_in(&app, &ana).await;
    let here = support::sign_in(&app, &ana).await;
    app.freeze_second();

    app.delete(format!("/account/passkeys/{}", laptop.id))
        .with_cookies_from(&here)
        .await
        .assert_no_content();

    let kept: String = db::table("people")
        .filter(col("member_id").eq(ana.member_id))
        .value("kept_session")
        .await?
        .expect("the removal kept one session");
    let other: String = db::table("sessions")
        .filter(col("user_id").eq(ana.member_id) & col("id").ne(kept.as_str()))
        .value("id")
        .await?
        .expect("the other session is still stored");
    let evidence = |session: String| Evidence::PersonSession {
        person: ana.member_id,
        session,
        started_at: Some(laravel::now().timestamp().as_second()),
        confirmation: None,
    };
    let refused = access::execute(evidence(other), RemovePasskey { passkey: 0 }).await;
    assert!(refused.is_err_and(|error| matches!(error.downcast_ref(), Some(Refusal::SignedOut))));
    let allowed = access::execute(evidence(kept), RemovePasskey { passkey: 0 }).await;
    assert!(allowed.is_err_and(|error| matches!(error.downcast_ref(), Some(Refusal::NotFound))));

    let in_the_same_second = support::sign_in(&app, &ana).await;
    app.get("/account")
        .with_cookies_from(&in_the_same_second)
        .await
        .assert_redirect_to("/sign-in");

    app.travel(1.seconds());
    let later = support::sign_in(&app, &ana).await;
    app.get("/account").with_cookies_from(&later).await.assert_ok();
    app.get("/account").with_cookies_from(&here).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_person_always_keeps_one_passkey(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let only = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let other = support::sign_in(&app, &ana).await;
    let here = support::sign_in(&app, &ana).await;

    app.delete(format!("/account/passkeys/{}", only.id))
        .with_cookies_from(&here)
        .await
        .assert_status(409);
    app.delete(format!("/account/passkeys/{}", only.id + 1))
        .with_cookies_from(&here)
        .await
        .assert_not_found();

    app.assert_database_count("passkeys", 1).await;
    app.get("/account").with_cookies_from(&other).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn removing_a_passkey_cancels_the_pending_pairing_link(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let first = support::passkey(&ana, None, "first").await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let session = support::sign_in(&app, &ana).await;
    let token = support::pairing_link(&app, &session, &support::confirmed(&ana, &first).await?).await;

    app.delete(format!("/account/passkeys/{}", laptop.id))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    app.get("/pair/status").header(HEADER, &token).await.assert_not_found();
    app.assert_database_count("pairing_links", 0).await;
    assert_eq!(
        support::events(&ana, SecurityEventKind::PairingLinkCancelled)
            .await?
            .len(),
        1
    );

    Ok(())
}

#[laravel::test]
async fn adding_a_passkey_needs_a_fresh_confirmation(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let first = support::passkey(&ana, None, "first").await?;
    let session = support::sign_in(&app, &ana).await;
    let begin = || {
        app.post("/account/passkeys/options")
            .json(json!({ "name": "Work laptop" }))
            .with_cookies_from(&session)
    };

    begin().await.assert_forbidden();
    app.post("/account/pairing-links")
        .json(json!({ "name": "Phone" }))
        .with_cookies_from(&session)
        .await
        .assert_forbidden();

    let confirmed = support::confirmed(&ana, &first).await?;
    let options = begin().with_session(confirmed.clone()).await;
    options.assert_ok();
    assert_eq!(
        options.json()["publicKey"]["user"]["id"],
        json!(support::base64_url(ana.webauthn_user_handle.as_bytes()))
    );
    assert_eq!(
        options.json()["publicKey"]["excludeCredentials"][0]["id"],
        json!(support::base64_url(b"first"))
    );

    app.travel(5.minutes());
    begin().with_session(confirmed).await.assert_forbidden();
    app.assert_database_count("pairing_links", 0).await;

    Ok(())
}

#[laravel::test]
async fn a_confirmation_adds_one_passkey_and_is_then_spent(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let first = support::passkey(&ana, None, "first").await?;
    support::sign_in(&app, &ana).await;
    let confirmed = support::confirmed(&ana, &first).await?;
    let add = || AddPasskey {
        credential: support::credential(),
        addition: addition(ana.member_id),
    };

    access::execute(support::evidence(&ana, Some(&confirmed)).await?, add()).await?;
    let again = access::execute(support::evidence(&ana, Some(&confirmed)).await?, add()).await;

    assert!(again.is_err_and(|error| matches!(error.downcast_ref(), Some(Refusal::Unconfirmed))));
    app.assert_database_has("passkeys", json!({ "person_id": ana.member_id, "name": "Work laptop" }))
        .await;
    app.assert_database_count("passkeys", 2).await;
    let added = support::events(&ana, SecurityEventKind::PasskeyAdded).await?;
    assert_eq!(added.len(), 1);
    assert_eq!(
        added[0].detail.as_ref().map(|detail| &detail["through"]),
        Some(&json!("account"))
    );

    Ok(())
}

#[laravel::test]
async fn a_confirmation_counts_only_for_its_person_while_its_passkey_exists(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let first = support::passkey(&ana, None, "first").await?;
    let hers = support::passkey(&marta, Some("Phone"), "phone").await?;
    support::sign_in(&app, &ana).await;
    let unconfirmed = |outcome: laravel::Result<()>| {
        outcome.is_err_and(|error| matches!(error.downcast_ref(), Some(Refusal::Unconfirmed)))
    };
    let add = |person: i64| AddPasskey {
        credential: support::credential(),
        addition: addition(person),
    };

    let of_marta = support::confirmed(&marta, &hers).await?;
    let borrowed = access::execute(support::evidence(&ana, Some(&of_marta)).await?, add(ana.member_id)).await;
    assert!(unconfirmed(borrowed));

    let confirmed = support::confirmed(&ana, &first).await?;
    let for_marta = access::execute(support::evidence(&ana, Some(&confirmed)).await?, add(marta.member_id)).await;
    assert!(for_marta.is_err_and(|error| matches!(error.downcast_ref(), Some(Refusal::NotFound))));
    app.assert_database_count("webauthn_ceremonies", 2).await;

    let second = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    Passkey::query().filter(Passkey::id.eq(first.id)).delete().await?;
    let orphaned = access::execute(support::evidence(&ana, Some(&confirmed)).await?, add(ana.member_id)).await;
    assert!(unconfirmed(orphaned));

    app.assert_database_count("passkeys", 2).await;
    app.assert_database_has("passkeys", json!({ "id": second.id })).await;

    Ok(())
}

#[laravel::test]
async fn a_passkey_that_already_exists_is_refused_and_spends_nothing(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let first = support::passkey(&ana, None, "first").await?;
    let hers = support::passkey(&marta, Some("Phone"), "phone").await?;
    support::sign_in(&app, &ana).await;
    let confirmed = support::confirmed(&ana, &first).await?;

    let refused = access::execute(
        support::evidence(&ana, Some(&confirmed)).await?,
        AddPasskey {
            credential: hers.credential.0,
            addition: addition(ana.member_id),
        },
    )
    .await;

    assert!(refused.is_err_and(|error| error.downcast_ref::<PasskeyRefused>().is_some()));
    app.assert_database_count("passkeys", 2).await;
    app.assert_database_has("passkeys", json!({ "person_id": marta.member_id, "name": "Phone" }))
        .await;
    assert_eq!(WebauthnCeremony::query().count().await?, 1);
    assert!(support::events(&ana, SecurityEventKind::PasskeyAdded).await?.is_empty());

    Ok(())
}

#[laravel::test]
async fn a_confirmation_needs_a_passkey_that_answers_the_challenge(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::passkey(&ana, None, "first").await?;
    let session = support::sign_in(&app, &ana).await;

    let options = app
        .post("/account/confirmation/options")
        .with_cookies_from(&session)
        .await;
    options.assert_ok();
    assert_eq!(
        options.json()["publicKey"]["allowCredentials"][0]["id"],
        json!(support::base64_url(b"first"))
    );
    assert_eq!(options.json()["publicKey"]["userVerification"], "required");

    let refused = app
        .post("/account/confirmation")
        .json(json!({
            "id": "Zmlyc3Q",
            "rawId": "Zmlyc3Q",
            "type": "public-key",
            "response": {
                "authenticatorData": "AAAA",
                "clientDataJSON": "AAAA",
                "signature": "AAAA",
                "userHandle": null
            },
            "extensions": {}
        }))
        .with_cookies_from(&options)
        .await;
    refused
        .assert_status(422)
        .assert_json(json!({ "errors": { "passkey": ["The passkey did not confirm."] } }));
    app.post("/account/passkeys/options")
        .json(json!({ "name": "Work laptop" }))
        .with_cookies_from(&refused)
        .await
        .assert_forbidden();
    app.post("/account/confirmation/options")
        .await
        .assert_redirect_to("/sign-in");

    Ok(())
}

#[laravel::test]
async fn a_session_starts_only_from_a_passkey_the_person_still_has(_app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let laptop = support::passkey(&ana, Some("Laptop"), "laptop").await?;
    let used = support::used(&laptop);

    assert!(sessions::admit(&marta, Through::Passkey(&used)).await?.is_none());
    assert!(sessions::admit(&ana, Through::Passkey(&used)).await?.is_some());
    assert!(
        Passkey::query()
            .filter(Passkey::id.eq(laptop.id))
            .first()
            .await?
            .is_some_and(|key| key.last_used_at.is_some())
    );

    Passkey::query().filter(Passkey::id.eq(laptop.id)).delete().await?;
    assert!(sessions::admit(&ana, Through::Passkey(&used)).await?.is_none());
    assert!(sessions::admit(&ana, Through::NewPasskey(laptop.id)).await?.is_none());
    assert_eq!(support::events(&ana, SecurityEventKind::SignedIn).await?.len(), 1);

    Ok(())
}
