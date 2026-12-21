mod note_support;
mod support;

use app::models::{Attachment, Client};
use laravel::db::{self, col};
use laravel::http::client::Attachment as Upload;
use laravel::storage::{self, FakeDisk};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use note_support::{Acme, acme, join, space};
use serde_json::Value;

async fn with_note(app: &Application) -> laravel::Result<(Acme, i64, FakeDisk)> {
    let disk = storage::fake(Attachment::DISK)?;
    let acme = acme(app).await?;
    let terms = create(app, &acme.marta, &acme.billing, "Terms", "Monthly").await;

    Ok((acme, terms, disk))
}

async fn create(app: &Application, session: &TestResponse, space: &str, title: &str, body: &str) -> i64 {
    let created = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(session)
        .json(json!({ "opening": Uuid::new_v4(), "request": Uuid::new_v4(), "title": title, "body": body, "tags": [] }))
        .await;
    created.assert_ok();

    created.json()["number"].as_i64().expect("the note has a number")
}

async fn attach(app: &Application, session: &TestResponse, number: i64, upload: Upload) -> TestResponse {
    app.post(format!("/notes/{number}/attachments"))
        .with_cookies_from(session)
        .header("accept", "application/json")
        .attach("file", upload)
        .await
}

async fn attached(app: &Application, session: &TestResponse, number: i64, upload: Upload) -> String {
    let attached = attach(app, session, number, upload).await;
    attached.assert_ok();

    attached.json()["id"].as_str().expect("the file has an id").to_owned()
}

async fn open(app: &Application, session: &TestResponse, number: i64, file: &str) -> TestResponse {
    app.get(format!("/notes/{number}/attachments/{file}"))
        .with_cookies_from(session)
        .await
}

async fn remove(app: &Application, session: &TestResponse, number: i64, file: &str) -> TestResponse {
    app.delete(format!("/notes/{number}/attachments/{file}"))
        .with_cookies_from(session)
        .await
}

async fn page(app: &Application, session: &TestResponse, path: &str) -> Value {
    let page = app.get(path).with_cookies_from(session).await;
    page.assert_ok();

    Value::Object(page.assert_inertia().page().props.clone())
}

fn names(note: &Value) -> Vec<&str> {
    note["note"]["files"]
        .as_array()
        .expect("the note lists its files")
        .iter()
        .map(|file| file["name"].as_str().expect("a file has a name"))
        .collect()
}

fn pdf(name: &str) -> Upload {
    Upload::from_data(
        b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n".to_vec(),
        name,
    )
}

#[laravel::test]
async fn a_writer_attaches_files_and_the_note_lists_them_without_changing_its_text(
    app: Application,
) -> laravel::Result<()> {
    let (acme, terms, disk) = with_note(&app).await?;

    let contract = attach(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    contract.assert_ok();
    assert_eq!(contract.json()["name"], "contract.pdf");
    assert_eq!(contract.json()["by"]["name"], "Marta Ruiz");
    assert_eq!(contract.json()["opens"], true);
    let contract = contract.json()["id"].as_str().expect("the file has an id").to_owned();
    attached(&app, &acme.marta, terms, Upload::fake_image("dock.png", 8, 8)).await;
    attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;

    let shown = page(&app, &acme.li, &format!("/notes/{terms}")).await;
    assert_eq!(names(&shown), ["contract.pdf", "dock.png", "contract.pdf"]);
    assert_eq!(shown["note"]["files"][0]["size"], 48);
    assert_eq!(shown["note"]["text_version"], 1);
    assert_eq!(shown["note"]["body"], "Monthly");
    assert_eq!(shown["notes"][0]["files"], 3);
    disk.assert_exists(&contract).await;

    Ok(())
}

#[laravel::test]
async fn a_reader_opens_pictures_and_pdfs_in_the_browser_and_downloads_everything_else(
    app: Application,
) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let picture = attached(&app, &acme.marta, terms, Upload::fake_image("dock.png", 8, 8)).await;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    let page_with_script = Upload::from_data(b"<script>alert(1)</script>".to_vec(), "notes.html").mime("text/html");
    let scripted = attached(&app, &acme.marta, terms, page_with_script).await;
    let drawing = Upload::from_data(
        b"<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>".to_vec(),
        "plan.svg",
    )
    .mime("image/svg+xml");
    let drawing = attached(&app, &acme.marta, terms, drawing).await;

    for (file, kind, disposition, name, prefix) in [
        (&picture, "image/png", "inline", "dock.png", b"\x89PNG".as_slice()),
        (&contract, "application/pdf", "inline", "contract.pdf", b"%PDF-"),
        (
            &scripted,
            "application/octet-stream",
            "attachment",
            "notes.html",
            b"<script>",
        ),
        (&drawing, "application/octet-stream", "attachment", "plan.svg", b"<svg "),
    ] {
        let opened = open(&app, &acme.li, terms, file).await;
        opened.assert_ok();
        opened.assert_header("content-type", kind);
        opened.assert_header("content-disposition", &format!("{disposition}; filename=\"{name}\""));
        opened.assert_header("x-content-type-options", "nosniff");
        opened.assert_header("content-security-policy", "sandbox; default-src 'none'");
        opened.assert_header("cache-control", "private, no-store");
        assert!(opened.bytes().starts_with(prefix), "{name}");
    }
    let shown = page(&app, &acme.li, &format!("/notes/{terms}")).await;
    assert_eq!(shown["note"]["files"][2]["opens"], false);
    assert_eq!(shown["note"]["files"][3]["opens"], false);

    Ok(())
}

#[laravel::test]
async fn a_reader_who_has_not_joined_can_neither_attach_nor_remove(app: Application) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;

    attach(&app, &acme.li, terms, pdf("other.pdf")).await.assert_forbidden();
    remove(&app, &acme.li, terms, &contract).await.assert_forbidden();

    let shown = page(&app, &acme.li, &format!("/notes/{terms}")).await;
    assert_eq!(names(&shown), ["contract.pdf"]);
    assert_eq!(shown["note"]["can_write"], false);
    assert_eq!(db::table("attachments").count().await?, 1);

    Ok(())
}

#[laravel::test]
async fn a_file_in_a_members_only_space_answers_like_one_that_does_not_exist(app: Application) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let payroll = space(&app, &acme.marta, "Payroll", "members_only").await;
    let salaries = create(&app, &acme.marta, &payroll, "Salaries", "March").await;
    let sheet = attached(&app, &acme.marta, salaries, pdf("salaries.pdf")).await;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    let missing_note = salaries + 100;
    let missing_file = Uuid::new_v4().to_string();

    let [hidden, missing] = [salaries, missing_note].map(|number| {
        app.get(format!("/notes/{number}/attachments/{sheet}"))
            .with_cookies_from(&acme.li)
            .header("accept", "application/json")
    });
    let (hidden, missing) = (hidden.await, missing.await);
    hidden.assert_not_found();
    missing.assert_not_found();
    assert_eq!(hidden.text(), missing.text());

    for (number, file) in [(salaries, &sheet), (missing_note, &sheet)] {
        attach(&app, &acme.li, number, pdf("other.pdf"))
            .await
            .assert_not_found();
        remove(&app, &acme.li, number, file).await.assert_not_found();
    }
    open(&app, &acme.marta, terms, &sheet).await.assert_not_found();
    open(&app, &acme.marta, terms, &missing_file).await.assert_not_found();
    remove(&app, &acme.marta, terms, &sheet).await.assert_not_found();
    open(&app, &acme.marta, salaries, &sheet).await.assert_ok();
    open(&app, &acme.marta, terms, &contract).await.assert_ok();
    assert_eq!(db::table("attachments").count().await?, 2);
    assert_eq!(
        db::table("attachments")
            .filter(col("removed_at").is_not_null())
            .count()
            .await?,
        0
    );

    Ok(())
}

#[laravel::test]
async fn a_signed_out_request_reaches_no_file(app: Application) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;

    app.get(format!("/notes/{terms}/attachments/{contract}"))
        .await
        .assert_redirect_to("/sign-in");
    app.post(format!("/notes/{terms}/attachments"))
        .header("accept", "application/json")
        .attach("file", pdf("other.pdf"))
        .await
        .assert_unauthorized();
    app.delete(format!("/notes/{terms}/attachments/{contract}"))
        .header("accept", "application/json")
        .await
        .assert_unauthorized();
    assert_eq!(db::table("attachments").count().await?, 1);

    Ok(())
}

#[laravel::test]
async fn a_file_over_25_megabytes_is_refused_and_nothing_is_stored(app: Application) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;

    attach(&app, &acme.marta, terms, Upload::fake("video.mov", 25 * 1024 + 1))
        .await
        .assert_invalid(&["file"]);
    attach(&app, &acme.marta, terms, Upload::fake("video.mov", 27 * 1024))
        .await
        .assert_status(413);

    assert_eq!(db::table("attachments").count().await?, 0);
    let stored: Vec<String> = storage::disk(Attachment::DISK)?.files("").try_collect().await?;
    assert_eq!(stored, Vec::<String>::new());

    Ok(())
}

#[laravel::test]
async fn a_removed_file_leaves_the_note_and_stays_stored_with_who_removed_it(app: Application) -> laravel::Result<()> {
    let (acme, terms, disk) = with_note(&app).await?;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    attached(&app, &acme.marta, terms, Upload::fake_image("dock.png", 8, 8)).await;

    join(&app, &acme.li, &acme.billing).await;
    remove(&app, &acme.li, terms, &contract).await.assert_no_content();
    remove(&app, &acme.marta, terms, &contract).await.assert_no_content();

    let shown = page(&app, &acme.marta, &format!("/notes/{terms}")).await;
    assert_eq!(names(&shown), ["dock.png"]);
    assert_eq!(shown["notes"][0]["files"], 1);
    assert_eq!(shown["note"]["text_version"], 1);
    open(&app, &acme.marta, terms, &contract).await.assert_not_found();
    let removed = Attachment::query()
        .filter(Attachment::removed_at.is_not_null())
        .first_or_fail()
        .await?;
    assert_eq!(removed.id.to_string(), contract);
    assert_eq!(removed.name, "contract.pdf");
    assert_eq!(removed.removed_by, Some(acme.li_id));
    assert_eq!(removed.removed_client, Some(Client::Web));
    disk.assert_exists(&contract).await;

    Ok(())
}

#[laravel::test]
async fn a_note_in_the_trash_takes_no_new_file_and_shows_its_files_to_people_who_can_restore_it(
    app: Application,
) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    app.delete(format!("/notes/{terms}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();

    attach(&app, &acme.marta, terms, pdf("other.pdf"))
        .await
        .assert_not_found();
    remove(&app, &acme.marta, terms, &contract).await.assert_not_found();
    open(&app, &acme.marta, terms, &contract).await.assert_ok();
    open(&app, &acme.li, terms, &contract).await.assert_not_found();
    assert_eq!(db::table("attachments").count().await?, 1);

    Ok(())
}

#[laravel::test]
async fn purging_a_note_removes_its_files_from_the_disk_removed_ones_included(app: Application) -> laravel::Result<()> {
    let (acme, terms, disk) = with_note(&app).await?;
    let refunds = create(&app, &acme.marta, &acme.billing, "Refunds", "Thirty days").await;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    let draft = attached(&app, &acme.marta, terms, pdf("draft.pdf")).await;
    let kept = attached(&app, &acme.marta, refunds, pdf("policy.pdf")).await;
    remove(&app, &acme.marta, terms, &draft).await.assert_no_content();
    app.delete(format!("/notes/{terms}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();

    app.delete(format!("/spaces/{}/trash/{terms}", acme.billing))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();

    disk.assert_missing(&contract).await;
    disk.assert_missing(&draft).await;
    disk.assert_exists(&kept).await;
    assert_eq!(db::table("attachments").count().await?, 1);
    open(&app, &acme.marta, terms, &contract).await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn purging_a_space_removes_the_files_of_its_notes_from_the_disk(app: Application) -> laravel::Result<()> {
    let (acme, terms, disk) = with_note(&app).await?;
    let archive = space(&app, &acme.marta, "Archive", "members_only").await;
    let old = create(&app, &acme.marta, &archive, "Old terms", "Yearly").await;
    let scan = attached(&app, &acme.marta, old, pdf("scan.pdf")).await;
    let contract = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    app.delete(format!("/spaces/{archive}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();

    app.delete(format!("/spaces/deleted/{archive}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();

    disk.assert_missing(&scan).await;
    disk.assert_exists(&contract).await;
    assert_eq!(db::table("attachments").count().await?, 1);

    Ok(())
}

#[laravel::test]
async fn a_file_keeps_only_the_last_part_of_the_name_it_was_sent_with(app: Application) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;

    for (sent, kept) in [
        ("..\\..\\boot/../passwd.pdf", "passwd.pdf"),
        ("folder\\receipt.pdf", "receipt.pdf"),
        ("invoice\u{202E}fdp.exe", "invoicefdp.exe"),
    ] {
        attach(&app, &acme.marta, terms, pdf(sent))
            .await
            .assert_ok()
            .assert_json_path("name", kept);
    }

    Ok(())
}

#[laravel::test]
async fn a_new_note_with_no_text_is_saved_so_a_file_can_be_attached_to_it(app: Application) -> laravel::Result<()> {
    let (acme, _terms, _disk) = with_note(&app).await?;

    let blank = create(&app, &acme.marta, &acme.billing, "", "").await;
    attached(&app, &acme.marta, blank, pdf("contract.pdf")).await;

    let shown = page(&app, &acme.marta, &format!("/notes/{blank}")).await;
    assert_eq!(shown["note"]["title"], "");
    assert_eq!(names(&shown), ["contract.pdf"]);

    Ok(())
}

async fn restore(app: &Application, session: &TestResponse, number: i64, file: &str, revision: i32) -> TestResponse {
    app.put(format!("/notes/{number}/attachments/{file}"))
        .with_cookies_from(session)
        .json(json!({"revision":revision}))
        .await
}

#[laravel::test]
async fn readers_identify_removed_files_but_only_a_writer_can_restore_one(app: Application) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let file = attached(&app, &acme.marta, terms, pdf("contract.pdf")).await;
    let path = format!("/notes/{terms}");
    let before = page(&app, &acme.marta, &path).await;
    remove(&app, &acme.marta, terms, &file).await.assert_no_content();
    let shown = page(&app, &acme.li, &path).await;
    let removed = &shown["note"]["removed_files"][0];
    assert_eq!(removed["id"], file);
    assert_eq!(removed["name"], "contract.pdf");
    assert_eq!(removed["size"], 48);
    assert_eq!(removed["by"]["name"], "Marta Ruiz");
    assert!(removed["at"].is_string());
    assert_eq!(shown["notes"][0]["files"], 0);
    open(&app, &acme.li, terms, &file).await.assert_not_found();
    restore(&app, &acme.li, terms, &file, 0).await.assert_forbidden();
    let other = create(&app, &acme.marta, &acme.billing, "Quote", "New").await;
    restore(&app, &acme.marta, other, &file, 0).await.assert_not_found();
    join(&app, &acme.li, &acme.billing).await;
    for _ in 0..2 {
        restore(&app, &acme.li, terms, &file, 0).await.assert_no_content();
    }
    let after = page(&app, &acme.li, &path).await;
    assert_eq!(names(&after), ["contract.pdf"]);
    assert_eq!(after["note"]["removed_files"], json!([]));
    for key in ["by", "at", "id", "name", "size"] {
        assert_eq!(after["note"]["files"][0][key], before["note"]["files"][0][key]);
    }
    for key in ["text_version", "body", "card"] {
        assert_eq!(after["note"][key], before["note"][key]);
    }
    open(&app, &acme.li, terms, &file).await.assert_ok();
    let log: Vec<(i64, String)> = db::table("note_changes")
        .filter(col("kind").eq("file_restored"))
        .select(["author", "client"])
        .get()
        .await?;
    assert_eq!(log, vec![(acme.li_id, "web".to_owned())]);
    Ok(())
}

#[laravel::test]
async fn a_stale_tab_cannot_reverse_a_later_file_change_or_restore_in_the_trash(
    app: Application,
) -> laravel::Result<()> {
    let (acme, terms, _disk) = with_note(&app).await?;
    let file = attached(&app, &acme.marta, terms, pdf("terms.pdf")).await;
    remove(&app, &acme.marta, terms, &file).await.assert_no_content();
    restore(&app, &acme.marta, terms, &file, 0).await.assert_no_content();
    remove(&app, &acme.marta, terms, &file).await.assert_status(409);
    remove(&app, &acme.marta, terms, &format!("{file}?revision=1"))
        .await
        .assert_no_content();
    restore(&app, &acme.marta, terms, &file, 0).await.assert_status(409);
    open(&app, &acme.marta, terms, &file).await.assert_not_found();
    app.delete(format!("/notes/{terms}"))
        .with_cookies_from(&acme.marta)
        .await
        .assert_no_content();
    restore(&app, &acme.marta, terms, &file, 1).await.assert_not_found();
    assert_eq!(
        db::table("note_changes")
            .filter(col("kind").eq("file_removed"))
            .count()
            .await?,
        2
    );
    Ok(())
}
