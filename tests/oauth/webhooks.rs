use super::*;
use app::jobs::DeliverWebhook;
use laravel::db::{self, col};
use laravel::queue;
use laravel::str::Uuid;

async fn register_hook(app: &Application, owner: &TestResponse, member: i64) -> Value {
    let response = app
        .post(format!("/members/{member}/webhook"))
        .with_cookies_from(owner)
        .json(json!({"url":"https://hooks.example.org/events/private?token=example"}))
        .await;
    response.assert_ok();
    response.assert_header("cache-control", "private, no-store");
    response.json()
}

#[laravel::test]
async fn a_webhook_belongs_to_the_member_and_only_discloses_its_key_once(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let admin = support::sign_in(&app, &support::person("Leo Cruz", "leo@example.org", true).await?).await;
    let agent = create_agent(&app, &owner).await;
    for member in [ana.member_id, agent] {
        let path = format!("/members/{member}/webhook");
        let body = json!({"url":"https://hooks.example.org/events"});
        app.post(&path)
            .with_cookies_from(&admin)
            .json(body.clone())
            .await
            .assert_status(404);
        for url in [
            "http://example.org",
            "https://localhost/api",
            "https://127.0.0.1",
            "https://[::1]",
            "https://a:b@example.org",
            "https://example.org/#secret",
        ] {
            app.post(&path)
                .with_cookies_from(&owner)
                .json(json!({"url":url}))
                .await
                .assert_status(422);
        }
        let hook = register_hook(&app, &owner, member).await;
        assert_eq!(hook["domain"], "hooks.example.org");
        assert!(hook["key"].as_str().unwrap().len() >= 40);
        app.post(&path)
            .with_cookies_from(&owner)
            .json(body)
            .await
            .assert_status(409);
        let delete = format!("{path}/{}", hook["id"].as_str().unwrap());
        app.delete(&delete).with_cookies_from(&admin).await.assert_status(404);
        let page = if member == agent { "/people" } else { "/account" };
        let view = app.get(page).with_cookies_from(&owner).await;
        view.assert_ok();
        view.assert_see("hooks.example.org");
        view.assert_dont_see("events/private");
        view.assert_dont_see(hook["key"].as_str().unwrap());
        app.get(page)
            .with_cookies_from(&admin)
            .await
            .assert_dont_see("hooks.example.org");
        app.delete(&delete).with_cookies_from(&owner).await.assert_no_content();
        let next = register_hook(&app, &owner, member).await;
        assert_ne!(hook["key"], next["key"]);
        app.delete(&delete).with_cookies_from(&owner).await.assert_status(404);
    }
    Ok(())
}

async fn pending(hook: &Value) -> laravel::Result<Vec<(String, Option<i64>)>> {
    let id = Uuid::parse_str(hook["id"].as_str().unwrap()).unwrap();
    db::table("webhook_deliveries")
        .filter(col("webhook_id").eq(id))
        .select(["kind", "number"])
        .order_by(col("id").asc())
        .get()
        .await
}

#[laravel::test]
async fn one_destination_follows_read_access_and_forgets_gaps(app: Application) -> laravel::Result<()> {
    let queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let viewer = support::person("Leo Cruz", "leo@example.org", false).await?;
    let leo = support::sign_in(&app, &viewer).await;
    let agent = create_agent(&app, &owner).await;
    let open = space(&app, &owner, "open").await;
    let private = space(&app, &owner, "members_only").await;
    let hook = register_hook(&app, &owner, agent).await;
    let personal = register_hook(&app, &leo, viewer.member_id).await;
    grant(&app, &owner, &open, agent).await;
    assert!(pending(&hook).await?.is_empty());
    let client = register(&app).await;
    connect(&app, &owner, &client, agent).await;
    let number = create(&app, &owner, &open, "Terms", "Private terms").await;
    create(&app, &owner, &private, "Terms", "Private terms").await;
    let delivery: Uuid = db::table("webhook_deliveries")
        .filter(col("webhook_id").eq(Uuid::parse_str(hook["id"].as_str().unwrap()).unwrap()))
        .value("delivery")
        .await?
        .unwrap();
    queue.assert_pushed_where::<DeliverWebhook>(|job| job.delivery == delivery);
    assert_eq!(pending(&hook).await?, vec![("created".into(), Some(number))]);
    assert_eq!(
        pending(&personal).await?,
        vec![("space_agent_access".into(), None), ("created".into(), Some(number))]
    );
    grant(&app, &owner, &private, agent).await;
    app.delete(format!("/spaces/{open}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.job(DeliverWebhook { delivery }).await.assert_succeeded();
    assert_eq!(pending(&hook).await?, vec![("space_agent_access".into(), None)]);
    app.put(format!("/agents/{agent}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(format!("/agents/{agent}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert!(pending(&hook).await?.is_empty());
    Ok(())
}

#[laravel::test]
async fn the_last_connection_ends_retries_even_when_expiry_goes_unobserved(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let client = register(&app).await;
    connect(&app, &owner, &client, agent).await;
    let hook = register_hook(&app, &owner, agent).await;
    create(&app, &owner, &billing, "Before", "Initial").await;
    connect(&app, &owner, &client, agent).await;
    let ids: Vec<i64> = db::table("credentials")
        .filter(col("agent_id").eq(agent))
        .pluck("id")
        .await?;
    assert_eq!(ids.len(), 2);
    for (i, id) in ids.iter().enumerate() {
        app.delete(format!("/credentials/{id}"))
            .with_cookies_from(&owner)
            .await
            .assert_no_content();
        assert_eq!(pending(&hook).await?.len(), 1 - i);
    }
    create(&app, &owner, &billing, "Offline", "No delivery").await;
    connect(&app, &owner, &client, agent).await;
    assert!(pending(&hook).await?.is_empty());
    create(&app, &owner, &billing, "Soon", "Upcoming expiry").await;
    assert_eq!(pending(&hook).await?.len(), 1);
    db::table("credentials")
        .filter(col("agent_id").eq(agent) & col("revoked_at").is_null())
        .update(db::values! {expires_at:laravel::now().timestamp()+1.minutes()})
        .await?;
    app.travel(2.minutes());
    connect(&app, &owner, &client, agent).await;
    assert!(pending(&hook).await?.is_empty());
    let number = create(&app, &owner, &billing, "New", "Connected").await;
    assert_eq!(pending(&hook).await?, vec![("created".into(), Some(number))]);
    Ok(())
}

#[laravel::test]
async fn saves_stay_separate_and_purging_erases_pending_history(app: Application) -> laravel::Result<()> {
    let queue = queue::fake().only::<DeliverWebhook>();
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let billing = space(&app, &owner, "members_only").await;
    let hook = register_hook(&app, &owner, ana.member_id).await;
    let number = create(&app, &owner, &billing, "Terms", "Initial").await;
    let opening = Uuid::new_v4();
    for body in ["First", "Second"] {
        app.put(format!("/notes/{number}"))
            .with_cookies_from(&owner)
            .json(
                json!({"opening":opening,"request":Uuid::new_v4(),"seen_text":1,"title":"Terms","body":body,"tags":[]}),
            )
            .await
            .assert_ok();
    }
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let kinds = pending(&hook)
        .await?
        .into_iter()
        .map(|(kind, _)| kind)
        .collect::<Vec<_>>();
    assert_eq!(kinds, ["created", "edited", "edited", "note_trashed"]);
    queue.assert_pushed_times::<DeliverWebhook>(4);
    for delivery in db::table("webhook_deliveries").pluck::<Uuid>("delivery").await? {
        queue.assert_pushed_where::<DeliverWebhook>(|job| job.delivery == delivery);
    }
    app.delete(format!("/spaces/{billing}/trash/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert_eq!(pending(&hook).await?, vec![("note_purged".into(), Some(number))]);
    app.travel(24.hours());
    app::actions::deliver_webhooks::recover().await?;
    assert!(pending(&hook).await?.is_empty());
    Ok(())
}

#[laravel::test]
async fn closing_an_open_space_forgets_the_unjoined_readers_even_if_reopened(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let viewer = support::person("Leo Cruz", "leo@example.org", false).await?;
    let leo = support::sign_in(&app, &viewer).await;
    let agent = create_agent(&app, &leo).await;
    let open = space(&app, &owner, "open").await;
    app.post(format!("/spaces/{open}/membership"))
        .with_cookies_from(&leo)
        .await
        .assert_no_content();
    grant(&app, &leo, &open, agent).await;
    app.delete(format!("/spaces/{open}/membership"))
        .with_cookies_from(&leo)
        .await
        .assert_no_content();
    connect(&app, &leo, &register(&app).await, agent).await;
    let hook = register_hook(&app, &leo, agent).await;
    let personal = register_hook(&app, &leo, viewer.member_id).await;
    create(&app, &owner, &open, "Renewal", "Initial").await;
    assert_eq!(pending(&hook).await?.len(), 1);
    for visibility in ["members_only", "open"] {
        app.put(format!("/spaces/{open}/visibility"))
            .with_cookies_from(&owner)
            .json(json!({"visibility":visibility}))
            .await
            .assert_ok();
    }
    assert!(pending(&hook).await?.is_empty());
    assert_eq!(pending(&personal).await?, vec![("space_opened".into(), None)]);
    app.delete(format!("/people/{}", viewer.member_id))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.assert_database_count("webhook_deliveries", 0).await;
    assert!(
        !db::table("webhooks")
            .filter(col("removed_at").is_null())
            .exists()
            .await?
    );
    Ok(())
}

#[laravel::test]
async fn each_saved_permission_change_reaches_other_readers_even_while_suspended(
    app: Application,
) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let agent = create_agent(&app, &owner).await;
    let team = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &team, agent).await;
    connect(&app, &owner, &register(&app).await, agent).await;
    let personal = register_hook(&app, &owner, ana.member_id).await;
    let hook = register_hook(&app, &owner, agent).await;
    for action in ["pause", "pause", "block"] {
        app.put(format!("/agents/{agent}/{action}"))
            .with_cookies_from(&owner)
            .await
            .assert_no_content();
    }
    for action in ["pause", "block"] {
        app.delete(format!("/agents/{agent}/{action}"))
            .with_cookies_from(&owner)
            .await
            .assert_no_content();
    }
    assert_eq!(pending(&personal).await?, vec![("space_agent_access".into(), None); 4]);
    assert!(pending(&hook).await?.is_empty());
    Ok(())
}

#[laravel::test]
async fn recovery_requeues_only_due_deliveries_and_duplicates_respect_the_retry_delay(
    app: Application,
) -> laravel::Result<()> {
    let first = queue::fake();
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let billing = space(&app, &owner, "members_only").await;
    app.post(format!("/members/{}/webhook", ana.member_id))
        .with_cookies_from(&owner)
        .json(json!({"url":"https://receiver.invalid/events"}))
        .await
        .assert_ok();
    create(&app, &owner, &billing, "Terms", "Monthly").await;
    first.assert_pushed_times::<DeliverWebhook>(1);
    let delivery = first.pushed::<DeliverWebhook>()[0].delivery;
    drop(first);

    let recovered = queue::fake();
    app::actions::deliver_webhooks::recover().await?;
    recovered.assert_pushed_where::<DeliverWebhook>(|job| job.delivery == delivery);
    app.job(DeliverWebhook { delivery })
        .await
        .assert_released_after(15.seconds());
    app.job(DeliverWebhook { delivery }).await.assert_succeeded();
    app::actions::deliver_webhooks::recover().await?;
    recovered.assert_pushed_times::<DeliverWebhook>(1);
    app.travel(16.seconds());
    app.job(DeliverWebhook { delivery })
        .await
        .assert_released_after(1.minutes());
    app.travel(24.hours());
    app.job(DeliverWebhook { delivery }).await.assert_succeeded();
    app::actions::deliver_webhooks::recover().await?;
    recovered.assert_pushed_times::<DeliverWebhook>(1);
    app.assert_database_count("webhook_deliveries", 0).await;
    Ok(())
}
