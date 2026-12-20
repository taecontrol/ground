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
