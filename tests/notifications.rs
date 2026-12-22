mod note_support;
mod support;

use app::access::{self, Evidence, Refusal};
use app::actions::attention::Change;
use app::actions::notifications::{WriteNotification, current_sender};
use app::jobs::SendNotification;
use app::models::Note;
use app::support::locale::Locale;
use laravel::db::{self, col};
use laravel::queue;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use note_support::{Acme, acme, join, space};
use serde_json::Value;

const DEVICE_KEY: &str = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const DEVICE_SECRET: &str = "BTBZMqHH6r4Tts7J_aSIgg";

async fn turn_on(app: &Application, viewer: &TestResponse, endpoint: &str) -> laravel::Result<TestResponse> {
    Ok(app
        .put("/account/notifications")
        .with_cookies_from(viewer)
        .header("accept-language", "es")
        .json(json!({
            "endpoint": endpoint,
            "device_key": DEVICE_KEY,
            "device_secret": DEVICE_SECRET,
            "sender_key": current_sender()?.public_key(),
        }))
        .await)
}

async fn prop(app: &Application, viewer: &TestResponse, path: &str, name: &str) -> Value {
    let page = app.get(path).with_cookies_from(viewer).await;
    page.assert_inertia().page().props[name].clone()
}

async fn standing(app: &Application, viewer: &TestResponse) -> Value {
    prop(app, viewer, "/account", "notifications").await["on"].clone()
}

async fn note(app: &Application, author: &TestResponse, space: &str) -> laravel::Result<Note> {
    let created = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(author)
        .json(json!({"request": Uuid::new_v4(), "opening": Uuid::new_v4(), "title": "Quote", "body": "", "tags": []}))
        .await;
    created.assert_ok();
    Note::query()
        .filter(Note::number.eq(created.json()["number"].as_i64().unwrap()))
        .first_or_fail()
        .await
}

async fn change(note: &Note, author: i64, recipient: i64, previous: i32, action: &'static str) -> laravel::Result<i64> {
    let revision = Change {
        recipient_id: recipient,
        previous,
        action,
        explicit: action != "processed",
        ..Change::default()
    }
    .record(note, (author, "web", None, laravel::now().timestamp()))
    .await?;
    Ok(revision.id)
}

async fn notification(revision: i64) -> laravel::Result<Option<Value>> {
    let (session, person, started_at) = db::table("push_subscriptions")
        .select(["session_id", "person_id", "started_at"])
        .sole::<(String, i64, i64)>()
        .await?;
    let evidence = Evidence::PersonSession {
        person,
        session,
        started_at: Some(started_at),
        confirmation: None,
    };
    let written = access::execute(
        evidence,
        WriteNotification {
            revision,
            locale: Locale::En,
        },
    )
    .await?;
    Ok(written.map(|notification| json!(notification)))
}

async fn li_with_a_device(app: &Application) -> laravel::Result<Acme> {
    let a = acme(app).await?;
    join(app, &a.li, &a.billing).await;
    turn_on(app, &a.li, "https://push.example/li")
        .await?
        .assert_no_content();
    Ok(a)
}

#[laravel::test]
async fn a_device_belongs_to_the_last_session_that_turned_it_on(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    app.put("/account/notifications")
        .json(json!({}))
        .await
        .assert_unauthorized();
    assert_eq!(standing(&app, &a.li).await, false);

    turn_on(&app, &a.li, "https://push.example/shared")
        .await?
        .assert_no_content();
    assert_eq!(standing(&app, &a.li).await, true);
    let (stored, locale): (String, String) = db::table("push_subscriptions")
        .select(["destination", "locale"])
        .sole()
        .await?;
    assert!(!stored.contains("push.example"));
    assert_eq!(locale, "es");

    turn_on(&app, &a.marta, "https://push.example/shared")
        .await?
        .assert_no_content();
    assert_eq!(standing(&app, &a.li).await, false);
    assert_eq!(standing(&app, &a.marta).await, true);

    turn_on(&app, &a.li, "https://push.example/li")
        .await?
        .assert_no_content();
    assert_eq!(standing(&app, &a.marta).await, true);

    app.delete("/account/notifications")
        .with_cookies_from(&a.li)
        .await
        .assert_no_content();
    assert_eq!(standing(&app, &a.marta).await, true);

    assert_eq!(standing(&app, &a.li).await, false);

    app.post("/sign-out").with_cookies_from(&a.marta).await;
    assert_eq!(db::table("push_subscriptions").count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn only_a_secure_push_address_with_usable_keys_is_kept(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let sender_key = current_sender()?.public_key();
    let valid = json!({
        "endpoint": "https://push.example/li", "device_key": DEVICE_KEY,
        "device_secret": DEVICE_SECRET, "sender_key": sender_key,
    });
    for (field, value) in [
        ("endpoint", "http://push.example/li"),
        ("endpoint", "https://user:secret@push.example/li"),
        ("device_key", DEVICE_SECRET),
        ("device_secret", DEVICE_KEY),
        ("sender_key", DEVICE_KEY),
    ] {
        let mut device = valid.clone();
        device[field] = json!(value);
        app.put("/account/notifications")
            .with_cookies_from(&a.li)
            .json(device)
            .await
            .assert_unprocessable();
    }
    assert_eq!(db::table("push_subscriptions").count().await?, 0);
    Ok(())
}

#[laravel::test]
async fn only_being_asked_by_someone_else_sends_a_notification(app: Application) -> laravel::Result<()> {
    let a = li_with_a_device(&app).await?;
    let note = note(&app, &a.marta, &a.billing).await?;
    let queue = queue::fake().only::<SendNotification>();

    change(&note, a.li_id, a.li_id, 0, "requested").await?;
    change(&note, note.created_by, a.li_id, 1, "updated").await?;
    change(&note, note.created_by, note.created_by, 0, "requested").await?;
    change(&note, a.li_id, note.created_by, 1, "requested").await?;
    queue.assert_not_pushed::<SendNotification>();

    let asked = change(&note, note.created_by, a.li_id, 2, "requested").await?;
    queue.assert_pushed_times::<SendNotification>(1);
    queue.assert_pushed_where::<SendNotification>(move |job| job.revision == asked);
    Ok(())
}

#[laravel::test]
async fn a_notification_names_who_asks_and_how_many_notes_wait_but_not_the_note(
    app: Application,
) -> laravel::Result<()> {
    let a = li_with_a_device(&app).await?;
    let first = note(&app, &a.marta, &a.billing).await?;
    let second = note(&app, &a.marta, &a.billing).await?;
    let marta = first.created_by;

    let one = change(&first, marta, a.li_id, 0, "requested").await?;
    let sent = notification(one).await?.expect("the request waits");
    assert_eq!(sent["title"], "Marta Ruiz needs you");
    assert_eq!(sent["body"], "1 note waits in your Inbox");
    assert_eq!(sent["path"], format!("/notes/{}", first.number));
    assert!(!sent.to_string().contains("Quote"));

    let two = change(&second, marta, a.li_id, 0, "requested").await?;
    assert_eq!(notification(one).await?, None);
    let sent = notification(two).await?.expect("the newest request waits");
    assert_eq!(sent["waiting"], 2);
    assert_eq!(sent["body"], "2 notes wait in your Inbox");

    let home = app.get("/").with_cookies_from(&a.li).await;
    let version = home.assert_inertia().page().version.clone();
    let partial = app
        .get("/")
        .with_cookies_from(&a.li)
        .header("x-inertia", "true")
        .header("x-inertia-version", &version)
        .header("x-inertia-partial-component", "Home")
        .header("x-inertia-partial-data", "spaces")
        .await;
    assert_eq!(partial.assert_inertia().page().props["waiting"], 2);

    change(&second, a.li_id, a.li_id, 1, "processed").await?;
    assert_eq!(notification(two).await?, None);
    Ok(())
}

#[laravel::test]
async fn an_assignment_taken_back_says_nothing_while_my_own_reminder_stays(app: Application) -> laravel::Result<()> {
    let a = li_with_a_device(&app).await?;
    let note = note(&app, &a.marta, &a.billing).await?;
    let marta = note.created_by;
    change(&note, a.li_id, a.li_id, 0, "saved").await?;
    let mut assigned = Change {
        recipient_id: a.li_id,
        previous: 1,
        action: "assigned",
        assigned: true,
        explicit: true,
        ..Change::default()
    };
    let stamp = (marta, "web", None, laravel::now().timestamp());
    let asked = assigned.record(&note, stamp).await?.id;
    assert!(notification(asked).await?.is_some());

    assigned = Change {
        recipient_id: a.li_id,
        previous: 2,
        action: "unassigned",
        explicit: true,
        ..Change::default()
    };
    assigned.record(&note, stamp).await?;
    assert_eq!(notification(asked).await?, None);
    Ok(())
}

#[laravel::test]
async fn changing_the_language_never_turns_a_device_on(app: Application) -> laravel::Result<()> {
    let a = li_with_a_device(&app).await?;
    let devices = async || {
        db::table("push_subscriptions")
            .select(["id", "locale"])
            .get::<(i64, String)>()
            .await
    };
    let before = devices().await?;
    for viewer in [&a.li, &a.marta] {
        app.put("/account/notifications/language")
            .with_cookies_from(viewer)
            .header("accept-language", "en")
            .await
            .assert_no_content();
    }
    assert_eq!(devices().await?, [(before[0].0, "en".to_owned())]);
    Ok(())
}

#[laravel::test]
async fn a_notification_says_nothing_once_the_space_or_the_session_is_out_of_reach(
    app: Application,
) -> laravel::Result<()> {
    let a = li_with_a_device(&app).await?;
    let private = space(&app, &a.marta, "Board", "members_only").await;
    let hidden = note(&app, &a.marta, &private).await?;
    let shown = note(&app, &a.marta, &a.billing).await?;
    let marta = shown.created_by;

    let unreachable = change(&hidden, marta, a.li_id, 0, "requested").await?;
    assert_eq!(notification(unreachable).await?, None);

    let asked = change(&shown, marta, a.li_id, 0, "requested").await?;
    assert_eq!(notification(asked).await?.expect("the request waits")["waiting"], 1);

    db::table("sessions")
        .filter(col("id").is_in(db::table("push_subscriptions").select(["session_id"])))
        .update(db::values! { last_activity: laravel::now().timestamp() - *laravel::config().session.lifetime - std::time::Duration::from_secs(60) })
        .await?;
    let refused = notification(asked).await.expect_err("the session is over");
    assert!(matches!(refused.downcast_ref(), Some(Refusal::SignedOut)));
    Ok(())
}
