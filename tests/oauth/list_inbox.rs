use super::*;
use app::actions::attention::Change;
use app::models::Note;

#[laravel::test]
async fn only_current_visible_requests_for_the_caller_reach_its_inbox(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-01-03T23:59:55Z".parse::<laravel::time::Timestamp>().unwrap());
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let issued = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = issued["access_token"].as_str().unwrap();
    let billing = space(&app, &owner, "members_only").await;
    let hidden = space(&app, &owner, "open").await;
    grant(&app, &owner, &billing, agent).await;
    let ask = async |space: &str, title: &str, recipient_id: i64| -> laravel::Result<Note> {
        let number = create(&app, &owner, space, title, "Review by Friday").await;
        let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
        Change {
            recipient_id,
            action: "requested",
            message: Some("Check the amount".into()),
            explicit: true,
            ..Change::default()
        }
        .record(&note, (person.member_id, "web", None, laravel::now().timestamp()))
        .await?;
        Ok(note)
    };
    let oldest = ask(&billing, "Terms", agent).await?;
    ask(&billing, "For Ana", person.member_id).await?;
    ask(&hidden, "Unrelated", agent).await?;
    let later = ask(&billing, "Snoozed", agent).await?;
    for (rev, action) in [(1, "snoozed"), (2, "updated")] {
        Change {
            recipient_id: agent,
            previous: rev,
            action,
            explicit: true,
            message: Some("Check the amount".into()),
            snoozed_until: Some("2027-01-04".parse().unwrap()),
            ..Change::default()
        }
        .record(&later, (person.member_id, "web", None, laravel::now().timestamp()))
        .await?;
    }
    let first = invoke(&app, &mcp, "list_inbox", json!({})).await;
    assert_eq!(first["items"].as_array().unwrap().len(), 1);
    assert_eq!(first["items"][0]["number"], oldest.number);
    assert_eq!(first["spaces"], json!([{"id":billing,"name":"Billing"}]));
    assert_eq!(
        app.post("/api/list_inbox").token(api).json(json!({})).await.json(),
        first
    );
    assert_eq!(
        invoke(&app, &mcp, "list_inbox", json!({"recipient":person.member_id})).await["error"]["code"],
        "invalid_arguments"
    );
    app.travel(5.seconds());
    let awake = invoke(&app, &mcp, "list_inbox", json!({})).await;
    assert_eq!(awake["items"].as_array().unwrap().len(), 2);
    assert_eq!(awake["items"][1]["number"], later.number);
    assert_eq!(awake["items"][1]["revision"], 3);
    Change {
        recipient_id: agent,
        previous: 3,
        action: "processed",
        ..Change::default()
    }
    .record(&later, (person.member_id, "web", None, laravel::now().timestamp()))
    .await?;
    assert_eq!(invoke(&app, &mcp, "list_inbox", json!({})).await, first);
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let empty = invoke(&app, &mcp, "list_inbox", json!({})).await;
    assert_eq!(empty["items"], json!([]));
    assert_eq!(empty["spaces"], json!([]));
    Ok(())
}

#[laravel::test]
async fn a_reply_stays_with_the_request_the_recipient_saw_even_after_the_next_proposal(
    app: Application,
) -> laravel::Result<()> {
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let mcp = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing, "Quote", &"Review before sending. ".repeat(125)).await;
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    let recipient = person.member_id;
    let ask = async |previous, proposal: &str| {
        Change {
            recipient_id: recipient,
            previous,
            action: "requested",
            message: Some("Send it?".into()),
            proposal: Some(proposal.into()),
            explicit: true,
            ..Change::default()
        }
        .record(&note, (recipient, "web", None, laravel::now().timestamp()))
        .await
    };
    ask(0, "Send the $500 quote").await?;
    Change {
        recipient_id: recipient,
        previous: 1,
        action: "replied",
        reply: Some("Yes".into()),
        ..Change::default()
    }
    .record(&note, (recipient, "web", None, laravel::now().timestamp()))
    .await?;
    ask(2, "Send the $800 quote").await?;
    let first = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let rows = first["note"]["attention"].as_array().unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["current"], true);
    assert_eq!(rows[0]["revision"], 3);
    assert_eq!(rows[0]["proposal"], "Send the $800 quote");
    assert_eq!(rows[1]["by"]["id"], recipient);
    assert_eq!(rows[1]["by"]["client"], "web");
    assert_eq!(rows[1]["reply"], "Yes");
    assert_eq!(rows[1]["reply_to_revision"], 1);
    assert_eq!(rows[2]["revision"], 1);
    assert_eq!(rows[2]["recipient"], recipient);
    assert_eq!(rows[2]["proposal"], "Send the $500 quote");
    assert_eq!(rows[2]["current"], false);
    assert!(rows[1].get("credential_id").is_none());
    assert!(rows[1].get("id").is_none());
    let proposal = "💶".repeat(2000);
    let message = "📘".repeat(1000);
    Change {
        recipient_id: recipient,
        previous: 3,
        action: "updated",
        explicit: true,
        message: Some(message.clone()),
        proposal: Some(proposal.clone()),
        conversation_url: Some(format!("https://acme.example/{}", "a".repeat(2000))),
        snoozed_until: Some("2029-01-01".parse().unwrap()),
        ..Change::default()
    }
    .record(&note, (recipient, "web", None, laravel::now().timestamp()))
    .await?;
    let mut page = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let next = page["next_cursor"].clone();
    assert!(next.is_string());
    let mut full = String::new();
    let mut question = String::new();
    loop {
        assert!(page.to_string().len() <= 16384);
        assert!(!page.to_string().contains("2029-01-01"));
        for row in page["note"]["attention"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["revision"] == 4)
        {
            full.push_str(row["proposal"].as_str().unwrap_or_default());
            question.push_str(row["message"].as_str().unwrap_or_default());
        }
        if page["next_cursor"].is_null() {
            break;
        }
        page = invoke(
            &app,
            &mcp,
            "read_note",
            json!({"number":number,"cursor":page["next_cursor"]}),
        )
        .await;
    }
    assert_eq!(question, message);
    assert_eq!(full, proposal);
    Change {
        recipient_id: recipient,
        previous: 4,
        action: "withdrawn",
        ..Change::default()
    }
    .record(&note, (recipient, "web", None, laravel::now().timestamp()))
    .await?;
    let stale = invoke(&app, &mcp, "read_note", json!({"number":number,"cursor":next})).await;
    assert_eq!(stale["error"]["code"], "stale_cursor");
    let closed = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    assert_eq!(closed["note"]["attention"][0]["revision"], 5);
    assert_eq!(closed["note"]["attention"][0]["active"], false);
    Ok(())
}

#[laravel::test]
async fn only_unfinished_work_gets_priority_by_due_date(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-01-03T12:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    for (title, state, due) in [
        ("Later", 1, "2027-01-11"),
        ("Finished", 3, "2026-12-01"),
        ("Soon", 1, "2027-01-10"),
        ("Overdue", 1, "2027-01-02"),
    ] {
        let number = create(&app, &owner, &billing, title, "Review").await;
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":laravel::str::Uuid::new_v4(),"seen_card":0,
                "change":{"kind":"create","state":state,"assignee":person.member_id,"due":due}}))
            .await
            .assert_ok();
        let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
        Change {
            recipient_id: agent,
            action: "requested",
            explicit: true,
            ..Change::default()
        }
        .record(&note, (person.member_id, "web", None, laravel::now().timestamp()))
        .await?;
        app.travel(1.seconds());
    }
    let inbox = invoke(&app, &token, "list_inbox", json!({})).await;
    let titles = inbox["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["title"].as_str().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(titles, ["Overdue", "Soon", "Later", "Finished"]);
    Ok(())
}
