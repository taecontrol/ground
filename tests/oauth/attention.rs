use super::*;
use app::models::{AttentionRevision, Note};
use laravel::str::Uuid;

async fn named_agent(app: &Application, owner: &TestResponse, name: &str, space: &str, access: &str) -> i64 {
    let id = app
        .post("/agents")
        .with_cookies_from(owner)
        .json(json!({"name":name}))
        .await
        .json()["id"]
        .as_i64()
        .unwrap();
    app.put(format!("/spaces/{space}/agents/{id}"))
        .with_cookies_from(owner)
        .json(json!({"access":access}))
        .await
        .assert_no_content();
    id
}

async fn api_token(app: &Application, owner: &TestResponse, client: &str, agent: i64) -> String {
    let code = approve(app, owner, &prompt(app, owner, client, "api").await, agent).await;
    exchange(app, client, &code, "api", VERIFIER).await.json()["access_token"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn http(app: &Application, token: &str, name: &str, args: Value, status: u16) -> Value {
    let response = app.post(format!("/api/{name}")).token(token).json(args).await;
    response.assert_status(status);
    response.json()
}

async fn latest(number: i64, recipient: i64) -> laravel::Result<AttentionRevision> {
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    Ok(AttentionRevision::latest(note.id, recipient).await?.unwrap())
}

fn error(result: &Value) -> (&str, &str) {
    (
        result["error"]["code"].as_str().unwrap_or_default(),
        result["error"]["field"].as_str().unwrap_or_default(),
    )
}

#[laravel::test]
async fn two_agents_share_one_request_and_the_reply_answers_the_exact_proposal(
    app: Application,
) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let billing = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let faro = named_agent(&app, &owner, "Faro", &billing, "write").await;
    let luz = named_agent(&app, &owner, "Luz", &billing, "write").await;
    let nube = named_agent(&app, &owner, "Nube", &billing, "write").await;
    let faro_mcp = connect(&app, &owner, &client, faro).await;
    let luz_api = api_token(&app, &owner, &client, luz).await;
    let nube_mcp = connect(&app, &owner, &client, nube).await;
    let number = create(&app, &owner, &billing, "Quote", "Send the quote to Acme.").await;

    let tools = call(&app, &faro_mcp).await.json();
    let hints = |name: &str| {
        tools["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .find(|tool| tool["name"] == name)
            .unwrap()["annotations"]
            .clone()
    };
    assert_eq!(hints("request_attention")["destructiveHint"], false);
    for name in [
        "update_attention",
        "withdraw_attention",
        "process_attention",
        "snooze_attention",
        "reply_attention",
    ] {
        assert_eq!(
            hints(name),
            json!({"readOnlyHint":false,"destructiveHint":true,"openWorldHint":false})
        );
    }

    let ask = json!({"number":number,"recipient":nube,"message":"Approve the quote?",
        "proposal":"Send the $500 quote","conversation_url":"https://chat.acme.example/t/1"});
    let first = invoke(&app, &faro_mcp, "request_attention", ask.clone()).await;
    assert_eq!(
        first["attention"],
        json!({"number":number,"recipient":nube,"revision":1,"active":true})
    );
    assert_eq!(first["spaces"], json!([{"id":billing}]));
    let replay = invoke(&app, &faro_mcp, "request_attention", ask.clone()).await;
    assert_eq!(error(&replay), ("stale_revision", "revision"));
    let mut again = ask.clone();
    again["revision"] = json!(1);
    let taken = http(&app, &luz_api, "request_attention", again, 409).await;
    assert_eq!(error(&taken), ("already_requested", "recipient"));
    app.assert_database_count("attention_revisions", 1).await;

    for link in [
        "https://member@chat.acme.example/t/2",
        "https://:example@chat.acme.example/t/2",
    ] {
        let args = json!({"number":number,"recipient":nube,"revision":1,"conversation_url":link});
        let rejected = http(&app, &luz_api, "update_attention", args, 422).await;
        assert_eq!(error(&rejected), ("invalid_arguments", "conversation_url"));
    }

    let merged = json!({"number":number,"recipient":nube,"revision":1,
        "message":"Approve the quote? Also confirm the billing contact."});
    let updated = http(&app, &luz_api, "update_attention", merged.clone(), 200).await;
    assert_eq!(updated["attention"]["revision"], 2);
    let stale = invoke(&app, &faro_mcp, "update_attention", merged.clone()).await;
    assert_eq!(error(&stale), ("stale_revision", "revision"));
    assert_eq!(stale, http(&app, &luz_api, "update_attention", merged, 409).await);
    let open = latest(number, nube).await?;
    assert_eq!(
        open.message.as_deref(),
        Some("Approve the quote? Also confirm the billing contact.")
    );
    assert_eq!(open.proposal.as_deref(), Some("Send the $500 quote"));
    assert_eq!(open.conversation_url.as_deref(), Some("https://chat.acme.example/t/1"));
    assert_eq!((open.author_id, open.client.as_str()), (luz, "Atlas"));

    let tomorrow = laravel::now().date().tomorrow().unwrap();
    let snoozed = invoke(
        &app,
        &nube_mcp,
        "snooze_attention",
        json!({"number":number,"revision":2,"until":tomorrow.to_string()}),
    )
    .await;
    assert_eq!(snoozed["attention"]["revision"], 3);
    let raised = json!({"number":number,"recipient":nube,"revision":3,"proposal":"Send the $800 quote"});
    http(&app, &luz_api, "update_attention", raised, 200).await;
    let open = latest(number, nube).await?;
    assert_eq!(open.snoozed_until, Some(tomorrow));
    assert_eq!(
        open.message.as_deref(),
        Some("Approve the quote? Also confirm the billing contact.")
    );
    assert!(open.active && open.explicit && !open.assigned);

    let web = app
        .put(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .json(json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"seen_text":1,
            "title":"Quote","body":"Send the quote to Acme by Friday.","tags":[]}))
        .await;
    web.assert_ok();
    let reply = |revision: i64, proposal: &str, text_version: i64| {
        json!({"number":number,"revision":revision,"proposal":proposal,"text_version":text_version,
            "card_version":0,"reply":"Yes, send it."})
    };
    let answer = async |args: Value| invoke(&app, &nube_mcp, "reply_attention", args).await;
    assert_eq!(
        error(&answer(reply(3, "Send the $500 quote", 1)).await),
        ("stale_revision", "revision")
    );
    assert_eq!(
        error(&answer(reply(4, "Send the $500 quote", 1)).await),
        ("stale_revision", "proposal")
    );
    let moved = answer(reply(4, "Send the $800 quote", 1)).await;
    assert_eq!(error(&moved), ("stale_version", "text_version"));
    assert_eq!(moved["error"]["by"], web.json()["by"]);
    assert!(moved["attention"].is_null());
    assert!(latest(number, nube).await?.active);

    let replied = answer(reply(4, "Send the $800 quote", 2)).await;
    assert_eq!(
        replied["attention"],
        json!({"number":number,"recipient":nube,"revision":5,"active":false})
    );
    let answered = latest(number, nube).await?;
    assert_eq!(answered.action, "replied");
    assert_eq!(answered.reply.as_deref(), Some("Yes, send it."));
    assert_eq!(answered.reply_to_revision, Some(4));
    assert_eq!((answered.text_version, answered.card_version), (2, 0));
    assert_eq!(answered.author_id, nube);
    assert!(answered.proposal.is_none() && answered.snoozed_until.is_none());
    let read = invoke(&app, &faro_mcp, "read_note", json!({"number":number})).await;
    assert_eq!(read["note"]["body"], "Send the quote to Acme by Friday.");
    assert_eq!(read["note"]["text_version"], 2);

    assert_eq!(
        error(&answer(reply(4, "Send the $800 quote", 2)).await),
        ("stale_revision", "revision")
    );
    let closed = invoke(
        &app,
        &nube_mcp,
        "process_attention",
        json!({"number":number,"revision":5}),
    )
    .await;
    assert_eq!(error(&closed), ("not_requested", "number"));
    let renewed = invoke(&app, &faro_mcp, "request_attention", ask.clone()).await;
    assert_eq!(error(&renewed), ("stale_revision", "revision"));
    let mut fresh = ask;
    fresh["revision"] = json!(5);
    let reopened = invoke(&app, &faro_mcp, "request_attention", fresh).await;
    assert_eq!(reopened["attention"]["revision"], 6);
    assert!(latest(number, nube).await?.snoozed_until.is_none());

    let feed = invoke(&app, &nube_mcp, "list_changes", json!({"since":"2020-01-01T00:00:00Z"})).await;
    let lines: Vec<_> = feed["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|line| line.get("recipient").is_some())
        .map(|line| {
            (
                line["action"].clone(),
                line["by"]["id"].clone(),
                line["by"]["client"].clone(),
            )
        })
        .collect();
    assert_eq!(
        lines,
        [
            ("requested", faro),
            ("updated", luz),
            ("snoozed", nube),
            ("updated", luz),
            ("replied", nube),
            ("requested", faro),
        ]
        .map(|(action, by)| (json!(action), json!(by), json!("Atlas")))
    );
    Ok(())
}

#[laravel::test]
async fn a_reader_processes_or_snoozes_only_its_own_request_and_cannot_reply(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let billing = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let faro = named_agent(&app, &owner, "Faro", &billing, "write").await;
    let scout = named_agent(&app, &owner, "Scout", &billing, "read").await;
    let faro_mcp = connect(&app, &owner, &client, faro).await;
    let scout_mcp = connect(&app, &owner, &client, scout).await;
    let scout_api = api_token(&app, &owner, &client, scout).await;
    let outsider = support::person("Kim", "kim@acme.example", false).await?;
    let number = create(&app, &owner, &billing, "Renewal", "Renew the Acme plan.").await;

    let ask = async |recipient: i64| {
        invoke(
            &app,
            &faro_mcp,
            "request_attention",
            json!({"number":number,"recipient":recipient,"message":"Can you check the renewal?",
                "conversation_url":"https://chat.acme.example/t/9"}),
        )
        .await
    };
    let unknown = ask(i64::from(i32::MAX)).await;
    assert_eq!(error(&unknown), ("invalid_arguments", "recipient"));
    assert_eq!(ask(outsider.member_id).await, unknown);
    assert_eq!(ask(scout).await["attention"]["revision"], 1);
    assert_eq!(ask(ana.member_id).await["attention"]["revision"], 1);
    let mine = invoke(
        &app,
        &faro_mcp,
        "request_attention",
        json!({"number":number,"recipient":faro}),
    )
    .await;
    assert_eq!(mine["attention"]["revision"], 1);
    assert_eq!(latest(number, faro).await?.action, "saved");

    for (name, args) in [
        (
            "request_attention",
            json!({"number":number,"recipient":scout,"revision":1}),
        ),
        (
            "update_attention",
            json!({"number":number,"recipient":ana.member_id,"revision":1,"message":"Mine instead"}),
        ),
        (
            "withdraw_attention",
            json!({"number":number,"recipient":ana.member_id,"revision":1}),
        ),
        (
            "reply_attention",
            json!({"number":number,"revision":1,"text_version":1,"card_version":0,"reply":"Done."}),
        ),
    ] {
        let refused = http(&app, &scout_api, name, args.clone(), 403).await;
        assert_eq!(error(&refused), ("read_only", "number"), "{name}");
        assert_eq!(refused["spaces"], json!([{"id":billing}]));
        assert_eq!(refused, invoke(&app, &scout_mcp, name, args).await);
    }
    let foreign = invoke(
        &app,
        &scout_mcp,
        "process_attention",
        json!({"number":number,"recipient":ana.member_id,"revision":1}),
    )
    .await;
    assert_eq!(error(&foreign), ("invalid_arguments", "recipient"));

    let yesterday = laravel::now().date().yesterday().unwrap();
    let today = laravel::now().date();
    let snooze = |until: String| json!({"number":number,"revision":1,"until":until});
    let past = http(&app, &scout_api, "snooze_attention", snooze(yesterday.to_string()), 422).await;
    assert_eq!(error(&past), ("invalid_arguments", "until"));
    let snoozed = http(&app, &scout_api, "snooze_attention", snooze(today.to_string()), 200).await;
    assert_eq!(snoozed["attention"]["revision"], 2);
    let kept = latest(number, scout).await?;
    assert_eq!(kept.snoozed_until, Some(today));
    assert_eq!(kept.conversation_url.as_deref(), Some("https://chat.acme.example/t/9"));
    assert_eq!(kept.message.as_deref(), Some("Can you check the renewal?"));
    assert_eq!((kept.author_id, kept.client.as_str()), (scout, "Atlas"));
    assert!(kept.credential_id.is_some());

    let processed = invoke(
        &app,
        &scout_mcp,
        "process_attention",
        json!({"number":number,"revision":2}),
    )
    .await;
    assert_eq!(processed["attention"]["active"], false);
    assert_eq!(latest(number, scout).await?.action, "processed");
    let again = invoke(
        &app,
        &scout_mcp,
        "process_attention",
        json!({"number":number,"revision":3}),
    )
    .await;
    assert_eq!(error(&again), ("not_requested", "number"));
    let other = latest(number, ana.member_id).await?;
    assert!(other.active && other.revision == 1);

    let withdrawn = invoke(
        &app,
        &faro_mcp,
        "withdraw_attention",
        json!({"number":number,"recipient":ana.member_id,"revision":1}),
    )
    .await;
    assert_eq!(withdrawn["attention"]["active"], false);
    let twice = invoke(
        &app,
        &faro_mcp,
        "withdraw_attention",
        json!({"number":number,"recipient":ana.member_id,"revision":2}),
    )
    .await;
    assert_eq!(error(&twice), ("not_requested", "recipient"));
    app.assert_database_count("attention_revisions", 6).await;

    app.delete(format!("/spaces/{billing}/agents/{scout}"))
        .with_cookies_from(&owner)
        .await
        .assert_successful();
    let hidden = invoke(
        &app,
        &scout_mcp,
        "process_attention",
        json!({"number":number,"revision":3}),
    )
    .await;
    assert_eq!(error(&hidden), ("not_found", "number"));
    assert_eq!(hidden["spaces"], json!([]));
    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let trashed = invoke(
        &app,
        &faro_mcp,
        "process_attention",
        json!({"number":number,"revision":1}),
    )
    .await;
    assert_eq!(trashed, hidden);
    app.assert_database_count("attention_revisions", 6).await;
    Ok(())
}

#[laravel::test]
async fn syncing_an_imported_assignment_does_not_refill_a_cleared_inbox(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let space = space(&app, &owner, "members_only").await;
    let faro = named_agent(&app, &owner, "Faro", &space, "write").await;
    let mcp = connect(&app, &owner, &register(&app).await, faro).await;
    let import = json!({
        "space":space,"title":"Print quote","body":"Check the price for 500 copies.","retry_key":Uuid::new_v4(),
        "card":{"state":1,"assignee":ana.member_id,"external_reference":"Q-12"}
    });
    let created = invoke(&app, &mcp, "create_note", import.clone()).await;
    let number = created["note"]["number"].as_i64().unwrap();
    let inbox = async || app.get("/inbox").with_cookies_from(&owner).await.json()["rows"].clone();
    let rows = inbox().await;
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["number"], number);
    assert_eq!(rows[0]["assigned"], true);
    app.delete(format!("/inbox/{number}"))
        .with_cookies_from(&owner)
        .json(json!({"person":ana.member_id,"revision":rows[0]["revision"]}))
        .await
        .assert_no_content();

    assert_eq!(invoke(&app, &mcp, "create_note", import).await, created);
    let assign = async |id| {
        let args = json!({"number":number,"card_version":1,"change":{"kind":"assignee","assignee":id}});
        invoke(&app, &mcp, "update_card", args).await
    };
    assert_eq!(assign(ana.member_id).await["note"]["card_version"], 1);
    assert_eq!(inbox().await, json!([]));
    assert_eq!(assign(faro).await["note"]["card_version"], 2);
    assert_eq!(invoke(&app, &mcp, "list_inbox", json!({})).await["items"], json!([]));
    Ok(())
}

#[laravel::test]
async fn an_agent_hands_off_the_card_but_leaves_the_question_until_completion(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let space = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let faro = named_agent(&app, &owner, "Faro", &space, "write").await;
    let luz = named_agent(&app, &owner, "Luz", &space, "read").await;
    let mcp = connect(&app, &owner, &client, faro).await;
    let api = api_token(&app, &owner, &client, luz).await;
    let number = create(&app, &owner, &space, "Print quote", "Check the price for 500 copies.").await;
    let update = async |version: i32, change: Value| {
        let args = json!({"number":number,"card_version":version,"change":change});
        let saved = invoke(&app, &mcp, "update_card", args).await;
        assert_eq!(saved["note"]["card_version"], version + 1);
    };
    let inbox = async || app.get("/inbox").with_cookies_from(&owner).await.json();
    let luz_inbox = async || http(&app, &api, "list_inbox", json!({}), 200).await["items"].clone();
    update(0, json!({"kind":"create","state":1,"assignee":luz})).await;
    assert_eq!(luz_inbox().await[0]["number"], number);
    update(1, json!({"kind":"assignee","assignee":ana.member_id})).await;
    assert_eq!(luz_inbox().await, json!([]));
    let question = json!({"number":number,"recipient":ana.member_id,"revision":1,"message":"Approve the price?"});
    invoke(&app, &mcp, "request_attention", question).await;
    let both = inbox().await;
    assert_eq!(both["rows"].as_array().unwrap().len(), 1);
    assert_eq!(both["rows"][0]["assigned"], true);
    assert_eq!(both["rows"][0]["message"], "Approve the price?");

    update(2, json!({"kind":"assignee","assignee":luz})).await;
    let remaining = inbox().await;
    assert_eq!(remaining["rows"][0]["assigned"], false);
    assert_eq!(remaining["rows"][0]["message"], "Approve the price?");
    let assigned = luz_inbox().await;
    assert_eq!(assigned[0]["number"], number);
    assert_eq!(assigned[0]["assigned"], true);
    app.put(format!("/inbox/{number}"))
        .with_cookies_from(&owner)
        .json(json!({"person":ana.member_id,"revision":remaining["rows"][0]["revision"],"until":"tomorrow"}))
        .await
        .assert_no_content();
    assert_eq!(inbox().await["snoozed"][0]["number"], number);

    update(3, json!({"kind":"state","state":3})).await;
    let finished = inbox().await;
    assert_eq!(finished["rows"], json!([]));
    assert_eq!(finished["snoozed"], json!([]));
    assert_eq!(luz_inbox().await, json!([]));
    Ok(())
}

#[laravel::test]
async fn an_explicit_question_outlives_the_assignment_and_finishing_clears_it(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let billing = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let faro = named_agent(&app, &owner, "Faro", &billing, "write").await;
    let luz = named_agent(&app, &owner, "Luz", &billing, "write").await;
    let faro_mcp = connect(&app, &owner, &client, faro).await;
    let luz_mcp = connect(&app, &owner, &client, luz).await;
    let number = create(&app, &owner, &billing, "Invoice run", "Prepare the invoices.").await;
    let card = async |seen: i32, change: Value| {
        app.put(format!("/notes/{number}/card"))
            .with_cookies_from(&owner)
            .json(json!({"request":Uuid::new_v4(),"seen_card":seen,"change":change}))
            .await
            .assert_ok();
    };
    card(0, json!({"kind":"create","state":1,"assignee":luz})).await;
    assert!(latest(number, luz).await?.assigned);
    let asked = invoke(
        &app,
        &faro_mcp,
        "request_attention",
        json!({"number":number,"recipient":luz,"revision":1,"message":"Which template?"}),
    )
    .await;
    assert_eq!(asked["attention"]["revision"], 2);
    let both = latest(number, luz).await?;
    assert!(both.assigned && both.explicit);

    card(1, json!({"kind":"assignee","assignee":ana.member_id})).await;
    let question = latest(number, luz).await?;
    assert!(question.active && question.explicit && !question.assigned);
    assert_eq!(question.message.as_deref(), Some("Which template?"));

    card(2, json!({"kind":"assignee","assignee":luz})).await;
    let withdrawn = invoke(
        &app,
        &faro_mcp,
        "withdraw_attention",
        json!({"number":number,"recipient":luz,"revision":4}),
    )
    .await;
    assert_eq!(
        withdrawn["attention"],
        json!({"number":number,"recipient":luz,"revision":5,"active":true})
    );
    let assignment = latest(number, luz).await?;
    assert!(assignment.assigned && !assignment.explicit && assignment.message.is_none());

    invoke(
        &app,
        &faro_mcp,
        "request_attention",
        json!({"number":number,"recipient":ana.member_id,"message":"Approve the run?"}),
    )
    .await;
    card(3, json!({"kind":"state","state":3})).await;
    assert!(!latest(number, luz).await?.active);
    assert!(!latest(number, ana.member_id).await?.active);
    let late = invoke(
        &app,
        &luz_mcp,
        "process_attention",
        json!({"number":number,"revision":6}),
    )
    .await;
    assert_eq!(error(&late), ("not_requested", "number"));

    let reopened = invoke(
        &app,
        &faro_mcp,
        "request_attention",
        json!({"number":number,"recipient":luz,"revision":6,"message":"Archive the run?"}),
    )
    .await;
    assert_eq!(reopened["attention"]["active"], true);
    let note = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    assert_eq!((note.state, note.assignee, note.card_version), (Some(3), Some(luz), 4));
    let processed = invoke(
        &app,
        &luz_mcp,
        "process_attention",
        json!({"number":number,"revision":7}),
    )
    .await;
    assert_eq!(processed["attention"]["active"], false);
    let card_after = Note::query().filter(Note::number.eq(number)).first_or_fail().await?;
    assert_eq!(card_after.assignee, Some(luz));
    assert_eq!(card_after.card_version, 4);
    Ok(())
}

#[laravel::test]
async fn an_agent_can_match_a_web_reply_to_its_proposal_and_recipient(app: Application) -> laravel::Result<()> {
    let ana = support::community().await?;
    let owner = support::sign_in(&app, &ana).await;
    let billing = space(&app, &owner, "members_only").await;
    let client = register(&app).await;
    let faro = named_agent(&app, &owner, "Faro", &billing, "write").await;
    let mcp = connect(&app, &owner, &client, faro).await;
    let number = create(&app, &owner, &billing, "Quote", "Print 500 copies.").await;
    let request = json!({"number":number,"recipient":ana.member_id,"message":"Send it?","proposal":"Send for $800"});
    let asked = invoke(&app, &mcp, "request_attention", request).await;
    assert_eq!(asked["attention"]["revision"], 1);
    app.post(format!("/inbox/{number}/reply"))
        .with_cookies_from(&owner)
        .json(json!({"person":ana.member_id,"revision":1,"text_version":1,"card_version":0,"proposal":"Send for $800","reply":"Yes"}))
        .await.assert_no_content();

    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let entries = &read["note"]["attention"];
    let reply = &entries[0];
    assert_eq!(reply["by"]["id"], ana.member_id);
    assert_eq!(reply["by"]["client"], "web");
    assert_eq!(reply["reply"], "Yes");
    assert_eq!(reply["current"], true);
    assert_eq!(reply["reply_to_revision"], entries[1]["revision"]);
    assert_eq!(entries[1]["recipient"], ana.member_id);
    assert_eq!(entries[1]["proposal"], "Send for $800");
    Ok(())
}
