mod note_support;
mod support;

use app::models::{Note, NoteVersion};
use laravel::db::{self, col};
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use note_support::{acme, join, space};

async fn create(app: &Application, session: &TestResponse, space: &str, title: &str, body: &str) -> (i64, Uuid) {
    let opening = Uuid::new_v4();
    let created = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(session)
        .json(json!({ "opening": opening, "request": Uuid::new_v4(), "title": title, "body": body, "tags": [] }))
        .await;
    created.assert_ok();

    (
        created.json()["number"].as_i64().expect("the note has a number"),
        opening,
    )
}

async fn save(
    app: &Application,
    session: &TestResponse,
    number: i64,
    opening: Uuid,
    request: Uuid,
    seen_text: i64,
    body: &str,
) -> TestResponse {
    app.put(format!("/notes/{number}"))
        .with_cookies_from(session)
        .json(json!({ "opening": opening, "request": request, "seen_text": seen_text, "title": "Terms", "body": body, "tags": [] }))
        .await
}

async fn note(number: i64) -> laravel::Result<Note> {
    Note::query().filter(Note::number.eq(number)).first_or_fail().await
}

async fn versions(number: i64) -> laravel::Result<Vec<NoteVersion>> {
    let note = note(number).await?;

    NoteVersion::query()
        .filter(NoteVersion::note_id.eq(note.id))
        .order_by(NoteVersion::text_version.asc())
        .get()
        .await
}

async fn counter() -> laravel::Result<i64> {
    Ok(db::table("note_counter")
        .filter(col("id").eq(1))
        .value("last")
        .await?
        .expect("the counter has its row"))
}

#[laravel::test]
async fn a_person_on_the_list_creates_numbered_notes_and_the_space_lists_them(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;

    let (first, _) = create(&app, &acme.marta, &acme.billing, "Terms", "We bill **monthly**.").await;
    let (second, _) = create(&app, &acme.marta, &acme.billing, "", "Only text").await;
    assert_eq!(second, first + 1);

    app.get(format!("/spaces/{}", acme.billing))
        .with_cookies_from(&acme.li)
        .await
        .assert_inertia()
        .component("Space")
        .has_count("notes", 2)
        .equals("notes.0.number", second)
        .equals("notes.1.title", "Terms")
        .equals("notes.1.by.name", "Marta Ruiz")
        .equals("notes.1.by.kind", "person")
        .equals("notes.1.by.client", "web");

    app.get(format!("/notes/{first}"))
        .with_cookies_from(&acme.li)
        .await
        .assert_inertia()
        .component("Space")
        .equals("note.number", first)
        .equals("note.body", "We bill **monthly**.")
        .equals("note.origin.name", "Marta Ruiz")
        .equals("note.can_write", false)
        .equals("space.name", "Billing");

    Ok(())
}

#[laravel::test]
async fn the_list_marks_a_note_someone_else_changed_in_the_last_five_minutes(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let acme = acme(&app).await?;
    create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let fresh_for = async |session: &TestResponse, fresh: bool| {
        app.get(format!("/spaces/{}", acme.billing))
            .with_cookies_from(session)
            .await
            .assert_inertia()
            .equals("notes.0.fresh", fresh);
    };

    fresh_for(&acme.li, true).await;
    fresh_for(&acme.marta, false).await;

    app.travel(299.seconds());
    fresh_for(&acme.li, true).await;
    app.travel(1.seconds());
    fresh_for(&acme.li, false).await;

    Ok(())
}

#[laravel::test]
async fn tags_belong_to_the_text_and_a_save_keeps_the_tags_it_replaced(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let opening = Uuid::new_v4();
    let created = app
        .post(format!("/spaces/{}/notes", acme.billing))
        .with_cookies_from(&acme.marta)
        .json(json!({ "opening": opening, "request": Uuid::new_v4(), "title": "Terms", "body": "Monthly", "tags": ["billing", "Net terms"] }))
        .await;
    created.assert_ok();
    let number = created.json()["number"].as_i64().expect("the note has a number");

    app.get(format!("/spaces/{}", acme.billing))
        .with_cookies_from(&acme.li)
        .await
        .assert_inertia()
        .equals("notes.0.tags", json!(["billing", "Net terms"]));

    let retag = async |tags: serde_json::Value| {
        app.put(format!("/notes/{number}"))
            .with_cookies_from(&acme.marta)
            .json(json!({ "opening": opening, "request": Uuid::new_v4(), "seen_text": 1, "title": "Terms", "body": "Monthly", "tags": tags }))
            .await
    };
    let saved = retag(json!(["billing"])).await;
    saved.assert_ok();
    assert_eq!(saved.json()["text_version"], 2);
    assert_eq!(saved.json()["tags"], json!(["billing"]));
    assert_eq!(versions(number).await?[0].tags.0, ["billing", "Net terms"]);

    let many: Vec<String> = (0..31).map(|tag| format!("tag {tag}")).collect();
    for refused in [
        json!(["billing", "billing"]),
        json!([""]),
        json!(["   "]),
        json!(["bill\ning"]),
        json!(["x".repeat(61)]),
        json!(many),
    ] {
        retag(refused).await.assert_unprocessable();
    }
    retag(json!(many[..30])).await.assert_ok();
    retag(json!(["x".repeat(60), "Billing", "billing"])).await.assert_ok();
    assert_eq!(note(number).await?.text_version, 4);

    Ok(())
}

#[laravel::test]
async fn a_refused_create_spends_no_number(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;

    app.post(format!("/spaces/{}/notes", acme.billing))
        .with_cookies_from(&acme.marta)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": "Terms", "body": "left\u{0}right", "tags": [] }))
        .await
        .assert_unprocessable();
    app.post(format!("/spaces/{}/notes", acme.billing))
        .with_cookies_from(&acme.li)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": "Terms", "body": "", "tags": [] }))
        .await
        .assert_forbidden();

    app.assert_database_count("notes", 0).await;
    assert_eq!(counter().await?, 0);

    Ok(())
}

#[laravel::test]
async fn text_written_by_someone_else_is_not_saved_under_the_person_now_signed_in(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    join(&app, &acme.li, &acme.billing).await;
    let (number, _) = create(&app, &acme.marta, &acme.billing, "Paper", "A4").await;
    let note_of = async |writer: i64| {
        let text = json!({"person":writer,"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Paper","body":"A5","tags":[]});
        let mut edited = text.clone();
        edited["seen_text"] = json!(1);
        let created = app
            .post(format!("/spaces/{}/notes", acme.billing))
            .with_cookies_from(&acme.li)
            .json(text)
            .await;
        let saved = app
            .put(format!("/notes/{number}"))
            .with_cookies_from(&acme.li)
            .json(edited)
            .await;
        [created, saved]
    };

    for refused in note_of(acme.li_id + 1000).await {
        refused.assert_unauthorized();
    }
    assert_eq!(note(number).await?.body, "A4");
    assert_eq!(counter().await?, 1);
    for saved in note_of(acme.li_id).await {
        saved.assert_ok();
    }
    assert_eq!(note(number).await?.body, "A5");

    Ok(())
}

#[laravel::test]
async fn a_create_can_be_retried_even_after_leaving_the_space(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let sent = json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": "Terms", "body": "Monthly.", "tags": [] });
    let submit = |input| {
        app.post(format!("/spaces/{}/notes", acme.billing))
            .with_cookies_from(&acme.marta)
            .json(input)
    };
    let first = submit(sent.clone()).await;
    first.assert_ok();
    let number = first.json()["number"].as_i64().expect("the note has a number");
    submit(sent.clone())
        .await
        .assert_ok()
        .assert_json_path("number", number);
    let mut changed = sent.clone();
    changed["body"] = json!("Weekly.");
    submit(changed).await.assert_status(409);
    app.assert_database_count("notes", 1).await;
    assert_eq!(counter().await?, 1);

    join(&app, &acme.li, &acme.billing).await;
    app.delete(format!("/spaces/{}/membership", acme.billing))
        .with_cookies_from(&acme.marta)
        .await
        .assert_successful();
    submit(sent).await.assert_ok().assert_json_path("number", number);
    submit(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": "New", "body": "", "tags": [] }))
        .await
        .assert_forbidden();
    app.assert_database_count("notes", 1).await;
    assert_eq!(counter().await?, 1);

    Ok(())
}

#[laravel::test]
async fn history_shows_only_the_last_save_of_each_session_to_any_reader(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (number, opening) = create(&app, &acme.marta, &acme.billing, "Terms", "Draft").await;
    let url = format!("/notes/{number}/versions");
    let get = async |path: &str| app.get(path).with_cookies_from(&acme.li).await;

    save(&app, &acme.marta, number, opening, Uuid::new_v4(), 1, "Net 30  \n")
        .await
        .assert_ok();
    let first = get(&url).await;
    first.assert_ok();
    assert_eq!(first.json()["earlier"], json!([]));
    assert_eq!(first.json()["current"]["body"], "Net 30  \n");

    join(&app, &acme.li, &acme.billing).await;
    let li = Uuid::new_v4();
    save(&app, &acme.li, number, li, Uuid::new_v4(), 2, "Net 45")
        .await
        .assert_ok();
    save(&app, &acme.li, number, li, Uuid::new_v4(), 3, "Net 60")
        .await
        .assert_ok();
    save(&app, &acme.marta, number, opening, Uuid::new_v4(), 4, "Net 90")
        .await
        .assert_ok();
    app.delete(format!("/spaces/{}/membership", acme.billing))
        .with_cookies_from(&acme.li)
        .await
        .assert_successful();

    let history = get(&url).await;
    history.assert_ok();
    history.assert_header("cache-control", "private, no-store");
    let body = history.json();
    assert_eq!(body["current"]["body"], "Net 90");
    assert_eq!(body["earlier"].as_array().unwrap().len(), 2);
    assert_eq!(body["earlier"][0]["text_version"], 4);
    assert_eq!(body["earlier"][0]["by"]["name"], "Li Wei");
    assert_eq!(body["earlier"][1]["by"]["client"], "web");
    assert!(body["earlier"][1]["at"].is_string());
    assert!(body["earlier"][1].get("body").is_none());
    for hidden in [1, 3, 5, 6] {
        get(&format!("{url}/{hidden}")).await.assert_not_found();
    }
    let earlier = get(&format!("{url}/2")).await;
    earlier.assert_ok();
    earlier.assert_header("cache-control", "private, no-store");
    assert_eq!(earlier.json()["body"], "Net 30  \n");
    assert_eq!(get(&format!("{url}/4")).await.json()["body"], "Net 60");
    save(&app, &acme.li, number, Uuid::new_v4(), Uuid::new_v4(), 5, "Net 30  \n")
        .await
        .assert_forbidden();
    assert_eq!(note(number).await?.text_version, 5);
    Ok(())
}

#[laravel::test]
async fn one_editing_session_is_one_version_and_every_save_keeps_the_text_it_replaced(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (number, opening) = create(&app, &acme.marta, &acme.billing, "Terms", "Draft").await;

    let saved = save(&app, &acme.marta, number, opening, Uuid::new_v4(), 1, "Draft one").await;
    saved.assert_ok();
    assert_eq!(saved.json()["text_version"], 2);
    assert_eq!(saved.json()["new_version"], false);
    let saved = save(&app, &acme.marta, number, opening, Uuid::new_v4(), 2, "Draft two").await;
    saved.assert_ok();

    let note = note(number).await?;
    assert_eq!((note.text_version, note.text_group), (3, 1));
    let kept: Vec<(i32, i32, String)> = versions(number)
        .await?
        .into_iter()
        .map(|version| (version.text_version, version.text_group, version.body))
        .collect();
    assert_eq!(kept, vec![(1, 1, "Draft".to_owned()), (2, 1, "Draft one".to_owned())]);

    app.travel(10.minutes());
    let later = save(&app, &acme.marta, number, opening, Uuid::new_v4(), 3, "After a pause").await;
    later.assert_ok();
    assert_eq!(later.json()["new_version"], true);
    let after = save(
        &app,
        &acme.marta,
        number,
        Uuid::new_v4(),
        Uuid::new_v4(),
        4,
        "From another tab",
    )
    .await;
    assert_eq!(after.json()["new_version"], true);

    let note = self::note(number).await?;
    assert_eq!((note.text_version, note.text_group), (5, 5));

    Ok(())
}

#[laravel::test]
async fn a_save_that_arrives_after_its_writer_left_the_note_starts_a_new_version(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    join(&app, &acme.li, &acme.billing).await;
    let (number, opening) = create(&app, &acme.marta, &acme.billing, "Terms", "Friday").await;

    app.delete(format!("/notes/{number}/openings/{opening}"))
        .with_cookies_from(&acme.li)
        .await
        .assert_no_content();
    let kept = save(
        &app,
        &acme.marta,
        number,
        opening,
        Uuid::new_v4(),
        1,
        "Friday, then Monday",
    )
    .await;
    assert_eq!(kept.json()["new_version"], false);

    app.delete(format!("/notes/{number}/openings/{opening}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();
    let late = save(&app, &acme.marta, number, opening, Uuid::new_v4(), 2, "Tuesday").await;
    assert_eq!(late.json()["new_version"], true);

    let note = note(number).await?;
    assert_eq!((note.text_version, note.text_group), (3, 3));

    Ok(())
}

#[laravel::test]
async fn a_web_save_after_another_writer_wins_starts_a_new_version_and_names_that_writer(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    join(&app, &acme.li, &acme.billing).await;
    let (number, marta) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let li = Uuid::new_v4();

    save(&app, &acme.li, number, li, Uuid::new_v4(), 1, "Weekly")
        .await
        .assert_ok();
    let won = save(&app, &acme.marta, number, marta, Uuid::new_v4(), 1, "Monthly, net 30").await;
    won.assert_ok();
    assert_eq!(won.json()["body"], "Monthly, net 30");
    assert_eq!(won.json()["new_version"], true);
    assert_eq!(
        won.json()["also_changed_by"],
        json!([{ "name": "Li Wei", "kind": "person", "client": "web" }])
    );

    let note = note(number).await?;
    assert_eq!((note.text_version, note.text_group), (3, 3));
    let kept: Vec<(i32, i64, String)> = versions(number)
        .await?
        .into_iter()
        .map(|version| (version.text_group, version.text_by, version.body))
        .collect();
    assert_eq!(kept[1], (2, acme.li_id, "Weekly".to_owned()));

    Ok(())
}

#[laravel::test]
async fn a_retried_save_names_other_writers_once_in_order_of_their_last_edit(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (number, opening) = create(&app, &a.marta, &a.billing, "Terms", "Monthly").await;
    let ana = support::person("Ana Sol", "ana.sol@acme.example", false).await?;
    let ana = support::sign_in(&app, &ana).await;
    join(&app, &ana, &a.billing).await;
    join(&app, &a.li, &a.billing).await;
    for (seen, person, terms) in [
        (1, &a.li, "Net 10"),
        (2, &ana, "Net 20"),
        (3, &a.marta, "Net 25"),
        (4, &a.li, "Net 30"),
    ] {
        save(&app, person, number, Uuid::new_v4(), Uuid::new_v4(), seen, terms)
            .await
            .assert_ok();
    }

    let request = Uuid::new_v4();
    let submit = async || save(&app, &a.marta, number, opening, request, 1, "Net 30").await;
    let first = submit().await;
    first.assert_ok();
    assert_eq!(
        first.json()["also_changed_by"],
        json!([
            { "name": "Ana Sol", "kind": "person", "client": "web" },
            { "name": "Li Wei", "kind": "person", "client": "web" }
        ])
    );
    save(&app, &ana, number, Uuid::new_v4(), Uuid::new_v4(), 5, "Net 45")
        .await
        .assert_ok();
    let again = submit().await;
    again.assert_ok();
    assert_eq!(again.json()["also_changed_by"], first.json()["also_changed_by"]);
    assert_eq!(again.json()["body"], "Net 30");

    Ok(())
}

#[laravel::test]
async fn a_resent_save_writes_nothing_and_says_when_a_later_write_replaced_it(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    join(&app, &acme.li, &acme.billing).await;
    let (number, opening) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let request = Uuid::new_v4();

    save(&app, &acme.marta, number, opening, request, 1, "Net 30")
        .await
        .assert_ok();
    save(&app, &acme.li, number, Uuid::new_v4(), Uuid::new_v4(), 2, "Net 45")
        .await
        .assert_ok();
    let resent = save(&app, &acme.marta, number, opening, request, 1, "Net 30").await;
    resent.assert_ok();
    assert_eq!(resent.json()["superseded"], true);
    assert_eq!(resent.json()["text_version"], 2);
    assert_eq!(resent.json()["body"], "Net 30");
    save(&app, &acme.marta, number, opening, request, 1, "Net 60")
        .await
        .assert_status(409);

    assert_eq!(note(number).await?.text_version, 3);
    assert_eq!(versions(number).await?.len(), 2);

    Ok(())
}

#[laravel::test]
async fn a_resent_save_of_unchanged_text_answers_as_first_and_does_not_undo_a_later_write(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    join(&app, &acme.li, &acme.billing).await;
    let (number, opening) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let request = Uuid::new_v4();

    let first = save(&app, &acme.marta, number, opening, request, 1, "Monthly").await;
    first.assert_ok();
    assert_eq!(first.json()["text_version"], 1);
    save(&app, &acme.li, number, Uuid::new_v4(), Uuid::new_v4(), 1, "Net 45")
        .await
        .assert_ok();
    let resent = save(&app, &acme.marta, number, opening, request, 1, "Monthly").await;
    resent.assert_ok();
    assert_eq!(resent.json()["text_version"], 1);
    assert_eq!(resent.json()["body"], "Monthly");
    assert_eq!(resent.json()["superseded"], true);

    let note = note(number).await?;
    assert_eq!((note.text_version, note.body.as_str()), (2, "Net 45"));

    Ok(())
}

#[laravel::test]
async fn note_text_is_stored_exactly_as_sent(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let body = "  indented\n\n- [ ] task\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nline with break  \n";
    let (number, opening) = create(&app, &acme.marta, &acme.billing, " Terms ", body).await;

    assert_eq!(note(number).await?.body, body);
    assert_eq!(note(number).await?.title, " Terms ");
    save(&app, &acme.marta, number, opening, Uuid::new_v4(), 1, "")
        .await
        .assert_ok();
    assert_eq!(note(number).await?.body, "");

    Ok(())
}

#[laravel::test]
async fn a_note_in_a_members_only_space_answers_like_a_missing_one(app: Application) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let payroll = space(&app, &acme.marta, "Payroll", "members_only").await;
    let (number, _) = create(&app, &acme.marta, &payroll, "Salaries", "Earlier").await;

    save(&app, &acme.marta, number, Uuid::new_v4(), Uuid::new_v4(), 1, "Private")
        .await
        .assert_ok();
    for suffix in ["versions", "versions/1"] {
        let url = format!("/notes/{number}/{suffix}");
        app.get(url.clone()).with_cookies_from(&acme.marta).await.assert_ok();
        app.get(url).with_cookies_from(&acme.li).await.assert_not_found();
    }

    let hidden = app.get(format!("/notes/{number}")).with_cookies_from(&acme.li).await;
    let missing = app
        .get(format!("/notes/{}", number + 100))
        .with_cookies_from(&acme.li)
        .await;
    hidden.assert_not_found();
    missing.assert_not_found();
    assert_eq!(
        hidden.text().replace(&format!("notes\\/{number}\""), "notes\\/N\""),
        missing
            .text()
            .replace(&format!("notes\\/{}\"", number + 100), "notes\\/N\"")
    );
    save(&app, &acme.li, number, Uuid::new_v4(), Uuid::new_v4(), 1, "Mine")
        .await
        .assert_not_found();
    app.post(format!("/spaces/{payroll}/notes"))
        .with_cookies_from(&acme.li)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": "x", "body": "", "tags": [] }))
        .await
        .assert_not_found();

    assert_eq!(note(number).await?.body, "Private");

    Ok(())
}

#[laravel::test]
async fn a_person_on_the_list_points_the_space_to_a_guide_note_and_a_stale_removal_keeps_the_newer_one(
    app: Application,
) -> laravel::Result<()> {
    let acme = acme(&app).await?;
    let (first, _) = create(&app, &acme.marta, &acme.billing, "How we write here", "").await;
    let (second, _) = create(&app, &acme.marta, &acme.billing, "Terms", "Monthly").await;
    let payroll = space(&app, &acme.marta, "Payroll", "members_only").await;
    let (elsewhere, _) = create(&app, &acme.marta, &payroll, "Salaries", "Private").await;

    let set = async |session: &TestResponse, note: serde_json::Value| {
        app.put(format!("/spaces/{}/guide", acme.billing))
            .with_cookies_from(session)
            .json(json!({ "note": note }))
            .await
    };
    let clear = async |note: i64| {
        app.delete(format!("/spaces/{}/guide/{note}", acme.billing))
            .with_cookies_from(&acme.marta)
            .await
    };
    let events = async || -> laravel::Result<Vec<(String, Option<serde_json::Value>)>> {
        db::table("space_events")
            .filter(col("kind").is_in(["guide_set", "guide_cleared"]))
            .order_by("id")
            .select(["kind", "detail"])
            .get()
            .await
    };
    let guide_is = async |number: Option<i64>| -> laravel::Result<()> {
        let listed = app
            .get(format!("/spaces/{}", acme.billing))
            .with_cookies_from(&acme.li)
            .await;
        let page = listed.assert_inertia();
        match number {
            Some(number) => page.equals("notes.0.number", number).equals("notes.0.guide", true),
            None => page.equals("notes.0.number", second).equals("notes.0.guide", false),
        };
        Ok(())
    };

    set(&acme.marta, json!(first)).await.assert_no_content();
    guide_is(Some(first)).await?;

    set(&acme.li, json!(second)).await.assert_forbidden();
    set(&acme.marta, json!(elsewhere)).await.assert_not_found();
    set(&acme.marta, json!(elsewhere + 100)).await.assert_not_found();
    set(&acme.marta, json!(null)).await.assert_unprocessable();
    clear(elsewhere).await.assert_not_found();
    clear(elsewhere + 100).await.assert_not_found();
    guide_is(Some(first)).await?;

    set(&acme.marta, json!(second)).await.assert_no_content();
    clear(first).await.assert_no_content();
    guide_is(Some(second)).await?;
    clear(second).await.assert_no_content();
    guide_is(None).await?;

    assert_eq!(
        events().await?,
        [
            (
                "guide_set".to_owned(),
                Some(json!({ "from": null, "to": first.to_string() }))
            ),
            (
                "guide_set".to_owned(),
                Some(json!({ "from": first.to_string(), "to": second.to_string() }))
            ),
            (
                "guide_cleared".to_owned(),
                Some(json!({ "from": second.to_string(), "to": null }))
            ),
        ]
    );

    Ok(())
}

async fn card(
    app: &Application,
    actor: &TestResponse,
    number: i64,
    seen: i32,
    change: serde_json::Value,
) -> TestResponse {
    app.put(format!("/notes/{number}/card"))
        .with_cookies_from(actor)
        .json(json!({"request":Uuid::new_v4(), "seen_card":seen, "change":change}))
        .await
}

fn assign(person: i64) -> serde_json::Value {
    json!({"kind":"create", "state":1, "assignee":person})
}

#[laravel::test]
async fn card_history_is_independent_of_text_sessions_and_restoring_text(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (n, _) = create(&app, &a.marta, &a.billing, "Terms", "Monthly").await;
    join(&app, &a.li, &a.billing).await;
    card(&app, &a.li, n, 0, assign(a.li_id)).await.assert_ok();
    let unchanged = save(&app, &a.li, n, Uuid::new_v4(), Uuid::new_v4(), 1, "Monthly").await;
    assert_eq!(unchanged.json()["also_changed_by"], json!([]));
    card(&app, &a.marta, n, 1, json!({"kind":"date","due":"2028-02-29"}))
        .await
        .assert_ok();
    let opening = Uuid::new_v4();
    save(&app, &a.li, n, opening, Uuid::new_v4(), 1, "Weekly")
        .await
        .assert_ok();
    card(&app, &a.li, n, 2, json!({"kind":"state","state":2}))
        .await
        .assert_ok();
    save(&app, &a.li, n, opening, Uuid::new_v4(), 2, "Daily")
        .await
        .assert_ok();
    let url = format!("/notes/{n}/versions");
    let history = app.get(&url).with_cookies_from(&a.li).await.json();
    assert_eq!(history["earlier"].as_array().unwrap().len(), 1);
    assert_eq!(history["cards"].as_array().unwrap().len(), 3);
    assert_eq!(history["cards"][1]["by"]["name"], "Marta Ruiz");
    assert_eq!(history["cards"][1]["by"]["client"], "web");
    assert!(history["cards"][1]["at"].is_string());
    let earlier = app.get(format!("{url}/1")).with_cookies_from(&a.li).await.json();
    assert_eq!(earlier["body"], "Monthly");
    save(
        &app,
        &a.li,
        n,
        Uuid::new_v4(),
        Uuid::new_v4(),
        3,
        earlier["body"].as_str().unwrap(),
    )
    .await
    .assert_ok();
    app.get(format!("/notes/{n}"))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .equals("note.card.value.state", 2)
        .equals("note.card.value.due", "2028-02-29")
        .equals("note.body", "Monthly");
    card(&app, &a.li, n, 3, json!({"kind":"remove"})).await.assert_ok();
    let after = app.get(url).with_cookies_from(&a.li).await.json();
    assert_eq!(after["cards"].as_array().unwrap().len(), 4);
    assert_eq!(after["cards"][3].get("value"), Some(&serde_json::Value::Null));
    assert_eq!(after["current"]["text_version"], 4);
    Ok(())
}

#[laravel::test]
async fn unrelated_fields_merge_but_reopening_or_replacing_a_changed_card_requires_a_new_decision(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (n, _) = create(&app, &a.marta, &a.billing, "Terms", "Monthly").await;
    join(&app, &a.li, &a.billing).await;
    let create = assign(a.li_id);
    card(&app, &a.marta, n, 0, create.clone()).await.assert_ok();
    let change = async |seen, intent| card(&app, &a.li, n, seen, intent).await;
    let doing = json!({"kind":"state","state":2});
    let remove = json!({"kind":"remove"});
    let done = json!({"kind":"state","state":3});
    let request = json!({"request":Uuid::new_v4(),"seen_card":1,"change":done});
    let finish = async || {
        app.put(format!("/notes/{n}/card"))
            .with_cookies_from(&a.marta)
            .json(request.clone())
            .await
    };
    let finished = finish().await;
    finished.assert_ok();
    assert_eq!(finish().await.json(), finished.json());
    let merged = change(1, json!({"kind":"date","due":"2027-01-01"})).await.json();
    assert_eq!(merged["current"]["value"]["state"], 3);
    assert_eq!(merged["current"]["value"]["due"], "2027-01-01");
    let conflict = change(1, doing.clone()).await;
    conflict.assert_status(409);
    assert_eq!(conflict.json()["conflict"]["by"]["name"], "Marta Ruiz");
    assert_eq!(conflict.json()["current"]["version"], 3);
    change(3, doing.clone()).await.assert_ok();
    let retry = finish().await.json();
    assert_eq!(retry["current"]["version"], 2);
    assert_eq!(retry["superseded"], true);
    change(2, remove.clone()).await.assert_status(409);
    change(4, remove).await.assert_ok();
    change(4, done.clone()).await.assert_status(409);
    change(4, json!({"kind":"reference","external_reference":"42"}))
        .await
        .assert_status(409);
    change(5, create).await.assert_ok();
    change(4, done).await.assert_status(409);
    let replaced = change(1, doing).await;
    replaced.assert_status(409);
    assert_eq!(replaced.json()["conflict"]["version"], 6);
    Ok(())
}

#[laravel::test]
async fn clearing_a_date_keeps_an_intervening_assignment_and_reference(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (n, _) = create(&app, &a.marta, &a.billing, "Returns", "").await;
    let change = async |seen, intent| card(&app, &a.marta, n, seen, intent).await;
    let author = note(n).await?.created_by;
    change(
        0,
        json!({"kind":"create","state":2,"assignee":author,"due":"2027-04-01","external_reference":"R42"}),
    )
    .await
    .assert_ok();
    let assigned = change(1, json!({"kind":"assignee","assignee":a.li_id})).await;
    assigned.assert_ok();
    assert_eq!(assigned.json()["current"]["value"]["due"], "2027-04-01");
    let cleared = change(1, json!({"kind":"clear_date"})).await;
    cleared.assert_ok();
    let current = &cleared.json()["current"];
    assert_eq!(current["version"], 3);
    assert_eq!(current["value"]["state"], 2);
    assert_eq!(current["value"]["assignee"]["name"], "Li Wei");
    assert_eq!(current["value"]["external_reference"], "R42");
    assert_eq!(current["value"]["due"], json!(null));
    let again = change(3, json!({"kind":"clear_date"})).await;
    assert_eq!(again.json()["current"], *current);
    change(2, json!({"kind":"date","due":"2027-04-02"}))
        .await
        .assert_status(409);
    Ok(())
}

#[laravel::test]
async fn assigning_a_card_requires_current_read_access_but_losing_it_does_not_block_other_edits(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (n, _) = create(&app, &a.marta, &a.billing, "Terms", "Monthly").await;
    let id = a.li_id;
    card(&app, &a.li, n, 0, assign(id)).await.assert_forbidden();
    let change = async |seen, intent| card(&app, &a.marta, n, seen, intent).await;
    change(0, assign(id)).await.assert_ok();
    app.get(format!("/notes/{n}"))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .equals("note.card.value.assignee.name", "Li Wei")
        .has_count("note.assignees", 0);
    let private = app
        .post("/spaces")
        .with_cookies_from(&a.marta)
        .json(json!({"name":"Hiring","visibility":"members_only"}))
        .await
        .json();
    let space = private["id"].as_str().unwrap();
    let (other, _) = create(&app, &a.marta, space, "Review", "").await;
    card(&app, &a.li, other, 0, assign(id)).await.assert_not_found();
    card(&app, &a.marta, other, 0, assign(id)).await.assert_unprocessable();
    let people = format!("/spaces/{space}/people");
    app.post(&people)
        .with_cookies_from(&a.marta)
        .json(json!({"person":id}))
        .await
        .assert_successful();
    card(&app, &a.marta, other, 0, assign(id)).await.assert_ok();
    app.delete(format!("{people}/{id}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    let edit = async |seen, intent| card(&app, &a.marta, other, seen, intent).await;
    edit(1, json!({"kind":"assignee","assignee":id}))
        .await
        .assert_unprocessable();
    edit(1, json!({"kind":"state","state":3})).await.assert_ok();
    edit(2, json!({"kind":"date","due":"2027-02-01"})).await.assert_ok();
    app.get(format!("/notes/{other}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .equals("note.card.value.assignee.name", "Li Wei")
        .equals("note.assignee_has_access", false)
        .equals("notes.0.assignee_has_access", false)
        .has_count("note.assignees", 1);
    Ok(())
}

#[laravel::test]
async fn invalid_card_changes_and_trash_never_replace_a_live_version(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (n, _) = create(&app, &a.marta, &a.billing, "Terms", "Monthly").await;
    let change = async |seen, intent| card(&app, &a.marta, n, seen, intent).await;
    change(0, json!({"kind":"create","state":1}))
        .await
        .assert_unprocessable();
    change(0, assign(99999)).await.assert_unprocessable();
    change(0, assign(a.li_id)).await.assert_ok();
    for invalid in [
        json!({"kind":"state","state":0}),
        json!({"kind":"date","due":"2027-02-29"}),
        json!({"kind":"date","due":"2027-01-01T23:00:00Z"}),
        json!({"kind":"assignee","assignee":99999}),
    ] {
        change(1, invalid).await.assert_unprocessable();
    }
    app.delete(format!("/notes/{n}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    change(1, json!({"kind":"remove"})).await.assert_not_found();
    app.put(format!("/spaces/{}/trash/{n}", a.billing))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    app.get(format!("/notes/{n}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .equals("note.card.version", 1)
        .equals("note.card.value.assignee.name", "Li Wei");
    Ok(())
}

#[laravel::test]
async fn the_board_lists_live_cards_and_reordering_columns_preserves_each_card(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let base = format!("/spaces/{}", a.billing);
    let (n, _) = create(&app, &a.marta, &a.billing, "Returns", "Check the labels").await;
    let mut details = assign(a.li_id);
    details["due"] = json!("2027-04-01");
    details["external_reference"] = json!("returns-42");
    card(&app, &a.marta, n, 0, details).await.assert_ok();
    let order = json!({"seen":[1,2,3], "order":[3,1,2]});
    for _ in 0..2 {
        app.put(format!("{base}/columns"))
            .with_cookies_from(&a.marta)
            .json(order.clone())
            .await
            .assert_no_content();
    }

    app.get(format!("{base}/history"))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .equals("space.states.0.id", 3)
        .equals("space.states.0.category", "finished")
        .equals("space.states.1.id", 1)
        .equals("space.states.1.category", "pending")
        .has_count("space.history", 2)
        .equals("space.history.0.kind", "columns_reordered")
        .equals("space.history.0.actor", "Marta Ruiz")
        .equals("space.history.0.from", json!([1, 2, 3]))
        .equals("space.history.0.to", json!([3, 1, 2]))
        .equals("notes.0.card.version", 1)
        .equals("notes.0.card.value.state", 1)
        .equals("notes.0.card.value.due", "2027-04-01")
        .equals("notes.0.card.value.external_reference", "returns-42")
        .equals("notes.0.card.value.assignee.name", "Li Wei");
    app.delete(format!("/notes/{n}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    app.get(&base)
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .has_count("notes", 0);
    Ok(())
}

#[laravel::test]
async fn space_states_have_stable_ids_even_when_names_match(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let base = format!("/spaces/{}", a.billing);
    let url = format!("{base}/states");
    let add = json!({"change":{"kind":"add","request":Uuid::new_v4(),"name":"Inspection","category":"pending"}});
    app.put(&url)
        .with_cookies_from(&a.li)
        .json(add.clone())
        .await
        .assert_forbidden();
    let change = |input: serde_json::Value| app.put(&url).with_cookies_from(&a.marta).json(input);
    for _ in 0..2 {
        let reply = change(add.clone()).await;
        reply.assert_ok();
        assert_eq!(reply.json()["id"], 4);
    }
    let mut other = add.clone();
    other["change"]["category"] = json!("in_progress");
    change(other).await.assert_status(409);
    for category in [json!("blocked"), json!(true), json!(null)] {
        let mut invalid = add.clone();
        invalid["change"]["category"] = category;
        change(invalid).await.assert_unprocessable();
    }
    let mut other = add.clone();
    other["change"]["name"] = json!("Duplicate request");
    change(other).await.assert_status(409);
    for name in ["  ".to_owned(), "x".repeat(81)] {
        change(json!({"change":{"kind":"add","request":Uuid::new_v4(),"name":name,"category":"pending"}}))
            .await
            .assert_unprocessable();
    }
    let second =
        change(json!({"change":{"kind":"add","request":Uuid::new_v4(),"name":"Inspection","category":"pending"}}))
            .await;
    second.assert_ok();
    let seen = &second.json()["states"][3];
    let edit = json!({"change":{"kind":"edit","seen":seen,"name":"Inspected","category":"finished"}});
    for _ in 0..2 {
        change(edit.clone()).await.assert_ok();
    }
    change(json!({"change":{"kind":"edit","seen":seen,"name":"Obsolete","category":"pending"}}))
        .await
        .assert_status(409);
    app.get(format!("{base}/history"))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .has_count("space.history", 4)
        .equals("space.history.0.kind", "state_edited")
        .equals("space.history.0.actor", "Marta Ruiz")
        .equals("space.history.0.from.en", "Inspection")
        .equals("space.history.0.from.category", "pending")
        .equals("space.history.0.to.en", "Inspected")
        .equals("space.history.0.to.category", "finished")
        .equals("space.history.1.kind", "state_added")
        .equals("space.states.3.es", "Inspected")
        .equals("space.states.4.id", 5)
        .equals("space.states.4.category", "pending");
    let (n, _) = create(&app, &a.marta, &a.billing, "Delivery", "Look again").await;
    card(&app, &a.marta, n, 0, assign(a.li_id)).await.assert_ok();
    card(&app, &a.marta, n, 1, json!({"kind":"state","state":4}))
        .await
        .assert_ok();
    let conflict = card(&app, &a.marta, n, 1, json!({"kind":"state","state":2})).await;
    conflict.assert_status(409);
    assert_eq!(conflict.json()["current"]["value"]["state"], 4);
    assert_eq!(conflict.json()["states"][3]["en"], "Inspected");
    let history = app.get(format!("/notes/{n}/versions")).with_cookies_from(&a.li).await;
    history.assert_ok();
    assert_eq!(history.json()["states"][3]["category"], "finished");
    Ok(())
}

#[laravel::test]
async fn a_reference_is_reserved_in_the_trash_and_released_only_by_purge_or_removal(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (one, _) = create(&app, &a.marta, &a.billing, "Review", "").await;
    let (two, _) = create(&app, &a.marta, &a.billing, "Follow up", "").await;
    let reference = "https://example.org/issues/42";
    let mut create_card = assign(a.li_id);
    create_card["external_reference"] = json!(format!(" {reference} "));
    let assign_ref = async |number| card(&app, &a.marta, number, 0, create_card.clone()).await;
    let assigned = assign_ref(one).await;
    assigned.assert_ok();
    assert_eq!(assigned.json()["current"]["value"]["external_reference"], reference);
    let duplicate = assign_ref(two).await;
    duplicate.assert_status(409);
    assert_eq!(duplicate.json(), json!({"reference_in_use":true}));
    let trash = format!("/spaces/{}/trash/{one}", a.billing);
    for _ in 0..2 {
        app.delete(format!("/notes/{one}"))
            .with_cookies_from(&a.marta)
            .await
            .assert_successful();
        assign_ref(two).await.assert_status(409);
        app.put(&trash).with_cookies_from(&a.marta).await.assert_successful();
        app.get(format!("/notes/{one}"))
            .with_cookies_from(&a.li)
            .await
            .assert_inertia()
            .equals("note.card.value.external_reference", reference);
    }
    card(&app, &a.marta, one, 1, json!({"kind":"remove"})).await.assert_ok();
    assign_ref(two).await.assert_ok();
    let history = app
        .get(format!("/notes/{one}/versions"))
        .with_cookies_from(&a.marta)
        .await;
    assert_eq!(history.json()["cards"][0]["value"]["external_reference"], reference);
    history.assert_ok().assert_json_path("cards.1.value", json!(null));
    app.delete(format!("/notes/{two}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    app.delete(format!("/spaces/{}/trash/{two}", a.billing))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    card(&app, &a.marta, one, 2, create_card).await.assert_ok();
    Ok(())
}

#[laravel::test]
async fn references_merge_independently_and_empty_values_are_not_reserved(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (n, _) = create(&app, &a.marta, &a.billing, "Review", "").await;
    let (other, _) = create(&app, &a.marta, &a.billing, "Invoice", "").await;
    for number in [n, other] {
        let mut create_card = assign(a.li_id);
        create_card["external_reference"] = json!("   ");
        let answer = card(&app, &a.marta, number, 0, create_card).await;
        answer
            .assert_ok()
            .assert_json_path("current.value.external_reference", json!(null));
    }
    let set = |value: &str| json!({"kind":"reference","external_reference":value});
    card(&app, &a.li, n, 1, set("42")).await.assert_forbidden();
    for value in ["x".repeat(2049), "a\u{2028}b".to_owned(), "a\u{2029}b".to_owned()] {
        card(&app, &a.marta, n, 1, set(&value)).await.assert_unprocessable();
    }
    card(&app, &a.marta, n, 1, set("42")).await.assert_ok();
    let merge = card(&app, &a.marta, n, 1, json!({"kind":"state","state":2})).await;
    merge.assert_ok();
    assert_eq!(merge.json()["current"]["value"]["external_reference"], "42");
    card(&app, &a.marta, n, 1, set("43")).await.assert_status(409);
    let sent = json!({"request":Uuid::new_v4(),"seen_card":3,"change":set("43")});
    let retry = async || {
        app.put(format!("/notes/{n}/card"))
            .with_cookies_from(&a.marta)
            .json(sent.clone())
            .await
    };
    retry().await.assert_ok();
    card(&app, &a.marta, n, 4, json!({"kind":"reference"}))
        .await
        .assert_unprocessable();
    card(&app, &a.marta, n, 4, set("")).await.assert_ok();
    let replay = retry().await;
    replay.assert_ok();
    assert_eq!(replay.json()["superseded"], true);
    assert_eq!(replay.json()["current"]["value"]["external_reference"], "43");
    card(&app, &a.marta, other, 1, set("43")).await.assert_ok();
    Ok(())
}

#[laravel::test]
async fn a_board_create_starts_both_histories_and_replays_without_overwriting_a_move(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let sent = json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Send quote","body":"","tags":[],
        "card":{"state":2,"assignee":a.li_id,"due":"2028-02-29"}});
    let post = async |data| {
        app.post(format!("/spaces/{}/notes", a.billing))
            .with_cookies_from(&a.marta)
            .json(data)
            .await
    };
    let created = post(sent.clone()).await;
    created.assert_ok();
    let n = created.json()["number"].as_i64().unwrap();
    let first = note(n).await?;
    assert_eq!((first.text_version, first.card_version), (1, 1));
    assert_eq!(first.card_by, Some(first.text_by));
    assert_eq!(first.card_at, Some(first.text_at));
    assert_eq!(first.card_client, Some(first.text_client));
    assert_eq!(first.assignee, Some(a.li_id));
    assert!(versions(n).await?.is_empty());
    card(&app, &a.marta, n, 1, json!({"kind":"state","state":1}))
        .await
        .assert_ok();
    assert_eq!(post(sent.clone()).await.json()["number"], n);
    let mut changed = sent;
    changed["card"]["state"] = json!(1);
    post(changed).await.assert_status(409);
    assert_eq!(counter().await?, 1);
    assert_eq!(note(n).await?.state, Some(1));
    let history = app
        .get(format!("/notes/{n}/versions"))
        .with_cookies_from(&a.marta)
        .await
        .json();
    assert_eq!(history["cards"][0]["value"]["due"], "2028-02-29");
    assert_eq!(history["cards"][0]["by"]["name"], "Marta Ruiz");
    Ok(())
}

#[laravel::test]
async fn a_rejected_board_create_spends_no_number_and_leaves_no_note(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let url = format!("/spaces/{}/notes", a.billing);
    let id = a.li_id;
    let mut data = json!({"opening":Uuid::new_v4(),"request":Uuid::new_v4(),"title":"Send quote","body":"","tags":[],
        "card":{"state":1,"assignee":id}});
    app.post(&url)
        .with_cookies_from(&a.li)
        .json(data.clone())
        .await
        .assert_forbidden();
    app.get(format!("/spaces/{}", a.billing))
        .with_cookies_from(&a.li)
        .await
        .assert_inertia()
        .has_count("space.assignees", 0);
    for invalid in [
        json!({"state":1,"assignee":99999}),
        json!({"state":99999,"assignee":id}),
        json!({"state":1,"assignee":id,"due":"0000-02-01"}),
        json!({"state":1,"assignee":id,"due":"2027-02-29"}),
        json!({"state":1,"assignee":id,"external_reference":"ignored"}),
        json!({"state":1}),
    ] {
        data["card"] = invalid;
        app.post(&url)
            .with_cookies_from(&a.marta)
            .json(data.clone())
            .await
            .assert_unprocessable();
    }
    data["title"] = json!("  ");
    data["card"] = json!({"state":1,"assignee":id});
    app.post(&url)
        .with_cookies_from(&a.marta)
        .json(data)
        .await
        .assert_unprocessable();
    assert_eq!(counter().await?, 0);
    app.assert_database_count("notes", 0).await;
    Ok(())
}

#[laravel::test]
async fn existing_board_and_history_keep_their_categories_when_a_column_changes(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let space: Uuid = a.billing.parse().unwrap();
    let request = Uuid::new_v4();
    let review = json!({"id":4,"en":"Review","es":"Revisión","finished":false,"request":request});
    let doing = json!({"id":2,"en":"Build","es":"Construcción","finished":false});
    let closed = json!({"id":2,"en":"Built","es":"Construida","finished":true});
    let states = json!([review, closed, {"id":1,"en":"Next","es":"Siguiente","finished":false}]);
    db::table("spaces")
        .filter(col("id").eq(space))
        .update(db::values! {states:db::Json(states.clone())})
        .await?;
    let detail = json!({"from":doing,"to":closed});
    db::table("space_events")
        .insert(db::values! {
            space_id:space, actor_id:a.li_id, client:"web", kind:"state_edited", detail:db::Json(detail.clone()),
            created_at:laravel::now(),updated_at:laravel::now(),
        })
        .await?;
    let base = format!("/spaces/{space}");
    let history = format!("{base}/history");
    app.get(&history)
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .equals("space.states.0.category", "pending")
        .equals("space.states.1.category", "finished")
        .equals("space.history.0.from.category", "in_progress")
        .equals("space.history.0.to.category", "finished");
    let original: Option<serde_json::Value> = db::table("spaces").filter(col("id").eq(space)).value("states").await?;
    assert_eq!(original, Some(states));
    let mut seen = review;
    seen.as_object_mut().unwrap().remove("finished");
    seen["category"] = json!("pending");
    app.put(format!("{base}/states"))
        .with_cookies_from(&a.marta)
        .json(json!({"change":{"kind":"edit","seen":seen,"name":null,"category":"in_progress"}}))
        .await
        .assert_ok();
    app.get(&history)
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .equals("space.states.0.id", 4)
        .equals("space.states.0.request", request.to_string())
        .equals("space.states.0.es", "Revisión")
        .equals("space.states.0.category", "in_progress")
        .equals("space.states.1.category", "finished")
        .equals("space.history.0.from.category", "pending")
        .equals("space.history.1.from.category", "in_progress");
    let original: Option<serde_json::Value> = db::table("space_events")
        .filter(col("space_id").eq(space) & col("actor_id").eq(a.li_id))
        .value("detail")
        .await?;
    assert_eq!(original, Some(detail));
    Ok(())
}

#[laravel::test]
async fn reordering_and_renaming_keep_an_explicit_column_category(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let space: Uuid = a.billing.parse().unwrap();
    let base = format!("/spaces/{space}");
    let request = Uuid::new_v4();
    let review =
        json!({"id":4,"en":"Review","es":"Revisión","finished":false,"category":"in_progress","request":request});
    let states = json!([{"id":1,"en":"Next","es":"Siguiente","finished":false},review]);
    db::table("spaces")
        .filter(col("id").eq(space))
        .update(db::values! {states:db::Json(states)})
        .await?;
    app.put(format!("{base}/columns"))
        .with_cookies_from(&a.marta)
        .json(json!({"seen":[1,4],"order":[4,1]}))
        .await
        .assert_no_content();
    app.get(&base)
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .equals("space.states.0.category", "in_progress");
    let edit = |seen: serde_json::Value, finished| {
        app.put(format!("{base}/states"))
            .with_cookies_from(&a.marta)
            .json(json!({"change":{"kind":"edit","seen":seen,"name":"Review copy","finished":finished}}))
    };
    let renamed = edit(review, false).await;
    renamed.assert_ok();
    let saved = renamed.json()["states"][0].clone();
    assert_eq!(saved["category"], "in_progress");
    assert_eq!(saved["request"], request.to_string());
    let closed = edit(saved, true).await;
    closed.assert_ok();
    assert_eq!(closed.json()["states"][0]["finished"], true);
    assert_eq!(closed.json()["states"][0]["category"], "finished");
    let add = json!({"kind":"add","name":"Ready","request":Uuid::new_v4(),"finished":false});
    let added = app
        .put(format!("{base}/states"))
        .with_cookies_from(&a.marta)
        .json(json!({"change":add}))
        .await;
    added.assert_ok();
    assert_eq!(added.json()["states"][2]["category"], "pending");
    assert_eq!(added.json()["states"][2]["finished"], false);
    let mut ambiguous = add;
    ambiguous["category"] = json!("in_progress");
    app.put(format!("{base}/states"))
        .with_cookies_from(&a.marta)
        .json(json!({"change":ambiguous}))
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn opening_a_note_resolves_authors_and_assignees_who_left_a_members_only_space(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let finance = space(&app, &a.marta, "Finance", "members_only").await;
    app.post(format!("/spaces/{finance}/people"))
        .with_cookies_from(&a.marta)
        .json(json!({ "person": a.li_id }))
        .await
        .assert_no_content();

    let (number, _) = create(&app, &a.li, &finance, "Budget", "Draft numbers").await;
    card(&app, &a.li, number, 0, assign(a.li_id)).await.assert_ok();

    app.delete(format!("/spaces/{finance}/membership"))
        .with_cookies_from(&a.li)
        .await
        .assert_no_content();

    app.get(format!("/notes/{number}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .component("Space")
        .has_count("space.people", 1)
        .has_count("space.assignees", 1)
        .equals("notes.0.by.name", "Li Wei")
        .equals("notes.0.assignee_has_access", false)
        .equals("note.origin.name", "Li Wei")
        .equals("note.by.name", "Li Wei")
        .equals("note.card.value.assignee.name", "Li Wei")
        .equals("note.assignee_has_access", false)
        .equals("note.can_write", true)
        .has_count("note.assignees", 1);

    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_no_content();

    app.get(format!("/notes/{number}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .component("Space")
        .has_count("space.assignees", 1)
        .equals("note.can_write", false)
        .has_count("note.assignees", 0)
        .equals("note.assignee_has_access", false)
        .equals("note.trashed.by.name", "Marta Ruiz");

    Ok(())
}

#[laravel::test]
async fn a_recorded_deletion_reserves_the_state_number_and_creation_request(app: Application) -> laravel::Result<()> {
    use app::models::{Change, Client, ColumnCategory, SpaceEvent, SpaceEventKind, State};

    let a = acme(&app).await?;
    let request = Uuid::new_v4();
    let from = State {
        id: 4,
        category: ColumnCategory::Pending,
        en: "Review".into(),
        es: "Review".into(),
        request: Some(request),
    };
    join(&app, &a.li, &a.billing).await;
    SpaceEvent::record(
        a.billing.parse().unwrap(),
        SpaceEventKind::StateDeleted,
        a.li_id,
        Client::Web,
        None,
        Some(Change::DeletedState {
            from,
            to: None,
            position: 3,
        }),
    )
    .await?;
    let url = format!("/spaces/{}/states", a.billing);
    let add = |id: Uuid| {
        app.put(&url).with_cookies_from(&a.marta).json(json!({
            "change":{"kind":"add", "name":"Review", "request":id, "category":"pending"}
        }))
    };
    add(request).await.assert_status(409);
    assert_eq!(add(Uuid::new_v4()).await.json()["id"], 5);
    Ok(())
}

#[laravel::test]
async fn deleting_a_state_moves_live_and_trashed_cards_and_keeps_their_history(
    app: Application,
) -> laravel::Result<()> {
    app.travel_to("2027-03-01T12:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let a = acme(&app).await?;
    let base = format!("/spaces/{}", a.billing);
    let url = format!("{base}/states");
    let change = |input: serde_json::Value| app.put(&url).with_cookies_from(&a.marta).json(json!({"change":input}));
    let add = json!({"kind":"add","request":Uuid::new_v4(),"name":"Review","category":"in_progress"});
    let states = change(add.clone()).await.json()["states"].clone();
    let (active, _) = create(&app, &a.marta, &a.billing, "Labels", "Check the print run").await;
    let (trash, _) = create(&app, &a.marta, &a.billing, "Cover", "Use the new photo").await;
    for number in [active, trash] {
        let mut data = assign(a.li_id);
        data["state"] = json!(4);
        data["due"] = json!("2027-04-01");
        data["external_reference"] = json!(format!("print-{number}"));
        card(&app, &a.marta, number, 0, data).await.assert_ok();
    }
    app.delete(format!("/notes/{trash}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    app.put(format!("/inbox/{active}"))
        .with_cookies_from(&a.li)
        .json(json!({"person":a.li_id,"revision":1,"until":"2027-04-01"}))
        .await
        .assert_successful();
    let remove = json!({"kind":"delete","seen":states[3],"destination":states[1],"counts":{"active":1,"trash":1}});
    change(remove.clone()).await.assert_ok();
    change(remove).await.assert_status(409);
    change(add.clone()).await.assert_status(409);
    let mut other = add;
    other["request"] = json!(Uuid::new_v4());
    assert_eq!(change(other).await.json()["id"], 5);
    let live = note(active).await?;
    assert_eq!(
        (live.state, live.card_version, live.assignee),
        (Some(2), 2, Some(a.li_id))
    );
    assert_eq!(live.due.unwrap().to_string(), "2027-04-01");
    assert_eq!(live.external_reference, Some(format!("print-{active}")));
    assert!(
        app::models::AttentionRevision::latest(live.id, a.li_id)
            .await?
            .unwrap()
            .active
    );
    change(json!({"kind":"delete","seen":states[1],"destination":states[2],"counts":{"active":1,"trash":1}}))
        .await
        .assert_ok();
    let deleted = note(trash).await?;
    assert!(deleted.trashed_at.is_some());
    assert_eq!(deleted.state, Some(3));
    assert!(
        !app::models::AttentionRevision::latest(live.id, a.li_id)
            .await?
            .unwrap()
            .active
    );
    app.put(format!("{base}/trash/{trash}"))
        .with_cookies_from(&a.marta)
        .await
        .assert_successful();
    let history = app
        .get(format!("/notes/{trash}/versions"))
        .with_cookies_from(&a.li)
        .await
        .json();
    for (index, id) in [4, 2, 3].into_iter().enumerate() {
        assert_eq!(history["cards"][index]["value"]["state"], id);
        assert_eq!(history["cards"][index]["by"]["name"], "Marta Ruiz");
        assert!(history["states"].as_array().unwrap().iter().any(|s| s["id"] == id));
    }
    app.get(format!("{base}/history"))
        .with_cookies_from(&a.marta)
        .await
        .assert_inertia()
        .equals("space.history.1.kind", "state_deleted")
        .equals("space.history.1.from.id", 2)
        .equals("space.history.1.to.id", 3)
        .has_count("space.states", 3);
    card(&app, &a.marta, active, 3, json!({"kind":"state","state":4}))
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn deleting_a_state_requires_current_access_counts_and_destinations(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let base = format!("/spaces/{}", a.billing);
    let url = format!("{base}/states");
    let (n, _) = create(&app, &a.marta, &a.billing, "Delivery", "").await;
    let states = card(&app, &a.marta, n, 0, assign(a.li_id)).await.json()["states"].clone();
    let remove = |seen: usize, to: Option<usize>, active: u64| json!({"change":{"kind":"delete","seen":states[seen],"destination":to.map(|i|&states[i]),"counts":{"active":active,"trash":0}}});
    let change = |data| app.put(&url).with_cookies_from(&a.marta).json(data);
    let empty = remove(1, None, 0);
    app.put(&url)
        .with_cookies_from(&a.li)
        .json(empty.clone())
        .await
        .assert_forbidden();
    change(remove(0, None, 0)).await.assert_status(409);
    change(remove(0, None, 1)).await.assert_unprocessable();
    change(remove(0, Some(0), 1)).await.assert_unprocessable();
    let mut stale = remove(0, Some(2), 1);
    stale["change"]["destination"]["category"] = json!("pending");
    change(stale).await.assert_status(409);
    assert_eq!(note(n).await?.card_version, 1);
    change(empty).await.assert_ok();
    change(remove(0, Some(1), 1)).await.assert_status(409);
    change(remove(2, None, 0)).await.assert_ok();
    change(remove(0, None, 1)).await.assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn a_drop_changes_the_shared_board_without_editing_the_card(app: Application) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let (first, _) = create(&app, &a.marta, &a.billing, "Pack", "").await;
    let (second, _) = create(&app, &a.marta, &a.billing, "Send", "").await;
    for n in [first, second] {
        card(&app, &a.marta, n, 0, assign(a.li_id)).await.assert_ok();
    }
    let board = async || app.get(format!("/spaces/{}", a.billing)).with_cookies_from(&a.li).await;
    let before = board().await;
    let rows = before.assert_inertia().prop("notes").unwrap().clone();
    assert_eq!(rows[0]["number"], second);
    assert_eq!(rows[0]["position"], 2);
    let request = json!({"request":Uuid::new_v4(),"seen_card":1,"change":{"kind":"state","state":1},
        "placement":{"movement":rows[0]["movement"],"gap":{"previous":null,"next":first}}});
    let send = async |body| {
        app.put(format!("/notes/{second}/card"))
            .with_cookies_from(&a.marta)
            .json(body)
            .await
    };
    app.put(format!("/notes/{second}/card"))
        .with_cookies_from(&a.li)
        .json(request.clone())
        .await
        .assert_forbidden();
    let placed = send(request.clone()).await;
    placed.assert_ok();
    assert_eq!(send(request.clone()).await.json(), placed.json());
    let after = board().await;
    after
        .assert_inertia()
        .equals("notes.0.position", 1)
        .equals("notes.1.position", 2)
        .equals("notes.0.card.version", 1);
    assert_eq!(versions(second).await?.len(), 1);
    let mut stale = request.clone();
    stale["request"] = json!(Uuid::new_v4());
    stale["placement"]["gap"]["previous"] = json!(first);
    stale["placement"]["gap"]["next"] = json!(null);
    send(stale.clone()).await.assert_status(409);
    let mut collapsed = stale.clone();
    collapsed["placement"]["gap"] = json!(null);
    collapsed["change"]["state"] = json!(3);
    send(collapsed).await.assert_status(409);
    stale["placement"]["movement"] = after.assert_inertia().prop("notes.0.movement").unwrap().clone();
    send(stale).await.assert_ok();
    assert_eq!(send(request).await.json()["superseded"], true);
    board().await.assert_inertia().equals("notes.0.position", 2);
    Ok(())
}

#[laravel::test]
async fn a_drop_checks_both_neighbors_and_restoration_appends_without_reviving_old_moves(
    app: Application,
) -> laravel::Result<()> {
    let a = acme(&app).await?;
    let url = format!("/spaces/{}", a.billing);
    let board = async || app.get(&url).with_cookies_from(&a.marta).await;
    let mut numbers = vec![];
    for title in ["Pack", "Print", "Send"] {
        let (n, _) = create(&app, &a.marta, &a.billing, title, "").await;
        card(&app, &a.marta, n, 0, assign(a.li_id)).await.assert_ok();
        numbers.push(n);
    }
    let [pack, print, send] = numbers[..] else {
        unreachable!()
    };
    for n in [pack, send] {
        card(&app, &a.marta, n, 1, json!({"kind":"state","state":2}))
            .await
            .assert_ok();
    }
    let movement = board().await.assert_inertia().prop("notes.1.movement").unwrap().clone();
    let insert = async |previous: Option<i64>, next: Option<i64>| {
        app.put(format!("/notes/{print}/card"))
            .with_cookies_from(&a.marta)
            .json(
                json!({"request":Uuid::new_v4(),"seen_card":1,"change":{"kind":"state","state":2},
            "placement":{"movement":movement,"gap":{"previous":previous,"next":next}}}),
            )
            .await
    };
    insert(None, Some(send)).await.assert_status(409);
    insert(Some(pack), None).await.assert_status(409);
    insert(Some(send), Some(pack)).await.assert_status(409);
    assert_eq!(note(print).await?.state, Some(1));
    insert(Some(pack), Some(send)).await.assert_ok();
    board()
        .await
        .assert_inertia()
        .equals("notes.1.position", 2)
        .equals("notes.1.card.version", 2);
    let trash = format!("{url}/trash/{print}");
    for restore in [true, false] {
        app.delete(format!("/notes/{print}"))
            .with_cookies_from(&a.marta)
            .await
            .assert_successful();
        if restore {
            app.put(&trash).with_cookies_from(&a.marta).await.assert_successful();
            let restored = board().await;
            restored.assert_inertia().equals("notes.1.position", 3);
            assert_ne!(restored.assert_inertia().prop("notes.1.movement").unwrap(), &movement);
        } else {
            app.delete(&trash).with_cookies_from(&a.marta).await.assert_successful();
        }
    }
    let snapshots = db::table("board_orders")
        .pluck::<db::Json<serde_json::Value>>("cards")
        .await?;
    for order in snapshots {
        assert!(order.0.as_array().unwrap().iter().all(|slot| slot["number"] != print));
    }
    board()
        .await
        .assert_inertia()
        .equals("notes.0.position", 2)
        .equals("notes.1.position", 1);
    Ok(())
}
