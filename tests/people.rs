mod support;

use app::actions::sessions::SIGNED_IN_COOKIE;
use app::models::Person;
use laravel::db::{self, col};
use laravel::testing::prelude::*;

const HEADER: &str = "x-ground-invite";

async fn admins() -> laravel::Result<u64> {
    Person::query()
        .filter(Person::is_admin.eq(true) & Person::removed_at.is_null())
        .count()
        .await
}

#[laravel::test]
async fn everyone_sees_names_and_admin_marks_and_only_admins_see_the_rest(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", false).await?;
    let admin = support::sign_in(&app, &ana).await;
    support::link(&app, &admin).await;
    app.delete(format!("/people/{}", bruno.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();

    let seen = app
        .get("/people")
        .with_cookies_from(&support::sign_in(&app, &marta).await)
        .await;
    seen.assert_inertia()
        .component("People")
        .equals("listing.is_admin", false)
        .has_count("listing.people", 2)
        .equals("listing.people.0.name", "Ana Morales")
        .equals("listing.people.0.is_admin", true)
        .equals("listing.people.0.email", json!(null))
        .equals("listing.people.1.name", "Marta Ruiz")
        .equals("listing.people.1.is_you", true)
        .equals("listing.people.1.email", json!(null))
        .equals("listing.links", json!(null))
        .equals("listing.former", json!(null));
    seen.assert_dont_see("ana@acme.example").assert_dont_see("Bruno Paz");

    app.get("/people")
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .equals("listing.is_admin", true)
        .equals("listing.people.0.email", "ana@acme.example")
        .equals("listing.people.1.email", "marta@acme.example")
        .has_count("listing.links", 1)
        .has_count("listing.former", 1)
        .equals("listing.former.0.name", "Bruno Paz")
        .equals("listing.former.0.removed_by", "Ana Morales");

    Ok(())
}

#[laravel::test]
async fn a_person_who_is_not_an_admin_cannot_change_who_belongs(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let session = support::sign_in(&app, &marta).await;

    app.post(format!("/people/{}/admin", marta.member_id))
        .with_cookies_from(&session)
        .await
        .assert_forbidden();
    app.delete(format!("/people/{}/admin", ana.member_id))
        .with_cookies_from(&session)
        .await
        .assert_forbidden();
    app.delete(format!("/people/{}", ana.member_id))
        .with_cookies_from(&session)
        .await
        .assert_forbidden();
    app.delete("/people/999")
        .with_cookies_from(&session)
        .await
        .assert_forbidden();

    assert_eq!(admins().await?, 1);
    assert!(Person::active(ana.member_id).await?.is_some_and(|ana| ana.is_admin));
    app.assert_database_count("security_events", 0).await;

    Ok(())
}

#[laravel::test]
async fn an_admin_gives_and_takes_the_admin_role_and_each_change_is_recorded(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let session = support::sign_in(&app, &ana).await;
    let role = format!("/people/{}/admin", marta.member_id);

    app.post(&role).with_cookies_from(&session).await.assert_no_content();
    app.post(&role).with_cookies_from(&session).await.assert_no_content();
    assert_eq!(admins().await?, 2);
    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("standing.only_admin", false);
    app.assert_database_has(
        "security_events",
        json!({ "person_id": marta.member_id, "kind": "admin_granted", "actor": "person", "actor_id": ana.member_id, "client": "web" }),
    )
    .await;
    app.assert_database_count("security_events", 1).await;

    app.delete(&role).with_cookies_from(&session).await.assert_no_content();
    app.delete(&role).with_cookies_from(&session).await.assert_no_content();
    assert_eq!(admins().await?, 1);
    app.assert_database_has(
        "security_events",
        json!({ "person_id": marta.member_id, "kind": "admin_revoked", "actor_id": ana.member_id }),
    )
    .await;
    app.assert_database_count("security_events", 2).await;
    app.post("/people/999/admin")
        .with_cookies_from(&session)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn the_only_admin_keeps_the_role_and_the_membership_by_every_route(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let session = support::sign_in(&app, &ana).await;

    app.delete(format!("/people/{}/admin", ana.member_id))
        .with_cookies_from(&session)
        .await
        .assert_status(409);
    app.delete(format!("/account/{}", ana.member_id))
        .with_cookies_from(&session)
        .await
        .assert_status(409);
    app.delete(format!("/people/{}", ana.member_id))
        .with_cookies_from(&session)
        .await
        .assert_not_found();

    assert!(Person::active(ana.member_id).await?.is_some_and(|ana| ana.is_admin));
    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .component("Account")
        .equals("standing.only_admin", true)
        .equals("standing.alone", false);
    app.get("/people")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("listing.only_admin", true);

    Ok(())
}

#[laravel::test]
async fn two_admins_who_resign_at_once_leave_one(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", true).await?;
    let first = support::sign_in(&app, &ana).await;
    let second = support::sign_in(&app, &bruno).await;

    let (one, other) = tokio::join!(
        app.delete(format!("/people/{}/admin", ana.member_id))
            .with_cookies_from(&first),
        app.delete(format!("/people/{}/admin", bruno.member_id))
            .with_cookies_from(&second),
    );
    let mut answers = [one.status().as_u16(), other.status().as_u16()];
    answers.sort_unstable();

    assert_eq!(answers, [204, 409]);
    assert_eq!(admins().await?, 1);

    Ok(())
}

#[laravel::test]
async fn two_admins_who_leave_at_once_leave_one(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", true).await?;
    let first = support::sign_in(&app, &ana).await;
    let second = support::sign_in(&app, &bruno).await;

    let (one, other) = tokio::join!(
        app.delete(format!("/account/{}", ana.member_id))
            .with_cookies_from(&first),
        app.delete(format!("/account/{}", bruno.member_id))
            .with_cookies_from(&second),
    );
    let mut answers = [one.status().as_u16(), other.status().as_u16()];
    answers.sort_unstable();

    assert_eq!(answers, [204, 409]);
    assert_eq!(admins().await?, 1);

    Ok(())
}

#[laravel::test]
async fn removing_a_person_ends_their_access_and_keeps_their_record(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", true).await?;
    let admin = support::sign_in(&app, &ana).await;
    let theirs = support::sign_in(&app, &bruno).await;
    let their_link = support::link(&app, &theirs).await;
    let kept_link = support::link(&app, &admin).await;
    app.freeze_second();

    app.delete(format!("/people/{}", bruno.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();

    app.get("/")
        .with_cookies_from(&theirs)
        .await
        .assert_redirect_to("/sign-in");
    app.post("/invites")
        .with_cookies_from(&theirs)
        .await
        .assert_redirect_to("/sign-in");
    let sessions: u64 = db::table("sessions")
        .filter(col("user_id").eq(bruno.member_id))
        .count()
        .await?;
    assert_eq!(sessions, 0);
    app.get("/invite/status")
        .header(HEADER, &their_link)
        .await
        .assert_not_found();
    app.get("/invite/status")
        .header(HEADER, &kept_link)
        .await
        .assert_no_content();
    app.assert_database_has(
        "invites",
        json!({ "created_by": bruno.member_id, "revoked_by": ana.member_id, "revoked_through": "web" }),
    )
    .await;
    app.assert_database_has(
        "people",
        json!({ "member_id": bruno.member_id, "removed_by": ana.member_id, "removed_through": "web", "email": "bruno@acme.example" }),
    )
    .await;
    app.assert_database_has("members", json!({ "id": bruno.member_id, "name": "Bruno Paz" }))
        .await;

    app.get("/account")
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .equals("standing.alone", true)
        .equals("standing.only_admin", true);
    app.get("/people")
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .has_count("listing.people", 1)
        .has_count("listing.links", 1)
        .equals("listing.alone", false)
        .equals("listing.former.0.id", bruno.member_id)
        .equals("listing.former.0.removed_by", "Ana Morales")
        .equals("listing.former.0.ended_at", json!(laravel::now().timestamp()));
    app.delete(format!("/people/{}", bruno.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn leaving_names_the_person_and_a_page_shown_for_someone_else_removes_nobody(
    app: Application,
) -> laravel::Result<()> {
    support::community().await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", false).await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let session = support::sign_in(&app, &marta).await;

    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("person.id", marta.member_id);
    app.delete(format!("/account/{}", bruno.member_id))
        .with_cookies_from(&session)
        .await
        .assert_not_found();

    assert!(Person::active(bruno.member_id).await?.is_some());
    assert!(Person::active(marta.member_id).await?.is_some());
    app.get("/account").with_cookies_from(&session).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn a_person_leaves_on_their_own_and_shows_as_having_left(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let session = support::sign_in(&app, &marta).await;

    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("standing.is_admin", false)
        .equals("standing.only_admin", false);
    app.delete(format!("/account/{}", marta.member_id))
        .with_cookies_from(&session)
        .await
        .assert_no_content()
        .assert_cookie_expired(SIGNED_IN_COOKIE);

    app.get("/")
        .with_cookies_from(&session)
        .await
        .assert_redirect_to("/sign-in");
    app.assert_database_has(
        "people",
        json!({ "member_id": marta.member_id, "removed_by": marta.member_id }),
    )
    .await;
    app.get("/people")
        .with_cookies_from(&support::sign_in(&app, &ana).await)
        .await
        .assert_inertia()
        .has_count("listing.people", 1)
        .equals("listing.former.0.name", "Marta Ruiz")
        .equals("listing.former.0.removed_by", json!(null));

    Ok(())
}

#[laravel::test]
async fn the_first_admin_is_alone_until_someone_has_joined(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let session = support::sign_in(&app, &ana).await;

    app.get("/people")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("listing.alone", true);
    app.get("/")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .component("Home")
        .equals("is_admin", true)
        .equals("alone", true);
    app.get("/account")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("standing.alone", true);

    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    app.delete(format!("/people/{}", marta.member_id))
        .with_cookies_from(&session)
        .await
        .assert_no_content();

    app.get("/people")
        .with_cookies_from(&session)
        .await
        .assert_inertia()
        .equals("listing.alone", false);

    Ok(())
}
