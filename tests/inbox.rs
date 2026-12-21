mod note_support;
mod support;

use app::actions::attention::Change;
use app::models::{AttentionRevision, Note};
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use note_support::{acme, space};
use serde_json::Value;

async fn assign(
    app: &Application,
    author: &TestResponse,
    space: &str,
    recipient: i64,
    due: Option<&str>,
) -> laravel::Result<Note> {
    let created = app.post(format!("/spaces/{space}/notes")).with_cookies_from(author)
        .json(json!({"request": Uuid::new_v4(), "opening": Uuid::new_v4(), "title": "Quote", "body": "For 500 copies", "tags": [],
            "card":{"state":1,"assignee":recipient,"due":due}})).await;
    created.assert_ok();
    Note::query()
        .filter(Note::number.eq(created.json()["number"].as_i64().unwrap()))
        .first_or_fail()
        .await
}

async fn inbox(app: &Application, viewer: &TestResponse, number: i64) -> Value {
    let response = app
        .get(format!("/inbox?number={number}"))
        .with_cookies_from(viewer)
        .await;
    response.assert_ok();
    response.json()
}

#[laravel::test]
async fn inbox_card_choices_follow_current_space_membership(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    note_support::join(&app, &a.li, &a.billing).await;
    let selected = inbox(&app, &a.li, note.number).await;
    let editing = &selected["note"];
    assert_eq!(editing["space"], a.billing);
    assert_eq!(editing["can_write"], true);
    assert_eq!(editing["states"][0]["id"], 1);
    let choices = editing["assignees"].as_array().unwrap();
    assert!(choices.iter().any(|member| member["id"] == a.li_id));
    assert!(choices.iter().any(|member| member["name"] == "Marta Ruiz"));

    app.delete(format!("/spaces/{}/membership", a.billing))
        .with_cookies_from(&a.li)
        .await
        .assert_successful();
    let reading = inbox(&app, &a.li, note.number).await;
    assert_eq!(reading["note"]["can_write"], false);
    assert_eq!(reading["note"]["assignees"], json!([]));
    assert_eq!(reading["note"]["body"], "For 500 copies");
    Ok(())
}

#[laravel::test]
async fn clearing_the_request_i_read_leaves_the_card_and_other_recipients_alone(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    let path = format!("/inbox/{}", note.number);
    let clear = async |revision: i32| {
        app.delete(&path)
            .with_cookies_from(&a.li)
            .json(json!({"revision":revision,"person":a.li_id}))
            .await
    };
    app.delete(&path)
        .json(json!({"revision":1,"person":a.li_id}))
        .await
        .assert_unauthorized();
    let before = inbox(&app, &a.li, note.number).await;
    assert_eq!(before["rows"][0]["sender"]["name"], "Marta Ruiz");
    assert_eq!(before["note"]["body"], "For 500 copies");
    let ask = async |recipient_id, previous| {
        Change {
            recipient_id,
            previous,
            action: "requested",
            assigned: previous == 1,
            explicit: true,
            message: Some("Send it?".into()),
            conversation_url: Some("https://example.org/chat".into()),
            ..Change::default()
        }
        .record(&note, (note.created_by, "web", None, laravel::now().timestamp()))
        .await
    };
    ask(a.li_id, 1).await?;
    ask(note.created_by, 0).await?;
    clear(0).await.assert_unprocessable();
    clear(1).await.assert_status(409);
    let both = inbox(&app, &a.li, note.number).await;
    assert_eq!(both["rows"].as_array().unwrap().len(), 1);
    assert_eq!(both["rows"][0]["message"], "Send it?");
    assert_eq!(both["rows"][0]["assigned"], true);
    assert_eq!(both["rows"][0]["conversation_url"], "https://example.org/chat");
    app.delete(&path)
        .with_cookies_from(&a.marta)
        .json(json!({"person":a.li_id,"revision":2}))
        .await
        .assert_not_found();
    clear(2).await.assert_no_content();
    clear(2).await.assert_status(409);
    clear(3).await.assert_status(409);
    assert_eq!(inbox(&app, &a.li, note.number).await["rows"], json!([]));
    assert_eq!(inbox(&app, &a.marta, note.number).await["rows"][0]["revision"], 1);
    let latest = AttentionRevision::latest(note.id, a.li_id).await?.unwrap();
    assert_eq!(
        (
            latest.revision,
            latest.action.as_str(),
            latest.author_id,
            latest.client.as_str()
        ),
        (3, "processed", a.li_id, "web")
    );
    let kept = Note::query()
        .filter(Note::number.eq(note.number))
        .first_or_fail()
        .await?;
    assert_eq!(
        (kept.assignee, kept.state, kept.body, kept.card_version),
        (Some(a.li_id), Some(1), note.body, 1)
    );
    Ok(())
}

#[laravel::test]
async fn only_visible_requests_survive_ranking_selection_and_revocation(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-01-03T12:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let a = acme(&app).await?;
    let private = space(&app, &a.marta, "Partners", "members_only").await;
    app.post(format!("/spaces/{private}/people"))
        .with_cookies_from(&a.marta)
        .json(json!({"person":a.li_id}))
        .await
        .assert_successful();
    note_support::join(&app, &a.li, &a.billing).await;
    let oldest = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    let later = assign(&app, &a.marta, &a.billing, a.li_id, Some("2027-01-11")).await?;
    let soon = assign(&app, &a.marta, &a.billing, a.li_id, Some("2027-01-10")).await?;
    let overdue = assign(&app, &a.marta, &private, a.li_id, Some("2027-01-02")).await?;
    let numbers = |v: &Value| {
        v["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["number"].as_i64().unwrap())
            .collect::<Vec<_>>()
    };
    let all = inbox(&app, &a.li, oldest.number).await;
    assert_eq!(
        numbers(&all),
        [overdue.number, soon.number, oldest.number, later.number]
    );
    assert_eq!(all["note"]["number"], oldest.number);
    assert_eq!(inbox(&app, &a.marta, oldest.number).await["rows"], json!([]));
    Change {
        recipient_id: a.li_id,
        previous: 1,
        action: "snoozed",
        assigned: true,
        snoozed_until: Some("2027-01-04".parse().unwrap()),
        ..Change::default()
    }
    .record(&soon, (a.li_id, "web", None, laravel::now().timestamp()))
    .await?;
    app.delete(format!("/spaces/{private}/people/{}", a.li_id))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    let visible = inbox(&app, &a.li, overdue.number).await;
    assert_eq!(numbers(&visible), [oldest.number, later.number]);
    assert_eq!(visible, inbox(&app, &a.li, soon.number).await);
    assert_eq!(visible, inbox(&app, &a.li, 999999).await);
    app.delete(format!("/inbox/{}", overdue.number))
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":1}))
        .await
        .assert_not_found();
    app.delete(format!("/notes/{}", oldest.number))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    assert_eq!(
        inbox(&app, &a.li, oldest.number).await,
        inbox(&app, &a.li, 999999).await
    );
    app.delete(format!("/inbox/{}", oldest.number))
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":1}))
        .await
        .assert_not_found();
    app.travel(1.days());
    let awake = inbox(&app, &a.li, soon.number).await;
    assert_eq!(awake["rows"][0]["sender"]["name"], "Marta Ruiz");
    assert_eq!(awake["rows"][0]["number"], soon.number);
    Ok(())
}

#[laravel::test]
async fn saving_for_later_needs_write_access_and_the_last_revision_even_after_clearing(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    let path = format!("/inbox/{}", note.number);
    let save = async |revision: i32| {
        app.post(&path)
            .with_cookies_from(&a.li)
            .json(json!({"person":a.li_id,"revision":revision}))
            .await
    };
    save(1).await.assert_forbidden();
    note_support::join(&app, &a.li, &a.billing).await;
    save(1).await.assert_status(409);
    app.delete(&path)
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":1}))
        .await
        .assert_no_content();
    app.get(format!("/notes/{}", note.number))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .equals("note.inbox.active", false)
        .equals("note.inbox.revision", 2);
    save(0).await.assert_status(409);
    save(2).await.assert_no_content();
    save(3).await.assert_status(409);
    let saved = inbox(&app, &a.li, note.number).await;
    assert_eq!(saved["rows"].as_array().unwrap().len(), 1);
    assert_eq!(saved["rows"][0]["sender"]["id"], a.li_id);
    assert_eq!(saved["rows"][0]["revision"], 3);
    assert_eq!(saved["note"]["card"]["value"]["assignee"]["id"], a.li_id);
    Ok(())
}

#[laravel::test]
async fn a_reader_can_reschedule_only_their_own_open_request_and_keep_the_question(
    app: Application,
) -> laravel::Result<()> {
    app.travel_to("2027-01-03T12:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let a = acme(&app).await?;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, Some("2027-01-02")).await?;
    let path = format!("/inbox/{}", note.number);
    let snooze = async |revision: i32, until: &str| {
        app.put(&path)
            .with_cookies_from(&a.li)
            .json(json!({"person":a.li_id,"revision":revision,"until":until}))
            .await
    };
    app.put(&path)
        .with_cookies_from(&a.marta)
        .json(json!({"person":a.li_id,"revision":1,"until":"2027-01-05"}))
        .await
        .assert_not_found();
    snooze(1, "2027-01-02").await.assert_unprocessable();
    snooze(1, "2027-02-29").await.assert_unprocessable();
    Change {
        recipient_id: a.li_id,
        previous: 1,
        action: "requested",
        assigned: true,
        explicit: true,
        message: Some("Ready?".into()),
        proposal: Some("Print".into()),
        conversation_url: Some("https://example.org/chat".into()),
        ..Change::default()
    }
    .record(&note, (note.created_by, "web", None, laravel::now().timestamp()))
    .await?;
    snooze(1, "2027-01-05").await.assert_status(409);
    snooze(2, "2027-01-05").await.assert_no_content();
    let later = inbox(&app, &a.li, note.number).await;
    assert_eq!(later["rows"], json!([]));
    assert_eq!(later["note"], Value::Null);
    assert_eq!(later["snoozed"][0]["until"], "2027-01-05");
    assert_eq!(later["snoozed"][0]["due"], "2027-01-02");
    app.get(format!("/notes/{}", note.number))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .equals("note.inbox.until", "2027-01-05")
        .equals("note.inbox.person", a.li_id)
        .equals("note.can_write", false);
    app.travel(1.days());
    snooze(3, "2027-01-04").await.assert_unprocessable();
    snooze(3, "week").await.assert_no_content();
    let expanded = app
        .get(format!("/inbox?later=true&number={}", note.number))
        .with_cookies_from(&a.li)
        .await
        .json();
    assert_eq!(expanded["note"]["body"], "For 500 copies");
    assert_eq!(expanded["snoozed"][0]["until"], "2027-01-11");
    snooze(4, "now").await.assert_no_content();
    let current = inbox(&app, &a.li, note.number).await;
    let row = &current["rows"][0];
    assert_eq!(row["until"], Value::Null);
    assert_eq!(row["sender"]["name"], "Marta Ruiz");
    assert_eq!(row["assigned"], true);
    assert_eq!(row["message"], "Ready?");
    assert_eq!(row["proposal"], "Print");
    assert_eq!(row["conversation_url"], "https://example.org/chat");
    app.delete(&path)
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":5}))
        .await
        .assert_no_content();
    snooze(6, "2027-01-08").await.assert_status(409);
    Ok(())
}

#[laravel::test]
async fn replying_requires_edit_access_and_the_exact_request_text_and_card(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    let path = format!("/inbox/{}/reply", note.number);
    let payload = json!({"person":a.li_id,"revision":1,"text_version":1,"card_version":1,"reply":"Yes"});
    let send = async |data: Value| app.post(&path).with_cookies_from(&a.li).json(data).await;
    app.post(&path).json(payload.clone()).await.assert_unauthorized();
    send(payload.clone()).await.assert_forbidden();
    note_support::join(&app, &a.li, &a.billing).await;
    app.post(&path)
        .with_cookies_from(&a.marta)
        .json(payload.clone())
        .await
        .assert_not_found();
    for value in ["  ".into(), "a\0b".into(), "a".repeat(1001)] {
        let mut data = payload.clone();
        data["reply"] = json!(value);
        send(data).await.assert_unprocessable();
    }
    for (key, value) in [
        ("text_version", json!(2)),
        ("card_version", json!(0)),
        ("revision", json!(2)),
        ("proposal", json!("Send it")),
    ] {
        let mut data = payload.clone();
        data[key] = value;
        send(data).await.assert_status(409);
    }
    send(payload.clone()).await.assert_no_content();
    send(payload).await.assert_status(409);
    let reply = AttentionRevision::latest(note.id, a.li_id).await?.unwrap();
    assert_eq!(
        (
            reply.reply_to_revision,
            reply.author_id,
            reply.client.as_str(),
            reply.active
        ),
        (Some(1), a.li_id, "web", false)
    );
    Ok(())
}

#[laravel::test]
async fn a_snoozed_proposal_keeps_each_author_and_the_answer_in_note_history(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    note_support::join(&app, &a.li, &a.billing).await;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    let path = format!("/inbox/{}", note.number);
    let ask = async |recipient_id, previous, proposal: &str| {
        Change {
            recipient_id,
            previous,
            action: if previous == 2 { "updated" } else { "requested" },
            explicit: true,
            assigned: recipient_id == a.li_id,
            message: Some("Send it?".into()),
            proposal: Some(proposal.into()),
            ..Change::default()
        }
        .record(&note, (note.created_by, "web", None, laravel::now().timestamp()))
        .await
    };
    ask(note.created_by, 0, "$500").await?;
    ask(a.li_id, 1, "$500").await?;
    let propose = async |revision: i32, proposal: &str| {
        app.post(format!("{path}/reply")).with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":revision,"text_version":1,"card_version":1,"proposal":proposal,"reply":"Yes, send it."})).await
    };
    ask(a.li_id, 2, " $800 ").await?;
    propose(2, "$500").await.assert_status(409);
    propose(3, "$500").await.assert_status(409);
    app.put(&path)
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":3,"until":"tomorrow"}))
        .await
        .assert_no_content();
    app.get(format!("/notes/{}", note.number))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .equals("note.inbox.request.sender.name", "Marta Ruiz")
        .equals("note.inbox.request.proposal", " $800 ");
    propose(4, " $800 ").await.assert_no_content();
    let history = app
        .get(format!("/notes/{}/versions", note.number))
        .with_cookies_from(&a.marta)
        .await;
    history.assert_ok();
    let entries = history.json()["requests"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["recipient"] == a.li_id)
        .cloned()
        .collect::<Vec<_>>();
    assert_eq!(entries.len(), 5);
    assert_eq!(entries[0]["by"]["name"], "Marta Ruiz");
    assert_eq!(entries[1]["proposal"], "$500");
    assert_eq!(entries[2]["action"], "updated");
    assert_eq!(entries[3]["action"], "snoozed");
    assert_eq!(entries[3]["proposal"], " $800 ");
    assert!(entries[3].get("snoozed_until").is_none());
    assert_eq!(entries[4]["reply"], "Yes, send it.");
    assert_eq!(entries[4]["reply_to_revision"], 4);
    assert_eq!(entries[4]["by"]["client"], "web");
    assert_ne!(entries[4]["by"]["name"], "Marta Ruiz");
    assert!(entries[4]["at"].is_string());
    assert_eq!(history.json()["current"]["body"], note.body);
    assert_eq!(inbox(&app, &a.marta, note.number).await["rows"][0]["revision"], 1);
    assert_eq!(
        Note::query()
            .filter(Note::id.eq(note.id))
            .first_or_fail()
            .await?
            .assignee,
        Some(a.li_id)
    );
    Ok(())
}

#[laravel::test]
async fn withdrawing_a_question_ends_its_draft_even_when_the_assignment_stays(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let note = assign(&app, &a.marta, &a.billing, a.li_id, None).await?;
    let revise = async |action, previous| {
        Change {
            recipient_id: a.li_id,
            previous,
            action,
            assigned: true,
            explicit: action != "withdrawn",
            message: (action != "withdrawn").then(|| "Send it?".into()),
            ..Change::default()
        }
        .record(&note, (note.created_by, "web", None, laravel::now().timestamp()))
        .await
    };
    let row = async || inbox(&app, &a.li, note.number).await["rows"][0].clone();
    revise("requested", 1).await?;
    let first = row().await;
    revise("updated", 2).await?;
    assert_eq!(first["start_revision"], row().await["start_revision"]);
    revise("withdrawn", 3).await?;
    let assignment = row().await;
    assert_eq!(assignment["assigned"], true);
    assert_ne!(first["start_revision"], assignment["start_revision"]);
    revise("requested", 4).await?;
    assert_ne!(first["start_revision"], row().await["start_revision"]);
    let expected = inbox(&app, &a.li, note.number).await;
    let home = app.get("/").with_cookies_from(&a.li).await;
    home.assert_header("cache-control", "private, no-store");
    let version = home.assert_inertia().component("Home").page().version.clone();
    home.assert_inertia()
        .component("Home")
        .missing("inbox")
        .flash("inbox", expected);
    app.get("/")
        .with_cookies_from(&a.li)
        .header("x-inertia", "true")
        .header("x-inertia-version", &version)
        .header("x-inertia-partial-component", "Home")
        .header("x-inertia-partial-data", "spaces")
        .await
        .assert_inertia()
        .component("Home")
        .missing_flash("inbox");
    app.get("/")
        .with_cookies_from(&a.li)
        .header("x-inertia", "true")
        .header("x-inertia-version", &version)
        .header("purpose", "prefetch")
        .await
        .assert_inertia()
        .component("Home")
        .missing_flash("inbox");
    Ok(())
}
