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

async fn assign(app: &Application, owner: &TestResponse, space: &str, agent: i64) -> i64 {
    let response = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(owner)
        .json(
            json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Review terms","body":"Monthly","tags":[],
            "card":{"state":1,"assignee":agent}}),
        )
        .await;
    response.assert_ok();
    response.json()["number"].as_i64().unwrap()
}

async fn delivery(hook: &Value) -> laravel::Result<Uuid> {
    db::table("webhook_deliveries")
        .filter(col("webhook_id").eq(Uuid::parse_str(hook["id"].as_str().unwrap()).unwrap()))
        .value("delivery")
        .await
        .map(Option::unwrap)
}

#[laravel::test]
async fn agent_writes_and_access_changes_only_reach_the_personal_hook(app: Application) -> laravel::Result<()> {
    let queue = queue::fake().only::<DeliverWebhook>();
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let other = create_agent(&app, &owner).await;
    let mut spaces = Vec::new();
    for _ in 0..5 {
        let id = space(&app, &owner, "members_only").await;
        create_note::allow(&app, &owner, &id, agent).await;
        spaces.push(id);
    }
    let hook = register_hook(&app, &owner, agent).await;
    let personal = register_hook(&app, &owner, ana.member_id).await;
    for id in spaces {
        let created = invoke(
            &app,
            &token,
            "create_note",
            json!({"space":id,"title":"Terms","body":"Monthly"}),
        )
        .await;
        assert!(created["note"]["number"].is_number());
        grant(&app, &owner, &id, other).await;
    }
    assert_eq!(pending(&personal).await?.len(), 10);
    assert!(pending(&hook).await?.is_empty());
    queue.assert_pushed_times::<DeliverWebhook>(10);
    Ok(())
}

async fn writer(app: &Application, owner: &TestResponse, team: &str, client: &str) -> (i64, String, Value) {
    let id = create_agent(app, owner).await;
    create_note::allow(app, owner, team, id).await;
    (
        id,
        connect(app, owner, client, id).await,
        register_hook(app, owner, id).await,
    )
}

#[laravel::test]
async fn only_the_latest_direct_question_and_its_contributors_get_notices(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let team = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let (_, first, a) = writer(&app, &owner, &team, &client).await;
    let (_, second, b) = writer(&app, &owner, &team, &client).await;
    let (recipient, reader, c) = writer(&app, &owner, &team, &client).await;
    let (_, editor, d) = writer(&app, &owner, &team, &client).await;
    let number = create(&app, &owner, &team, "Terms", "Monthly").await;
    let change = async |token: &str, action: &str, mut args: Value| {
        args["number"] = json!(number);
        if action != "reply_attention" {
            args["recipient"] = json!(recipient);
        }
        let result = invoke(&app, token, action, args).await;
        assert!(result["attention"]["revision"].is_number(), "{result}");
    };
    change(&first, "request_attention", json!({"message":"Approve?"})).await;
    assert_eq!(pending(&c).await?, vec![("attention_changed".into(), Some(number))]);
    let original = delivery(&c).await?;
    change(
        &editor,
        "update_attention",
        json!({"revision":1,"conversation_url":"https://chat.example.org/terms"}),
    )
    .await;
    change(&editor, "update_attention", json!({"revision":2,"message":"Approve?"})).await;
    assert_eq!(delivery(&c).await?, original);
    change(
        &second,
        "update_attention",
        json!({"revision":3,"message":"Approve? Who signs?"}),
    )
    .await;
    assert_eq!(pending(&c).await?.len(), 1);
    assert_ne!(delivery(&c).await?, original);
    assert!(pending(&a).await?.is_empty() && pending(&b).await?.is_empty() && pending(&d).await?.is_empty());
    change(
        &reader,
        "reply_attention",
        json!({"revision":4,"text_version":1,"card_version":0,"reply":"Yes, Ana."}),
    )
    .await;
    for hook in [&a, &b] {
        assert_eq!(pending(hook).await?, vec![("replied".into(), Some(number))]);
    }
    assert!(pending(&c).await?.is_empty() && pending(&d).await?.is_empty());
    Ok(())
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
    let number = assign(&app, &owner, &open, agent).await;
    create(&app, &owner, &private, "Terms", "Private terms").await;
    let delivery = delivery(&hook).await?;
    queue.assert_pushed_where::<DeliverWebhook>(|job| job.delivery == delivery);
    assert_eq!(pending(&hook).await?, vec![("attention_changed".into(), Some(number))]);
    assert_eq!(
        pending(&personal).await?,
        vec![
            ("space_agent_access".into(), None),
            ("created".into(), Some(number)),
            ("attention_changed".into(), Some(number))
        ]
    );
    grant(&app, &owner, &private, agent).await;
    let other = assign(&app, &owner, &private, agent).await;
    app.delete(format!("/spaces/{open}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.job(DeliverWebhook { delivery }).await.assert_succeeded();
    assert_eq!(pending(&hook).await?, vec![("attention_changed".into(), Some(other))]);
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
    assign(&app, &owner, &billing, agent).await;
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
    assign(&app, &owner, &billing, agent).await;
    connect(&app, &owner, &client, agent).await;
    assert!(pending(&hook).await?.is_empty());
    assign(&app, &owner, &billing, agent).await;
    assert_eq!(pending(&hook).await?.len(), 1);
    db::table("credentials")
        .filter(col("agent_id").eq(agent) & col("revoked_at").is_null())
        .update(db::values! {expires_at:laravel::now().timestamp()+1.minutes()})
        .await?;
    app.travel(2.minutes());
    connect(&app, &owner, &client, agent).await;
    assert!(pending(&hook).await?.is_empty());
    let number = assign(&app, &owner, &billing, agent).await;
    assert_eq!(pending(&hook).await?, vec![("attention_changed".into(), Some(number))]);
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
    assign(&app, &owner, &open, agent).await;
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
#[laravel::test]
async fn a_reply_uses_only_the_current_question_and_assignment(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let team = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let (_, first, a) = writer(&app, &owner, &team, &client).await;
    let (_, second, b) = writer(&app, &owner, &team, &client).await;
    let (recipient, reader, c) = writer(&app, &owner, &team, &client).await;
    let created = invoke(
        &app,
        &first,
        "create_note",
        json!({"space":team,"title":"Terms","body":"Monthly","card":{"state":1,"assignee":recipient}}),
    )
    .await;
    let number = created["note"]["number"].as_i64().unwrap();
    let attention = async |token: &str, action: &str, revision: i32| {
        let mut args = json!({"number":number,"recipient":recipient,"revision":revision});
        if action == "request_attention" {
            args["message"] = json!("Approve?");
        }
        assert_eq!(
            invoke(&app, token, action, args).await["attention"]["revision"],
            revision + 1
        );
    };
    attention(&second, "request_attention", 1).await;
    attention(&second, "withdraw_attention", 2).await;
    assert_eq!(pending(&c).await?.len(), 1);
    attention(&first, "request_attention", 3).await;
    let reply = async |revision: i32, card: i32| {
        let result = invoke(
            &app,
            &reader,
            "reply_attention",
            json!({"number":number,"revision":revision,"text_version":1,"card_version":card,"reply":"Yes."}),
        )
        .await;
        assert_eq!(result["attention"]["revision"], revision + 1);
    };
    reply(4, 1).await;
    assert_eq!(pending(&a).await?, vec![("replied".into(), Some(number))]);
    assert!(pending(&b).await?.is_empty() && pending(&c).await?.is_empty());
    attention(&second, "request_attention", 5).await;
    reply(6, 1).await;
    assert_eq!(pending(&a).await?.len(), 1);
    assert_eq!(pending(&b).await?, vec![("replied".into(), Some(number))]);
    Ok(())
}

#[laravel::test]
async fn closing_or_trashing_a_request_stops_retries(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let team = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &team, agent).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let hook = register_hook(&app, &owner, agent).await;
    for end in ["process", "trash", "finish"] {
        let number = assign(&app, &owner, &team, agent).await;
        let delivery = delivery(&hook).await?;
        match end {
            "process" => assert_eq!(
                invoke(&app, &token, "process_attention", json!({"number":number,"revision":1})).await["attention"]["active"],
                false
            ),
            "trash" => {
                app.delete(format!("/notes/{number}"))
                    .with_cookies_from(&owner)
                    .await
                    .assert_no_content();
            }
            _ => {
                app.put(format!("/notes/{number}/card"))
                    .with_cookies_from(&owner)
                    .json(json!({"request":Uuid::new_v4(),"seen_card":1,"change":{"kind":"state","state":3}}))
                    .await
                    .assert_ok();
            }
        };
        assert!(pending(&hook).await?.is_empty());
        app.job(DeliverWebhook { delivery }).await.assert_succeeded();
    }
    Ok(())
}

#[laravel::test]
async fn withdrawing_a_question_does_not_repeat_an_already_delivered_assignment(
    app: Application,
) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let team = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let (_, sender, _) = writer(&app, &owner, &team, &client).await;
    let (recipient, _, hook) = writer(&app, &owner, &team, &client).await;
    let number = assign(&app, &owner, &team, recipient).await;
    let sent = delivery(&hook).await?;
    db::table("webhook_deliveries")
        .filter(col("delivery").eq(sent))
        .delete()
        .await?;
    let ask = invoke(
        &app,
        &sender,
        "request_attention",
        json!({"number":number,"recipient":recipient,"revision":1,"message":"Check the price?"}),
    )
    .await;
    assert_eq!(ask["attention"]["revision"], 2);
    assert_eq!(pending(&hook).await?.len(), 1);
    let withdrawn = invoke(
        &app,
        &sender,
        "withdraw_attention",
        json!({"number":number,"recipient":recipient,"revision":2}),
    )
    .await;
    assert_eq!(withdrawn["attention"]["active"], true);
    assert!(pending(&hook).await?.is_empty());
    Ok(())
}

#[laravel::test]
async fn snoozed_work_returns_once_on_its_latest_utc_date(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-01-03T12:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let initial = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let team = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let agent = create_agent(&app, &owner).await;
    create_note::allow(&app, &owner, &team, agent).await;
    let token = connect(&app, &owner, &client, agent).await;
    let hook = register_hook(&app, &owner, agent).await;
    let sender = create_agent(&app, &owner).await;
    create_note::allow(&app, &owner, &team, sender).await;
    let other = connect(&app, &owner, &client, sender).await;
    let number = create(&app, &owner, &team, "Terms", "Quarterly").await;
    let change = async |author: &str, action: &str, mut args: Value| {
        args["number"] = json!(number);
        if action != "snooze_attention" {
            args["recipient"] = json!(agent);
        }
        let result = invoke(&app, author, action, args).await;
        assert!(result["attention"]["revision"].is_number(), "{result}");
    };
    change(&other, "request_attention", json!({"message":"Approve?"})).await;
    let old = delivery(&hook).await?;
    change(&token, "snooze_attention", json!({"revision":1,"until":"2027-01-04"})).await;
    app.job(DeliverWebhook { delivery: old }).await.assert_succeeded();
    change(
        &other,
        "update_attention",
        json!({"revision":2,"message":"Approve the terms?"}),
    )
    .await;
    change(&token, "snooze_attention", json!({"revision":3,"until":"2027-01-06"})).await;
    change(
        &other,
        "update_attention",
        json!({"revision":4,"proposal":"Send the quarterly offer"}),
    )
    .await;
    initial.assert_pushed_times::<DeliverWebhook>(1);
    drop(initial);
    let due = queue::fake().only::<DeliverWebhook>();
    app.travel_to("2027-01-05T23:59:59Z".parse::<laravel::time::Timestamp>().unwrap());
    app::actions::deliver_webhooks::recover().await?;
    due.assert_nothing_pushed();
    app.travel(1.seconds());
    app::actions::deliver_webhooks::recover().await?;
    due.assert_pushed_times::<DeliverWebhook>(1);
    assert_eq!(pending(&hook).await?, vec![("attention_changed".into(), Some(number))]);
    let latest = delivery(&hook).await?;
    assert_ne!(latest, old);
    due.assert_pushed_where::<DeliverWebhook>(|job| job.delivery == latest);
    Ok(())
}

#[laravel::test]
async fn a_personal_save_or_a_closed_request_never_wakes_an_agent(app: Application) -> laravel::Result<()> {
    let _queue = queue::fake().only::<DeliverWebhook>();
    let owner = support::sign_in(&app, &support::community().await?).await;
    let team = space(&app, &owner, "members_only").await;
    let (agent, token, hook) = writer(&app, &owner, &team, &register(&app).await).await;
    let snooze = async |number: i64, revision: i32, until: laravel::time::civil::Date| {
        let result = invoke(
            &app,
            &token,
            "snooze_attention",
            json!({"number":number,"revision":revision,"until":until.to_string()}),
        )
        .await;
        assert_eq!(result["attention"]["revision"], revision + 1);
    };
    let today = laravel::time::today();
    let tomorrow = today.tomorrow().unwrap();
    let mine = create(&app, &owner, &team, "Reminder", "Personal").await;
    invoke(
        &app,
        &token,
        "request_attention",
        json!({"number":mine,"recipient":agent}),
    )
    .await;
    snooze(mine, 1, tomorrow).await;
    assert!(pending(&hook).await?.is_empty());
    let number = assign(&app, &owner, &team, agent).await;
    snooze(number, 1, tomorrow).await;
    assert_eq!(pending(&hook).await?.len(), 1);
    snooze(number, 2, today).await;
    assert!(pending(&hook).await?.is_empty());
    snooze(number, 3, tomorrow).await;
    assert_eq!(pending(&hook).await?.len(), 1);
    invoke(&app, &token, "process_attention", json!({"number":number,"revision":4})).await;
    assert!(pending(&hook).await?.is_empty());
    Ok(())
}
