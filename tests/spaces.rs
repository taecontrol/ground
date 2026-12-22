mod support;

use app::models::Person;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

const UNKNOWN: &str = "0194f3a2-7b1c-7e3d-9a4f-2b6c8d1e5f70";

async fn space(app: &Application, session: &TestResponse, name: &str, visibility: &str) -> String {
    let created = app
        .post("/spaces")
        .with_cookies_from(session)
        .json(json!({ "name": name, "visibility": visibility }))
        .await;
    created.assert_ok();

    created.json()["id"]
        .as_str()
        .expect("the new Space has an id")
        .to_owned()
}

async fn add(app: &Application, session: &TestResponse, space: &str, person: &Person) -> TestResponse {
    app.post(format!("/spaces/{space}/people"))
        .with_cookies_from(session)
        .json(json!({ "person": person.member_id }))
        .await
}

async fn remove_from_the_community(app: &Application, admin: &TestResponse, person: &Person) {
    app.delete(format!("/people/{}", person.member_id))
        .with_cookies_from(admin)
        .await
        .assert_no_content();
}

struct Acme {
    ana: Person,
    marta: Person,
    li: Person,
    admin: TestResponse,
    member: TestResponse,
    other: TestResponse,
}

async fn acme(app: &Application) -> laravel::Result<Acme> {
    let ana = support::community().await?;
    let marta = support::person("Marta Ruiz", "marta@acme.example", false).await?;
    let li = support::person("Li Wei", "li@acme.example", false).await?;

    Ok(Acme {
        admin: support::sign_in(app, &ana).await,
        member: support::sign_in(app, &marta).await,
        other: support::sign_in(app, &li).await,
        ana,
        marta,
        li,
    })
}

#[laravel::test]
async fn a_person_creates_a_space_and_starts_as_its_only_member(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;

    let created = app
        .post("/spaces")
        .with_cookies_from(&acme.member)
        .json(json!({ "name": "  Operations  ", "purpose": "Suppliers and deliveries.", "visibility": "open" }))
        .await;
    created.assert_ok();
    let id = created.json()["id"]
        .as_str()
        .expect("the new Space has an id")
        .to_owned();

    app.get(format!("/spaces/{id}/history"))
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .component("Space")
        .equals("panel", "history")
        .equals("space.name", "Operations")
        .equals("space.purpose", "Suppliers and deliveries.")
        .equals("space.visibility", "open")
        .equals("space.on_list", true)
        .equals("space.can_keep", false)
        .has_count("space.people", 1)
        .equals("space.people.0.name", "Marta Ruiz")
        .equals("space.people.0.is_you", true)
        .has_count("space.history", 1)
        .equals("space.history.0.kind", "created")
        .equals("space.history.0.actor", "Marta Ruiz")
        .missing("space.history.0.id");

    for invalid in [
        json!({ "name": "", "visibility": "open" }),
        json!({ "name": "x".repeat(81), "visibility": "open" }),
        json!({ "name": "Billing", "visibility": "secret" }),
        json!({ "name": "Billing", "purpose": "y".repeat(161), "visibility": "open" }),
    ] {
        app.post("/spaces")
            .with_cookies_from(&acme.member)
            .json(invalid)
            .await
            .assert_unprocessable();
    }
    app.assert_database_count("spaces", 1).await;

    Ok(())
}

#[laravel::test]
async fn a_person_off_the_list_reads_an_open_space_and_writes_only_after_joining(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let billing = space(&app, &acme.member, "Billing", "open").await;

    app.get(format!("/spaces/{billing}/people"))
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .equals("space.name", "Billing")
        .equals("space.on_list", false)
        .has_count("space.people", 1);
    app.get(format!("/spaces/{billing}/people/new"))
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .equals("space.candidates", json!(null))
        .has_count("space.people", 1);
    app.put(format!("/spaces/{billing}"))
        .with_cookies_from(&acme.other)
        .json(json!({ "name": "Mine now" }))
        .await
        .assert_forbidden();
    add(&app, &acme.other, &billing, &acme.ana).await.assert_forbidden();
    app.delete(format!("/spaces/{billing}/people/{}", acme.marta.member_id))
        .with_cookies_from(&acme.other)
        .await
        .assert_forbidden();

    for _ in 0..2 {
        app.post(format!("/spaces/{billing}/membership"))
            .with_cookies_from(&acme.other)
            .await
            .assert_no_content();
    }
    app.assert_database_count("space_members", 2).await;
    app.put(format!("/spaces/{billing}"))
        .with_cookies_from(&acme.other)
        .json(json!({ "name": "Billing and collections", "purpose": "How Acme bills." }))
        .await
        .assert_no_content();

    app.delete(format!("/spaces/{billing}/membership"))
        .with_cookies_from(&acme.other)
        .await
        .assert_no_content();
    app.get(format!("/spaces/{billing}/history"))
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .equals("space.on_list", false)
        .has_count("space.history", 5)
        .equals("space.history.0.kind", "left")
        .equals("space.history.1.kind", "purpose_changed")
        .equals("space.history.1.to", "How Acme bills.")
        .equals("space.history.2.kind", "renamed")
        .equals("space.history.2.from", "Billing")
        .equals("space.history.2.to", "Billing and collections")
        .equals("space.history.3.kind", "joined")
        .equals("space.history.3.actor", "Li Wei");

    Ok(())
}

#[laravel::test]
async fn a_members_only_space_answers_like_an_unknown_address_to_everyone_off_its_list(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let hiring = space(&app, &acme.member, "Hiring", "members_only").await;

    let requests = |id: &str| {
        let person = acme.marta.member_id;
        [
            app.get(format!("/spaces/{id}")),
            app.get(format!("/spaces/{id}/people")),
            app.get(format!("/spaces/{id}/people/new")),
            app.get(format!("/spaces/{id}/history")),
            app.get(format!("/spaces/{id}/settings")),
            app.get(format!("/spaces/{id}/settings/open")),
            app.get(format!("/spaces/{id}/settings/members-only")),
            app.get(format!("/spaces/{id}/settings/delete")),
            app.get(format!("/spaces/{id}/leave")),
            app.get(format!("/spaces/deleted/{id}")),
            app.put(format!("/spaces/{id}")).json(json!({ "name": "Seen" })),
            app.put(format!("/spaces/{id}/visibility"))
                .json(json!({ "visibility": "open" })),
            app.put(format!("/spaces/{id}/visibility"))
                .json(json!({ "visibility": "members_only" })),
            app.post(format!("/spaces/{id}/membership")),
            app.delete(format!("/spaces/{id}/membership")),
            app.post(format!("/spaces/{id}/people"))
                .json(json!({ "person": person })),
            app.delete(format!("/spaces/{id}/people/{person}")),
            app.delete(format!("/spaces/{id}")),
            app.put(format!("/spaces/deleted/{id}")),
            app.delete(format!("/spaces/deleted/{id}")),
        ]
    };
    let assert_hidden = |hidden: TestResponse, unknown: TestResponse| {
        hidden.assert_not_found();
        unknown.assert_not_found();
        assert_eq!(hidden.text().replace(&hiring, UNKNOWN), unknown.text());
    };

    for outsider in [&acme.other, &acme.admin] {
        for (hidden, unknown) in requests(&hiring).into_iter().zip(requests(UNKNOWN)) {
            assert_hidden(
                hidden.with_cookies_from(outsider).await,
                unknown.with_cookies_from(outsider).await,
            );
        }

        let browsing = app.get("/spaces").with_cookies_from(outsider).await;
        browsing
            .assert_inertia()
            .has_count("browsing.spaces", 0)
            .has_count("spaces", 0)
            .equals("browsing.has_deleted", false);
        browsing.assert_dont_see("Hiring");
    }

    let claim = |id: &str| app.put(format!("/spaces/unattended/{id}"));
    claim(&hiring).with_cookies_from(&acme.other).await.assert_forbidden();
    claim(UNKNOWN).with_cookies_from(&acme.other).await.assert_forbidden();
    assert_hidden(
        claim(&hiring).with_cookies_from(&acme.admin).await,
        claim(UNKNOWN).with_cookies_from(&acme.admin).await,
    );

    app.get(format!("/spaces/{hiring}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .equals("space.name", "Hiring")
        .equals("space.visibility", "members_only")
        .has_count("space.people", 1);
    for (page, panel) in [
        ("/settings/open", "opening"),
        ("/settings/members-only", "closing"),
        ("/settings/delete", "deleting"),
        ("/leave", "leaving"),
    ] {
        app.get(format!("/spaces/{hiring}{page}"))
            .with_cookies_from(&acme.member)
            .await
            .assert_inertia()
            .component("Space")
            .equals("panel", panel);
    }
    app.assert_database_count("space_members", 1).await;
    app.assert_database_count("space_events", 1).await;

    Ok(())
}

#[laravel::test]
async fn only_an_admin_makes_an_open_space_members_only_or_deletes_it(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let tech = space(&app, &acme.member, "Tech", "open").await;
    let close = |session: &TestResponse| {
        app.put(format!("/spaces/{tech}/visibility"))
            .with_cookies_from(session)
            .json(json!({ "visibility": "members_only" }))
    };

    close(&acme.member).await.assert_forbidden();
    app.delete(format!("/spaces/{tech}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_forbidden();
    app.get(format!("/spaces/{tech}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .equals("space.on_list", false)
        .equals("space.can_keep", true);

    close(&acme.admin)
        .await
        .assert_ok()
        .assert_json(json!({ "still_visible": false }));
    app.get(format!("/spaces/{tech}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_not_found();
    app.get(format!("/spaces/{tech}/history"))
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .equals("space.visibility", "members_only")
        .equals("space.can_keep", true)
        .equals("space.history.0.kind", "closed")
        .equals("space.history.0.actor", "Ana Morales");

    app.put(format!("/spaces/{tech}/visibility"))
        .with_cookies_from(&acme.member)
        .json(json!({ "visibility": "open" }))
        .await
        .assert_ok()
        .assert_json(json!({ "still_visible": true }));
    app.delete(format!("/spaces/{tech}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.get(format!("/spaces/{tech}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_not_found();

    Ok(())
}

#[laravel::test]
async fn the_people_on_a_list_add_and_remove_anyone_and_a_former_member_cannot_be_added(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", false).await?;
    let marketing = space(&app, &acme.member, "Marketing", "members_only").await;

    app.get(format!("/spaces/{marketing}/people/new"))
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .equals("panel", "adding")
        .has_count("space.candidates", 3)
        .equals("space.candidates.0.name", "Ana Morales");
    for _ in 0..2 {
        add(&app, &acme.member, &marketing, &acme.li).await.assert_no_content();
    }
    app.assert_database_count("space_members", 2).await;
    app.assert_database_count("space_events", 2).await;

    remove_from_the_community(&app, &acme.admin, &bruno).await;
    add(&app, &acme.member, &marketing, &bruno).await.assert_not_found();

    app.delete(format!("/spaces/{marketing}/people/{}", acme.marta.member_id))
        .with_cookies_from(&acme.other)
        .await
        .assert_no_content();
    app.get(format!("/spaces/{marketing}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_not_found();
    app.get(format!("/spaces/{marketing}/history"))
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .has_count("space.people", 1)
        .equals("space.history.0.kind", "removed")
        .equals("space.history.0.actor", "Li Wei")
        .equals("space.history.0.subject", "Marta Ruiz")
        .equals("space.history.1.kind", "added")
        .equals("space.history.1.subject", "Li Wei");

    Ok(())
}

#[laravel::test]
async fn the_last_person_cannot_leave_a_members_only_space_by_either_route(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let hiring = space(&app, &acme.member, "Hiring", "members_only").await;
    let open = space(&app, &acme.member, "Operations", "open").await;

    app.delete(format!("/spaces/{hiring}/membership"))
        .with_cookies_from(&acme.member)
        .await
        .assert_status(409);
    app.delete(format!("/spaces/{hiring}/people/{}", acme.marta.member_id))
        .with_cookies_from(&acme.member)
        .await
        .assert_status(409);
    app.assert_database_count("space_members", 2).await;

    add(&app, &acme.member, &hiring, &acme.li).await.assert_no_content();
    remove_from_the_community(&app, &acme.admin, &acme.li).await;
    app.delete(format!("/spaces/{hiring}/membership"))
        .with_cookies_from(&acme.member)
        .await
        .assert_status(409);

    app.delete(format!("/spaces/{open}/membership"))
        .with_cookies_from(&acme.member)
        .await
        .assert_no_content();
    app.get(format!("/spaces/{open}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .equals("space.on_list", false)
        .has_count("space.people", 0);

    Ok(())
}

#[laravel::test]
async fn a_deleted_space_is_hidden_and_those_who_could_delete_it_restore_or_purge_it(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let office = space(&app, &acme.member, "Office move", "open").await;
    let trip = space(&app, &acme.member, "Trip planning", "members_only").await;
    add(&app, &acme.member, &trip, &acme.li).await.assert_no_content();

    app.delete(format!("/spaces/{office}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.delete(format!("/spaces/{trip}"))
        .with_cookies_from(&acme.other)
        .await
        .assert_no_content();

    for session in [&acme.admin, &acme.member, &acme.other] {
        for hidden in [&office, &trip] {
            app.get(format!("/spaces/{hidden}"))
                .with_cookies_from(session)
                .await
                .assert_not_found();
            app.post(format!("/spaces/{hidden}/membership"))
                .with_cookies_from(session)
                .await
                .assert_not_found();
        }
        app.get("/spaces")
            .with_cookies_from(session)
            .await
            .assert_inertia()
            .has_count("browsing.spaces", 0)
            .has_count("spaces", 0)
            .equals("browsing.has_deleted", true);
    }

    app.get("/spaces/deleted")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .component("Spaces")
        .equals("view", "deleted")
        .has_count("trash", 1)
        .equals("trash.0.name", "Office move")
        .equals("trash.0.deleted_by", "Ana Morales");
    app.get("/spaces/deleted")
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .has_count("trash", 1)
        .equals("trash.0.name", "Trip planning")
        .equals("trash.0.deleted_by", "Li Wei");

    app.put(format!("/spaces/deleted/{office}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_not_found();
    app.delete(format!("/spaces/deleted/{trip}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_not_found();

    app.put(format!("/spaces/deleted/{trip}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_no_content();
    app.get(format!("/spaces/{trip}/history"))
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .has_count("space.people", 2)
        .equals("space.history.0.kind", "restored")
        .equals("space.history.1.kind", "deleted");

    app.get(format!("/spaces/deleted/{office}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_not_found();
    app.get(format!("/spaces/deleted/{office}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .component("Spaces")
        .equals("view", "deleted")
        .equals("purging", office.as_str())
        .has_count("trash", 1);
    app.assert_database_count("space_purges", 0).await;

    app.delete(format!("/spaces/deleted/{office}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.assert_database_has(
        "space_purges",
        json!({ "space_id": office, "purged_by": acme.ana.member_id, "client": "web" }),
    )
    .await;
    app.assert_database_count("spaces", 1).await;
    app.assert_database_count("space_members", 2).await;
    app.assert_database_missing("space_events", json!({ "space_id": office }))
        .await;

    Ok(())
}

#[laravel::test]
async fn an_admin_sees_a_count_and_the_names_of_spaces_with_nobody_left_and_claims_one(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let audit = space(&app, &acme.other, "Supplier audit", "members_only").await;
    space(&app, &acme.member, "Hiring", "members_only").await;

    app.get("/spaces")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .equals("browsing.unseen.members_only", 2)
        .equals("browsing.unseen.unattended", 0);
    app.get("/spaces")
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .equals("browsing.unseen", json!(null));
    app.get("/spaces/unattended")
        .with_cookies_from(&acme.member)
        .await
        .assert_forbidden();

    app.freeze_second().travel(1.minutes());
    remove_from_the_community(&app, &acme.admin, &acme.li).await;
    let departed = laravel::now().timestamp();
    app.travel(1.minutes());

    let listed = app.get("/spaces/unattended").with_cookies_from(&acme.admin).await;
    listed
        .assert_inertia()
        .component("Spaces")
        .equals("view", "unattended")
        .equals("unclaimed.members_only", 2)
        .has_count("unclaimed.spaces", 1)
        .equals("unclaimed.spaces.0.name", "Supplier audit")
        .equals("unclaimed.spaces.0.since", departed);
    listed.assert_dont_see("Hiring");

    app.put(format!("/spaces/unattended/{audit}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.put(format!("/spaces/unattended/{audit}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_not_found();
    app.get(format!("/spaces/{audit}/history"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .equals("space.on_list", true)
        .has_count("space.people", 1)
        .equals("space.people.0.name", "Ana Morales")
        .equals("space.history.0.kind", "claimed")
        .equals("space.history.0.actor", "Ana Morales")
        .equals("space.history.1.kind", "departed")
        .equals("space.history.1.subject", "Li Wei")
        .equals("space.history.1.actor", json!(null));

    Ok(())
}

#[laravel::test]
async fn each_unattended_space_shows_when_its_last_person_left(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let audit = space(&app, &acme.other, "Audit", "members_only").await;
    space(&app, &acme.other, "Budget", "members_only").await;
    add(&app, &acme.other, &audit, &acme.marta).await.assert_no_content();

    app.freeze_second();
    let budget_since = laravel::now().timestamp();
    remove_from_the_community(&app, &acme.admin, &acme.li).await;
    app.travel(1.hours());
    let audit_since = laravel::now().timestamp();
    remove_from_the_community(&app, &acme.admin, &acme.marta).await;

    app.get("/spaces/unattended")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .equals("unclaimed.spaces.0.name", "Audit")
        .equals("unclaimed.spaces.0.since", audit_since)
        .equals("unclaimed.spaces.1.name", "Budget")
        .equals("unclaimed.spaces.1.since", budget_since);

    Ok(())
}

#[laravel::test]
async fn an_admin_recovers_a_deleted_space_that_nobody_is_left_on(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let payroll = space(&app, &acme.other, "Payroll", "members_only").await;
    app.delete(format!("/spaces/{payroll}"))
        .with_cookies_from(&acme.other)
        .await
        .assert_no_content();

    app.get("/spaces/deleted")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .has_count("trash", 0);
    remove_from_the_community(&app, &acme.admin, &acme.li).await;

    app.get("/spaces/deleted")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .has_count("trash", 1)
        .equals("trash.0.name", "Payroll");
    app.get("/spaces/unattended")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .equals("unclaimed.members_only", 0)
        .has_count("unclaimed.spaces", 0);
    app.put(format!("/spaces/deleted/{payroll}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.get("/spaces/unattended")
        .with_cookies_from(&acme.admin)
        .await
        .assert_inertia()
        .has_count("unclaimed.spaces", 1);

    Ok(())
}

#[laravel::test]
async fn the_rail_lists_only_the_viewers_spaces_by_name_then_purpose(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    for (name, purpose, visibility) in [
        ("Tech", None, "open"),
        ("Marketing", Some("Launch plan."), "members_only"),
        ("marketing", Some("Campaigns."), "open"),
    ] {
        app.post("/spaces")
            .with_cookies_from(&acme.member)
            .json(json!({ "name": name, "purpose": purpose, "visibility": visibility }))
            .await
            .assert_ok();
    }
    space(&app, &acme.other, "Billing", "open").await;

    app.get("/")
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .missing("spaces_to_find")
        .has_count("spaces", 3)
        .equals("spaces.0.purpose", "Campaigns.")
        .equals("spaces.1.purpose", "Launch plan.")
        .equals("spaces.1.visibility", "members_only")
        .equals("spaces.2.name", "Tech");
    app.get("/")
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .missing("spaces_to_find")
        .has_count("spaces", 1)
        .equals("spaces.0.name", "Billing");
    app.get("/spaces")
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .has_count("browsing.spaces", 4);
    app.get("/spaces")
        .with_cookies_from(&acme.other)
        .await
        .assert_inertia()
        .has_count("spaces", 1)
        .equals("spaces.0.name", "Billing")
        .has_count("browsing.spaces", 3)
        .equals("browsing.spaces.0.name", "Billing")
        .equals("browsing.spaces.0.on_list", true)
        .equals("browsing.spaces.1.name", "marketing")
        .equals("browsing.spaces.1.on_list", false)
        .equals("browsing.spaces.1.people", 1);

    Ok(())
}

#[laravel::test]
async fn rights_over_a_space_end_on_the_next_call_when_a_role_or_a_membership_ends(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let bruno = support::person("Bruno Paz", "bruno@acme.example", true).await?;
    let demoted = support::sign_in(&app, &bruno).await;
    let operations = space(&app, &acme.member, "Operations", "open").await;
    let archive = space(&app, &acme.member, "Archive", "open").await;
    add(&app, &acme.member, &operations, &acme.li).await.assert_no_content();
    app.delete(format!("/spaces/{archive}"))
        .with_cookies_from(&demoted)
        .await
        .assert_no_content();

    app.delete(format!("/people/{}/admin", bruno.member_id))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();

    app.put(format!("/spaces/{operations}/visibility"))
        .with_cookies_from(&demoted)
        .json(json!({ "visibility": "members_only" }))
        .await
        .assert_forbidden();
    app.delete(format!("/spaces/{operations}"))
        .with_cookies_from(&demoted)
        .await
        .assert_forbidden();
    app.put(format!("/spaces/deleted/{archive}"))
        .with_cookies_from(&demoted)
        .await
        .assert_not_found();
    app.get("/spaces/unattended")
        .with_cookies_from(&demoted)
        .await
        .assert_forbidden();

    remove_from_the_community(&app, &acme.admin, &acme.li).await;

    add(&app, &acme.other, &operations, &bruno).await.assert_unauthorized();
    app.assert_database_missing(
        "space_members",
        json!({ "space_id": operations, "member_id": bruno.member_id }),
    )
    .await;

    Ok(())
}

#[laravel::test]
async fn only_members_can_reorder_their_spaces_current_columns(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let open = space(&app, &a.member, "Sales", "open").await;
    let private = space(&app, &a.member, "Operations", "members_only").await;
    let reorder = |id: &str| app.put(format!("/spaces/{id}/columns"));
    let edit = json!({"seen":[1,2,3],"order":[2,3,1]});
    reorder(&open).json(edit.clone()).await.assert_unauthorized();
    reorder(&open)
        .with_cookies_from(&a.admin)
        .json(edit.clone())
        .await
        .assert_forbidden();
    for id in [&private[..], UNKNOWN] {
        reorder(id)
            .with_cookies_from(&a.admin)
            .json(edit.clone())
            .await
            .assert_not_found();
    }
    for order in [json!([2, 2, 3]), json!([2, 3]), json!([1, 2, 4]), json!([1, 2, 3, 4])] {
        reorder(&open)
            .with_cookies_from(&a.member)
            .json(json!({"seen":[1,2,3],"order":order}))
            .await
            .assert_unprocessable();
    }
    reorder(&open)
        .with_cookies_from(&a.member)
        .json(edit)
        .await
        .assert_no_content();
    reorder(&open)
        .with_cookies_from(&a.member)
        .json(json!({"seen":[1,2,3],"order":[3,2,1]}))
        .await
        .assert_status(409);
    app.get(format!("/spaces/{open}/history"))
        .with_cookies_from(&a.other)
        .await
        .assert_inertia()
        .has_count("space.states", 3)
        .equals("space.states.0.id", 2)
        .equals("space.states.1.id", 3)
        .equals("space.states.2.id", 1)
        .has_count("space.history", 2)
        .equals("space.history.0.kind", "columns_reordered")
        .equals("space.history.0.from", [1, 2, 3])
        .equals("space.history.0.to", [2, 3, 1]);
    app.get(format!("/spaces/{private}"))
        .with_cookies_from(&a.member)
        .await
        .assert_inertia()
        .equals("space.states.0.id", 1);
    app.delete(format!("/spaces/{private}"))
        .with_cookies_from(&a.member)
        .await
        .assert_no_content();
    reorder(&private)
        .with_cookies_from(&a.member)
        .json(json!({"seen":[1,2,3],"order":[2,1,3]}))
        .await
        .assert_not_found();
    Ok(())
}

#[laravel::test]
async fn a_readers_initial_view_follows_their_account_and_stays_out_of_space_history(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let space_id = space(&app, &acme.admin, "Editorial", "open").await;
    let calls = space(&app, &acme.admin, "Calls", "open").await;
    let choice = format!("/spaces/{space_id}/initial-view");
    let phone = support::sign_in(&app, &acme.marta).await;

    for view in ["board", "board", "list", "notes"] {
        app.put(&choice)
            .with_cookies_from(&acme.member)
            .json(json!({ "view": view, "member_id": acme.ana.member_id }))
            .await
            .assert_no_content();
        app.get(format!("/spaces/{space_id}"))
            .with_cookies_from(&phone)
            .await
            .assert_inertia()
            .equals("space.initial_view", view)
            .equals("space.on_list", false);
        app.get(format!("/spaces/{space_id}/history"))
            .with_cookies_from(&acme.admin)
            .await
            .assert_inertia()
            .equals("space.initial_view", "notes")
            .has_count("space.history", 1);
        app.get(format!("/spaces/{calls}"))
            .with_cookies_from(&phone)
            .await
            .assert_inertia()
            .equals("space.initial_view", "notes");
    }
    app.put(&choice)
        .with_cookies_from(&phone)
        .json(json!({"view":"history"}))
        .await
        .assert_unprocessable();
    app.assert_database_count("space_view_choices", 3).await;
    app.assert_database_has(
        "space_view_choices",
        json!({
            "space_id": space_id, "person_id": acme.marta.member_id, "view": "board", "client": "web"
        }),
    )
    .await;
    Ok(())
}

#[laravel::test]
async fn a_view_choice_never_grants_access_and_is_purged_with_its_space(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let id = space(&app, &acme.admin, "Editorial", "members_only").await;
    let path = format!("/spaces/{id}/initial-view");
    add(&app, &acme.admin, &id, &acme.marta).await.assert_no_content();
    app.put(&path)
        .with_cookies_from(&acme.member)
        .json(json!({"view":"board"}))
        .await
        .assert_no_content();
    app.delete(format!("/spaces/{id}/people/{}", acme.marta.member_id))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    for target in [&id[..], UNKNOWN] {
        app.put(format!("/spaces/{target}/initial-view"))
            .with_cookies_from(&acme.member)
            .json(json!({"view":"list"}))
            .await
            .assert_not_found();
        app.get(format!("/spaces/{target}"))
            .with_cookies_from(&acme.member)
            .await
            .assert_not_found();
    }
    add(&app, &acme.admin, &id, &acme.marta).await.assert_no_content();
    app.get(format!("/spaces/{id}"))
        .with_cookies_from(&acme.member)
        .await
        .assert_inertia()
        .equals("space.initial_view", "board");
    app.delete(format!("/spaces/{id}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.put(&path)
        .with_cookies_from(&acme.member)
        .json(json!({"view":"notes"}))
        .await
        .assert_not_found();
    app.assert_database_count("space_view_choices", 1).await;
    app.delete(format!("/spaces/deleted/{id}"))
        .with_cookies_from(&acme.admin)
        .await
        .assert_no_content();
    app.assert_database_count("space_view_choices", 0).await;
    Ok(())
}
