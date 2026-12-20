mod support;

use laravel::testing::TestResponse;
use laravel::testing::prelude::*;

async fn agent(app: &Application, owner: &TestResponse) -> i64 {
    let response = app
        .post("/agents")
        .with_cookies_from(owner)
        .json(json!({"name":" Atlas "}))
        .await;
    response.assert_ok();
    response.json()["id"].as_i64().unwrap()
}

async fn space(app: &Application, owner: &TestResponse, visibility: &str) -> String {
    let response = app
        .post("/spaces")
        .with_cookies_from(owner)
        .json(json!({"name":"Sales","visibility":visibility}))
        .await;
    response.assert_ok();
    response.json()["id"].as_str().unwrap().to_owned()
}

async fn grant(app: &Application, owner: &TestResponse, space: &str, agent: i64, access: &str) -> TestResponse {
    app.put(format!("/spaces/{space}/agents/{agent}"))
        .with_cookies_from(owner)
        .json(json!({"access":access}))
        .await
}

#[laravel::test]
async fn adding_members_offers_only_my_agents_without_access_to_this_space(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let other = support::sign_in(&app, &support::person("Li Wei", "li@acme.example", false).await?).await;
    let sales = space(&app, &owner, "open").await;
    let path = format!("/spaces/{sales}/people/new");
    let atlas = agent(&app, &owner).await;
    agent(&app, &other).await;
    let retired = agent(&app, &owner).await;
    app.delete(format!("/agents/{retired}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.put(format!("/agents/{atlas}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.put(format!("/agents/{atlas}/block"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();

    app.get(&path)
        .with_cookies_from(&other)
        .await
        .assert_inertia()
        .equals("space.candidates", json!(null));
    app.get(&path)
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("space.candidates", 2)
        .equals("space.candidates.0.name", "Li Wei")
        .equals(
            "space.candidates.1",
            json!({"kind":"agent","id":atlas,"name":"Atlas","paused":true,"blocked":true}),
        );
    app.assert_database_count("agent_grants", 0).await;

    grant(&app, &owner, &sales, atlas, "read").await.assert_no_content();
    app.get(&path)
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("space.candidates", 1)
        .equals("space.agents.0.access", "read");
    Ok(())
}

#[laravel::test]
async fn the_first_person_can_create_several_agents_with_no_implicit_access(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    space(&app, &owner, "open").await;
    let id = agent(&app, &owner).await;
    assert_ne!(agent(&app, &owner).await, id);
    app.post("/agents")
        .with_cookies_from(&owner)
        .json(json!({"name":"  "}))
        .await
        .assert_unprocessable();
    app.get("/people")
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("listing.agents", 2)
        .equals("listing.agents.0.name", "Atlas")
        .equals("listing.agents.0.owner_id", ana.member_id)
        .has_count("listing.agents.0.grants", 0);
    app.assert_database_count("agent_grants", 0).await;
    app.assert_database_count("agent_events", 2).await;
    Ok(())
}

#[laravel::test]
async fn owner_pause_and_admin_block_are_independent_and_private_grants_stay_private(
    app: Application,
) -> laravel::Result<()> {
    let admin = support::sign_in(&app, &support::community().await?).await;
    let person = support::person("Li Wei", "li@acme.example", false).await?;
    let owner = support::sign_in(&app, &person).await;
    let id = agent(&app, &owner).await;
    let path = format!("/agents/{id}");
    let sales = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &sales, id, "write").await.assert_no_content();
    grant(&app, &admin, &sales, id, "read").await.assert_not_found();
    app.put(&path)
        .with_cookies_from(&admin)
        .json(json!({"name":"Wrong"}))
        .await
        .assert_forbidden();
    app.put(&path)
        .with_cookies_from(&owner)
        .json(json!({"name":"Faro"}))
        .await
        .assert_no_content();
    let pause = format!("{path}/pause");
    let block = format!("{path}/block");
    app.put(&pause).with_cookies_from(&admin).await.assert_forbidden();
    app.put(&block).with_cookies_from(&owner).await.assert_forbidden();
    app.put(&pause).with_cookies_from(&owner).await.assert_no_content();
    app.put(&block).with_cookies_from(&admin).await.assert_no_content();
    app.delete(&block).with_cookies_from(&owner).await.assert_forbidden();
    let directory = app.get("/people").with_cookies_from(&admin).await;
    directory.assert_dont_see(&sales).assert_dont_see("Sales");
    directory
        .assert_inertia()
        .equals("listing.agents.0.grants", json!(null))
        .equals("listing.agents.0.blocked", true);
    app.delete(&block).with_cookies_from(&admin).await.assert_no_content();
    app.get("/people")
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .equals("listing.agents.0.name", "Faro")
        .equals("listing.agents.0.paused", true)
        .equals("listing.agents.0.blocked", false)
        .equals("listing.agents.0.grants.0.access", "write");
    app.delete(&path).with_cookies_from(&admin).await.assert_no_content();
    grant(&app, &owner, &sales, id, "write").await.assert_not_found();
    app.get("/people")
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("listing.agents", 0);
    Ok(())
}

#[laravel::test]
async fn a_space_member_can_only_remove_another_persons_agent(app: Application) -> laravel::Result<()> {
    let admin = support::sign_in(&app, &support::community().await?).await;
    let owner = support::sign_in(&app, &support::person("Li Wei", "li@acme.example", false).await?).await;
    let id = agent(&app, &owner).await;
    let sales = space(&app, &owner, "open").await;
    let path = format!("/spaces/{sales}/agents/{id}");
    grant(&app, &owner, &sales, id, "read").await.assert_no_content();
    app.delete(&path).with_cookies_from(&admin).await.assert_forbidden();
    app.post(format!("/spaces/{sales}/membership"))
        .with_cookies_from(&admin)
        .await
        .assert_successful();
    grant(&app, &admin, &sales, id, "write").await.assert_forbidden();
    app.delete(&path).with_cookies_from(&admin).await.assert_no_content();
    grant(&app, &admin, &sales, id, "read").await.assert_forbidden();
    app.get(format!("/spaces/{sales}/history"))
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("space.agents", 0)
        .equals("space.history.0.kind", "agent_access")
        .equals("space.history.0.subject", "Atlas")
        .equals("space.history.0.from", "read")
        .equals("space.history.0.actor", "Ana Morales");
    Ok(())
}

#[laravel::test]
async fn leaving_cuts_even_paused_grants_and_rejoining_never_restores_them(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let admin = support::sign_in(&app, &ana).await;
    let li = support::person("Li Wei", "li@acme.example", false).await?;
    let owner = support::sign_in(&app, &li).await;
    let id = agent(&app, &owner).await;
    let open = space(&app, &admin, "open").await;
    let private = space(&app, &admin, "members_only").await;
    for s in [&open, &private] {
        app.post(format!("/spaces/{s}/people"))
            .with_cookies_from(&admin)
            .json(json!({"person":li.member_id}))
            .await
            .assert_no_content();
        grant(&app, &owner, s, id, "write").await.assert_no_content();
    }
    app.put(format!("/agents/{id}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(format!("/spaces/{open}/membership"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    grant(&app, &owner, &open, id, "write").await.assert_forbidden();
    app.delete(format!("/spaces/{private}/people/{}", li.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();
    for s in [&open, &private] {
        app.post(format!("/spaces/{s}/people"))
            .with_cookies_from(&admin)
            .json(json!({"person":li.member_id}))
            .await
            .assert_no_content();
    }
    app.delete(format!("/agents/{id}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.get("/people")
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("listing.agents.0.grants", 1)
        .equals("listing.agents.0.grants.0.space_id", &open)
        .equals("listing.agents.0.grants.0.access", "read");
    app.delete(format!("/spaces/{open}/membership"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    for visibility in ["members_only", "open"] {
        app.put(format!("/spaces/{open}/visibility"))
            .with_cookies_from(&admin)
            .json(json!({"visibility":visibility}))
            .await
            .assert_ok();
    }
    app.get("/people")
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("listing.agents.0.grants", 0);
    Ok(())
}

#[laravel::test]
async fn cards_require_live_access_and_keep_the_agent_after_the_owner_leaves(app: Application) -> laravel::Result<()> {
    use laravel::str::Uuid;
    let admin = support::sign_in(&app, &support::community().await?).await;
    let li = support::person("Li Wei", "li@acme.example", false).await?;
    let owner = support::sign_in(&app, &li).await;
    let id = agent(&app, &owner).await;
    let sales = space(&app, &owner, "open").await;
    app.post(format!("/spaces/{sales}/membership"))
        .with_cookies_from(&admin)
        .await
        .assert_successful();
    let created = app
        .post(format!("/spaces/{sales}/notes"))
        .with_cookies_from(&admin)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Quote","body":"","tags":[]}))
        .await;
    created.assert_ok();
    let note = format!("/notes/{}", created.json()["number"]);
    let assign = async || {
        app.put(format!("{note}/card"))
            .with_cookies_from(&admin)
            .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":1,"assignee":id}}))
            .await
    };
    assign().await.assert_unprocessable();
    grant(&app, &owner, &sales, id, "read").await.assert_no_content();
    for (action, actor) in [("block", &admin), ("pause", &owner)] {
        let path = format!("/agents/{id}/{action}");
        app.put(&path).with_cookies_from(actor).await.assert_no_content();
        assign().await.assert_unprocessable();
        app.delete(&path).with_cookies_from(actor).await.assert_no_content();
    }
    let initial = json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Follow up","body":"","tags":[],
        "card":{"state":1,"assignee":id}});
    let post = async |data| {
        app.post(format!("/spaces/{sales}/notes"))
            .with_cookies_from(&admin)
            .json(data)
            .await
    };
    app.get(format!("/spaces/{sales}"))
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .has_count("space.assignees", 3);
    let first = post(initial.clone()).await;
    first.assert_ok();
    assign().await.assert_ok();
    app.get(&note)
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .equals("note.assignee_has_access", true)
        .has_count("note.assignees", 3);
    app.delete(format!("/people/{}", li.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();
    assert_eq!(post(initial.clone()).await.json()["number"], first.json()["number"]);
    let mut fresh = initial;
    fresh["request"] = json!(Uuid::new_v4());
    post(fresh).await.assert_unprocessable();
    app.get(&note)
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .equals("note.assignee_has_access", false)
        .equals("note.card.value.assignee.kind", "agent")
        .equals("note.card.value.assignee.name", "Atlas")
        .equals("notes.0.assignee_has_access", false)
        .has_count("note.assignees", 1)
        .has_count("space.agents", 0);
    let found = app
        .post("/note-search")
        .with_cookies_from(&admin)
        .json(json!({"assignee":id}))
        .await;
    found
        .assert_ok()
        .assert_json_path("hits.0.number", &first.json()["number"])
        .assert_json_path("hits.1.number", &created.json()["number"]);
    assert_eq!(found.json()["assignees"][id.to_string()]["kind"], "agent");
    app.get("/people")
        .with_cookies_from(&admin)
        .await
        .assert_inertia()
        .has_count("listing.agents", 0);
    Ok(())
}

#[laravel::test]
async fn agent_names_need_visible_text_without_direction_overrides(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let id = agent(&app, &owner).await;
    for name in ["\u{200b}", " \u{fe0f} ", "\u{202e}nimdA"] {
        app.post("/agents")
            .with_cookies_from(&owner)
            .json(json!({"name":name}))
            .await
            .assert_unprocessable();
        app.put(format!("/agents/{id}"))
            .with_cookies_from(&owner)
            .json(json!({"name":name}))
            .await
            .assert_unprocessable();
    }
    app.put(format!("/agents/{id}"))
        .with_cookies_from(&owner)
        .json(json!({"name":"أطلس 👩‍💻"}))
        .await
        .assert_no_content();
    Ok(())
}
