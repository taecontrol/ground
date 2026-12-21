use super::*;
use laravel::str::Uuid;

fn start() -> Value {
    json!({"since":"2020-01-01T00:00:00Z"})
}

async fn changes(app: &Application, token: &str, args: Value) -> Value {
    invoke(app, token, "list_changes", args).await
}

async fn create(app: &Application, owner: &TestResponse, space: &str) -> i64 {
    let result = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(owner)
        .json(
            json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Terms","body":"Private terms","tags":[]}),
        )
        .await;
    result.assert_ok();
    result.json()["number"].as_i64().unwrap()
}

#[laravel::test]
async fn one_creation_survives_retries_and_both_connections_can_resume(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let code = approve(&app, &owner, &prompt(&app, &owner, &client, "api").await, agent).await;
    let credentials = exchange(&app, &client, &code, "api", VERIFIER).await.json();
    let api = credentials["access_token"].as_str().unwrap();
    let billing = space(&app, &owner, "members_only").await;
    app.put(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .json(json!({"access":"write"}))
        .await
        .assert_no_content();
    let empty = changes(&app, &mcp, start()).await;
    assert_eq!(empty["changes"], json!([]));
    assert_eq!(empty["caught_up"], true);
    assert_eq!(empty["spaces"][0]["id"], billing);
    let input = json!({"space":billing,"title":"Terms","body":"Confidential","retry_key":Uuid::new_v4()});
    let first = invoke(&app, &mcp, "create_note", input.clone()).await;
    app.post("/api/create_note").token(api).json(input).await.assert_ok();
    let result = app
        .post("/api/list_changes")
        .token(api)
        .json(json!({"cursor":empty["next_cursor"]}))
        .await;
    result.assert_ok();
    let page = result.json();
    assert_eq!(page["changes"], changes(&app, &mcp, start()).await["changes"]);
    assert_eq!(page["changes"].as_array().unwrap().len(), 1);
    let line = &page["changes"][0];
    assert_eq!(line["number"], first["note"]["number"]);
    assert_eq!(line["kind"], "created");
    assert_eq!(line["by"]["client"], "Atlas");
    let note = invoke(&app, &mcp, "read_note", json!({"number":line["number"]})).await;
    assert_eq!(line["at"], note["note"]["created_at"]);
    assert!(!page.to_string().contains("Confidential"));
    let future = changes(&app, &mcp, json!({"since":"9999-12-31T23:59:59Z"})).await;
    assert_eq!(future["error"], Value::Null);
    assert_eq!(future["changes"], json!([]));
    assert_eq!(future["caught_up"], true);
    let other = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &client, other).await;
    let invalid = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    assert_eq!(invalid["error"]["code"], "stale_cursor");
    assert_eq!(invalid, changes(&app, &mcp, json!({"cursor":"broken"})).await);
    for bad in [
        json!({}),
        json!({"since":"2026-12-01"}),
        json!({"since":"2026-12-19T12:34Z"}),
        json!({"since":"2026-12-19X12:34:00Z"}),
        json!({"cursor":"abc","since":"2020-01-01T00:00:00Z"}),
    ] {
        assert_eq!(changes(&app, &mcp, bad).await["error"]["code"], "invalid_arguments");
    }
    Ok(())
}

#[laravel::test]
async fn trash_hides_changes_and_purge_removes_even_the_old_pages(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let trash = format!("/spaces/{billing}/trash/{number}");
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let page = changes(&app, &token, start()).await;
    assert_eq!(page["changes"].as_array().unwrap().len(), 1);
    assert_eq!(page["changes"][0]["kind"], "note_trashed");
    app.put(&trash).with_cookies_from(&owner).await.assert_no_content();
    let restored = changes(&app, &token, start()).await;
    assert_eq!(restored["changes"][0]["kind"], "created");
    assert_eq!(restored["changes"][2]["kind"], "note_restored");
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(&trash).with_cookies_from(&owner).await.assert_no_content();
    let page = changes(&app, &token, start()).await;
    let line = &page["changes"][0];
    assert_eq!(
        page["changes"],
        json!([{"kind":"note_purged","space":billing,"number":number,"by":{"name":"Ana Morales","kind":"person"},"at":line["at"]}])
    );
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let hidden = changes(&app, &token, start()).await;
    assert_eq!(hidden["changes"], json!([]));
    assert_eq!(hidden["spaces"], json!([]));
    Ok(())
}

#[laravel::test]
async fn the_window_groups_moves_before_paging_and_excludes_later_commits(app: Application) -> laravel::Result<()> {
    app.travel_to("2026-12-19T23:59:55Z".parse::<laravel::time::Timestamp>().unwrap());
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let update = async |version: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":version,"change":change}))
            .await
            .assert_ok();
    };
    update(0, json!({"kind":"create","state":1,"assignee":agent})).await;
    update(1, json!({"kind":"state","state":2})).await;
    update(2, json!({"kind":"state","state":2})).await;
    for _ in 0..88 {
        create(&app, &owner, &billing).await;
    }
    update(2, json!({"kind":"date","due":"2027-01-20"})).await;
    update(3, json!({"kind":"state","state":3})).await;
    let first = changes(&app, &token, json!({"since":"2026-12-19T20:59:55-03:00"})).await;
    assert_eq!(first["caught_up"], false);
    assert!(
        first["changes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v["kind"] != "moved")
    );
    update(4, json!({"kind":"state","state":1})).await;
    app.travel(5.seconds());
    update(5, json!({"kind":"state","state":2})).await;
    let mut all = Vec::new();
    let mut page = first.clone();
    loop {
        assert!(page.to_string().len() <= 16384);
        all.extend_from_slice(page["changes"].as_array().unwrap());
        assert!(all.len() <= 94);
        if page["caught_up"] == true {
            break;
        }
        page = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    }
    assert_eq!(all.len(), 94);
    assert_eq!(all[2]["action"], "assigned");
    assert_eq!(all[93]["action"], "completed");
    assert_eq!(all[91]["kind"], "due_changed");
    assert_eq!(all[92]["moves"], 2);
    assert_eq!(all[92]["from"], 1);
    assert_eq!(all[92]["to"], 3);
    let later = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    assert_eq!(later["changes"].as_array().unwrap().len(), 2);
    assert_eq!(later["changes"][0]["from"], 3);
    assert_eq!(later["changes"][1]["to"], 2);
    let midnight = changes(&app, &token, json!({"since":"2026-12-20T00:00:00Z"})).await;
    assert_eq!(midnight["changes"].as_array().unwrap().len(), 1);
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let removed = changes(&app, &token, json!({"cursor":first["next_cursor"]})).await;
    assert_eq!(removed["changes"], json!([]));
    assert_eq!(removed["spaces"], json!([]));
    assert_eq!(removed["caught_up"], true);
    Ok(())
}

#[laravel::test]
async fn saves_share_one_session_but_a_late_save_and_files_are_visible_on_resume(
    app: Application,
) -> laravel::Result<()> {
    let _disk = laravel::storage::fake("attachments")?;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "open").await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let opening = Uuid::new_v4();
    let save = async |text: &str| {
        app.put(format!("/notes/{number}")).with_cookies_from(&owner)
            .json(json!({"opening":opening,"request":Uuid::new_v4(),"seen_text":1,"title":"Terms","body":text,"tags":["terms"]}))
            .await.assert_ok();
    };
    save("Draft").await;
    save("Revised").await;
    let initial = changes(&app, &token, start()).await;
    assert_eq!(initial["changes"].as_array().unwrap().len(), 2);
    assert_eq!(initial["changes"][1]["text_version"], 3);
    save("Revised").await;
    save("Final").await;
    let file = app
        .post(format!("/notes/{number}/attachments"))
        .with_cookies_from(&owner)
        .header("accept", "application/json")
        .attach(
            "file",
            laravel::http::client::Attachment::from_data(b"invoice".to_vec(), "invoice.txt"),
        )
        .await;
    file.assert_ok();
    let id = file.json()["id"].as_str().unwrap().to_owned();
    app.delete(format!("/notes/{number}/attachments/{id}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let next = changes(&app, &token, json!({"cursor":initial["next_cursor"]})).await;
    let lines = next["changes"].as_array().unwrap();
    assert_eq!(lines.len(), 3);
    assert_eq!(lines[0]["text_version"], 4);
    assert_eq!(lines[1]["kind"], "file_added");
    assert_eq!(lines[2]["kind"], "file_removed");
    assert_eq!(lines[2]["file"], id);
    app.put(format!("/notes/{number}/attachments/{id}"))
        .with_cookies_from(&owner)
        .json(json!({"revision":0}))
        .await
        .assert_no_content();
    let restored = changes(&app, &token, json!({"cursor":next["next_cursor"]})).await;
    assert_eq!(restored["changes"].as_array().unwrap().len(), 1);
    assert_eq!(restored["changes"][0]["kind"], "file_added");
    assert_eq!(restored["changes"][0]["file"], id);
    Ok(())
}

#[laravel::test]
async fn assigning_a_card_opens_attention_once_and_finishing_clears_it(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let token = connect(&app, &owner, &register(&app).await, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    grant(&app, &owner, &billing, agent).await;
    let draft = json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Quote","body":"Review terms","tags":[],
        "card":{"state":1,"assignee":agent}});
    let mut number = Value::Null;
    for _ in 0..2 {
        let created = app
            .post(format!("/spaces/{billing}/notes"))
            .with_cookies_from(&owner)
            .json(draft.clone())
            .await;
        created.assert_ok();
        number = created.json()["number"].clone();
    }
    let page = changes(&app, &token, start()).await;
    let lines = page["changes"].as_array().unwrap();
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[0]["kind"], "created");
    assert_eq!(lines[1]["kind"], "attention_changed");
    assert_eq!(lines[1]["action"], "assigned");
    assert_eq!(lines[1]["recipient"], agent);
    assert_eq!(lines[1]["by"]["id"], person.member_id);
    let update = async |seen: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":seen,"change":change}))
            .await
            .assert_ok();
    };
    update(1, json!({"kind":"assignee","assignee":agent})).await;
    update(1, json!({"kind":"state","state":2})).await;
    update(2, json!({"kind":"date","due":"2027-01-04"})).await;
    update(3, json!({"kind":"state","state":3})).await;
    update(4, json!({"kind":"assignee","assignee":person.member_id})).await;
    update(5, json!({"kind":"assignee","assignee":agent})).await;
    update(6, json!({"kind":"state","state":1})).await;
    let next = changes(&app, &token, json!({"cursor":page["next_cursor"]})).await;
    let events: Vec<_> = next["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|line| line["kind"] == "attention_changed")
        .collect();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["action"], "completed");
    assert_eq!(events[0]["revision"], 2);
    assert_eq!(events[0]["active"], false);
    Ok(())
}

#[laravel::test]
async fn both_agents_find_the_reply_between_moves_even_after_a_new_request(app: Application) -> laravel::Result<()> {
    use app::actions::attention::Change;
    use app::models::{AttentionRevision, Credential, Note};
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let client = register(&app).await;
    let billing = space(&app, &owner, "members_only").await;
    let number = create(&app, &owner, &billing).await;
    let mut readers = Vec::new();
    for _ in 0..2 {
        let agent = create_agent(&app, &owner).await;
        app.put(format!("/spaces/{billing}/agents/{agent}"))
            .with_cookies_from(&owner)
            .json(json!({"access":"write"}))
            .await
            .assert_no_content();
        let token = connect(&app, &owner, &client, agent).await;
        let credential = Credential::query()
            .filter(Credential::agent_id.eq(agent))
            .first_or_fail()
            .await?;
        let cursor = changes(&app, &token, start()).await["next_cursor"].clone();
        readers.push((token, credential, cursor));
    }
    let card = async |seen: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":seen,"change":change}))
            .await
            .assert_ok();
    };
    let recipient_id = person.member_id;
    card(0, json!({"kind":"create","state":1,"assignee":recipient_id})).await;
    card(1, json!({"kind":"state","state":2})).await;
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    let ask = async |previous, index: usize, proposal: &str| {
        let c = &readers[index].1;
        Change {
            recipient_id,
            previous,
            action: if previous == 1 { "updated" } else { "requested" },
            explicit: true,
            proposal: Some(proposal.into()),
            ..Change::default()
        }
        .record(&note, (c.agent_id, &c.name, Some(c.id), laravel::now().timestamp()))
        .await
    };
    ask(0, 0, "Send the quote").await?;
    let seen = ask(1, 1, "Send the $500 quote to both contacts").await?;
    let conflicting = Change {
        recipient_id,
        previous: seen.revision,
        action: "replied",
        reply: Some("Yes, both.".into()),
        proposal: Some("Send an $800 quote".into()),
        ..Change::default()
    };
    assert!(
        conflicting
            .record(&note, (recipient_id, "web", None, laravel::now().timestamp()))
            .await
            .is_err()
    );
    let answer = Change {
        recipient_id,
        previous: seen.revision,
        action: "replied",
        reply: Some("Yes, both.".into()),
        ..Change::default()
    };
    answer
        .record(&note, (recipient_id, "web", None, laravel::now().timestamp()))
        .await?;
    ask(3, 0, "Send an $800 quote").await?;
    card(2, json!({"kind":"state","state":1})).await;
    for (token, _, cursor) in &readers {
        let page = changes(&app, token, json!({"cursor":cursor})).await;
        let lines = page["changes"].as_array().unwrap();
        assert_eq!(lines.len(), 6);
        assert_eq!(lines[1]["by"]["id"], readers[0].1.agent_id);
        assert_eq!(lines[2]["by"]["id"], readers[1].1.agent_id);
        assert_eq!(lines[2]["by"]["client"], "Atlas");
        let reply = &lines[3];
        assert_eq!(reply["kind"], "replied");
        assert_eq!(reply["reply"], "Yes, both.");
        assert_eq!(reply["reply_to_revision"], seen.revision);
        assert_eq!(reply["recipient"], recipient_id);
        assert_eq!(reply["by"]["id"], recipient_id);
        assert_eq!(reply["card_version"], 2);
        assert_eq!(lines[4]["revision"], 4);
        assert_eq!(lines[5]["moves"], 2);
        assert!(!page.to_string().contains("quote"));
        assert!(reply.get("credential_id").is_none());
    }
    let trash = format!("/spaces/{billing}/trash/{number}");
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let hidden = changes(&app, &readers[0].0, start()).await;
    assert_eq!(hidden["changes"].as_array().unwrap().len(), 1);
    assert_eq!(hidden["changes"][0]["kind"], "note_trashed");
    app.delete(trash).with_cookies_from(&owner).await.assert_no_content();
    assert!(AttentionRevision::latest(note.id, recipient_id).await?.is_none());
    Ok(())
}

#[laravel::test]
async fn reassignment_preserves_a_snoozed_question_and_completion_clears_every_recipient(
    app: Application,
) -> laravel::Result<()> {
    use app::actions::attention::Change;
    use app::models::{AttentionRevision, Note};
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let billing = space(&app, &owner, "members_only").await;
    let agent = create_agent(&app, &owner).await;
    let other = create_agent(&app, &owner).await;
    grant(&app, &owner, &billing, agent).await;
    grant(&app, &owner, &billing, other).await;
    let number = create(&app, &owner, &billing).await;
    let update = async |seen: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":seen,"change":change}))
            .await
            .assert_ok();
    };
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    let until = "2027-01-10".parse().unwrap();
    let question = Change {
        recipient_id: agent,
        action: "requested",
        explicit: true,
        message: Some("Check the amount?".into()),
        proposal: Some("Send $500 quote".into()),
        ..Change::default()
    };
    question
        .record(&note, (person.member_id, "web", None, laravel::now().timestamp()))
        .await?;
    let snooze = Change {
        recipient_id: agent,
        previous: 1,
        action: "snoozed",
        explicit: true,
        snoozed_until: Some(until),
        message: Some("Check the amount?".into()),
        proposal: Some("Send $500 quote".into()),
        ..Change::default()
    };
    let c = connect(&app, &owner, &register(&app).await, agent).await;
    let cred = app::models::Credential::query()
        .filter(app::models::Credential::agent_id.eq(agent))
        .first_or_fail()
        .await?;
    snooze
        .record(&note, (agent, &cred.name, Some(cred.id), laravel::now().timestamp()))
        .await?;
    update(0, json!({"kind":"create","state":1,"assignee":agent})).await;
    let both = AttentionRevision::latest(note.id, agent).await?.unwrap();
    assert!(both.assigned && both.explicit);
    update(1, json!({"kind":"assignee","assignee":other})).await;
    let remaining = AttentionRevision::latest(note.id, agent).await?.unwrap();
    assert!(!remaining.assigned && remaining.explicit && remaining.active);
    assert_eq!(remaining.message.as_deref(), Some("Check the amount?"));
    assert_eq!(remaining.proposal.as_deref(), Some("Send $500 quote"));
    assert_eq!(remaining.snoozed_until, Some(until));
    update(2, json!({"kind":"remove"})).await;
    assert!(!AttentionRevision::latest(note.id, other).await?.unwrap().active);
    assert_eq!(
        AttentionRevision::latest(note.id, agent).await?.unwrap().revision,
        remaining.revision
    );
    update(3, json!({"kind":"create","state":1,"assignee":other})).await;
    let before = changes(&app, &c, start()).await;
    assert!(!before.to_string().contains("2027-01-10"));
    update(4, json!({"kind":"state","state":3})).await;
    let after = changes(&app, &c, json!({"cursor":before["next_cursor"]})).await;
    let completed = after["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| r["action"] == "completed")
        .count();
    assert_eq!(completed, 2);
    for id in [agent, other] {
        assert!(!AttentionRevision::latest(note.id, id).await?.unwrap().active);
    }
    Ok(())
}

#[laravel::test]
async fn creating_a_finished_card_and_reclassifying_a_column_preserve_open_requests(
    app: Application,
) -> laravel::Result<()> {
    use app::actions::attention::Change;
    use app::models::{AttentionRevision, Note};
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let billing = space(&app, &owner, "members_only").await;
    let agent = create_agent(&app, &owner).await;
    grant(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing).await;
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    Change {
        recipient_id: agent,
        action: "requested",
        explicit: true,
        message: Some("Is the quote final?".into()),
        ..Change::default()
    }
    .record(&note, (person.member_id, "web", None, laravel::now().timestamp()))
    .await?;
    let convert = async |number: i64, state: i32| {
        let response = app.put(format!("/notes/{number}/card")).with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":0,"change":{"kind":"create","state":state,"assignee":agent}})).await;
        response.assert_ok();
        response.json()
    };
    convert(number, 3).await;
    let question = AttentionRevision::latest(note.id, agent).await?.unwrap();
    assert!(question.explicit && !question.assigned);
    assert_eq!(question.revision, 1);
    let open = create(&app, &owner, &billing).await;
    let current = convert(open, 2).await;
    let seen = &current["states"][1];
    app.put(format!("/spaces/{billing}/states"))
        .with_cookies_from(&owner)
        .json(json!({"change":{"kind":"edit","seen":seen,"category":"finished"}}))
        .await
        .assert_ok();
    let card = Note::query().filter(Note::number.eq(open)).first_or_fail().await?;
    let assignment = AttentionRevision::latest(card.id, agent).await?.unwrap();
    assert!(assignment.active && assignment.assigned);
    assert_eq!(assignment.revision, 1);
    Ok(())
}
