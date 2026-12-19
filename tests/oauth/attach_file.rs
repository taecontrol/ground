use super::*;
use app::access::credentials::TransferTicket;
use app::actions::attach_file::publish;
use app::actions::attachments::Staged;
use app::models::Attachment as AttachmentModel;
use base64::{Engine, engine::general_purpose::STANDARD};
use laravel::db::{self, col};
use laravel::http::client::Attachment;
use laravel::storage;
use laravel::str::{self, Uuid};
use laravel::stream::TryStreamExt;
use std::fmt::Write as _;
use std::os::unix::fs::PermissionsExt;

const PATH: &str = "/api/attach_file";

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest {
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

async fn register_named(app: &Application, name: &str) -> String {
    let response = app
        .post("/oauth/register")
        .json(json!({
            "redirect_uris":[CALLBACK],"client_name":name,"token_endpoint_auth_method":"none"
        }))
        .await;
    response.assert_status(201);
    response.json()["client_id"].as_str().unwrap().to_owned()
}

async fn api_token(app: &Application, owner: &TestResponse, client: &str, agent: i64) -> String {
    let code = approve(app, owner, &prompt(app, owner, client, "api").await, agent).await;
    exchange(app, client, &code, "api", VERIFIER).await.json()["access_token"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn ticket_from_url(url: &str) -> TransferTicket {
    let parsed = Url::parse(url).unwrap();
    let (_, value) = parsed.query_pairs().find(|(k, _)| k == "ticket").unwrap();
    TransferTicket::open(&value).unwrap()
}

fn upload_path(url: &str) -> String {
    let parsed = Url::parse(url).unwrap();
    format!("{}?{}", parsed.path(), parsed.query().unwrap())
}

async fn stored_files() -> laravel::Result<Vec<String>> {
    storage::disk(AttachmentModel::DISK)?.files("").try_collect().await
}

#[laravel::test]
async fn inline_attach_replays_across_transports_and_validates_inputs(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(AttachmentModel::DISK)?;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let other_agent = create_agent(&app, &owner).await;
    let mcp_client = register_named(&app, "Atlas").await;
    let api_client = register_named(&app, "Cedar").await;
    let mcp = connect(&app, &owner, &mcp_client, agent).await;
    let api = api_token(&app, &owner, &api_client, agent).await;
    let other_mcp = connect(&app, &owner, &mcp_client, other_agent).await;
    let billing = space(&app, &owner, "members_only").await;
    create_note::allow(&app, &owner, &billing, agent).await;
    create_note::allow(&app, &owner, &billing, other_agent).await;
    let number = create(&app, &owner, &billing, "Terms", "Monthly.").await;
    let other = create(&app, &owner, &billing, "Other", "Annual.").await;

    let tools = call(&app, &mcp).await.json();
    let tool = tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["name"] == "attach_file")
        .unwrap();
    assert_eq!(
        tool["annotations"],
        json!({"readOnlyHint":false,"destructiveHint":false,"openWorldHint":false})
    );

    let payload = b"period,amount\nJanuary,200\nFebruary,240\n";
    let key = Uuid::new_v4();
    let args = json!({
        "number": number,
        "name": "Renewals.csv",
        "content": STANDARD.encode(payload),
        "retry_key": key,
    });
    let (mcp_reply, http_reply) = tokio::join!(
        invoke(&app, &mcp, "attach_file", args.clone()),
        app.post(PATH).token(&api).json(args.clone()),
    );
    http_reply.assert_ok();
    assert_eq!(mcp_reply, http_reply.json());
    assert!(mcp_reply["error"].is_null());
    assert!(mcp_reply["upload_url"].is_null());
    assert_eq!(mcp_reply["spaces"], json!([{"id":billing}]));
    let file_id = mcp_reply["file"]["id"].as_str().unwrap().to_owned();
    disk.assert_contents(&file_id, payload).await;
    assert_eq!(stored_files().await?.len(), 1);

    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    assert_eq!(read["note"]["text_version"], 1);
    assert_eq!(read["note"]["card_version"], 0);
    assert_eq!(read["note"]["files"].as_array().unwrap().len(), 1);
    assert_eq!(read["note"]["files"][0]["id"], file_id);
    assert_eq!(read["note"]["files"][0]["name"], "Renewals.csv");
    assert_eq!(read["note"]["files"][0]["by"]["name"], "Faro");
    let chosen_client = read["note"]["files"][0]["by"]["client"].as_str().unwrap().to_owned();
    assert!(["Atlas", "Cedar"].contains(&chosen_client.as_str()));
    assert_eq!(read["note"]["files"][0]["opens"], false);
    let expected_cred: i64 = db::table("credentials")
        .filter(col("agent_id").eq(agent) & col("name").eq(chosen_client.as_str()))
        .value("id")
        .await?
        .unwrap();
    app.assert_database_has(
        "attachments",
        json!({"id":file_id,"added_by":agent,"added_client":chosen_client,"added_credential":expected_cred}),
    )
    .await;
    app.assert_database_has(
        "receipts",
        json!({"attachment_id":file_id,"text_version":1,"seen_text":1,"wrote":true}),
    )
    .await;

    let other_agent_reply = invoke(&app, &other_mcp, "attach_file", args.clone()).await;
    assert!(other_agent_reply["error"].is_null());
    assert_ne!(other_agent_reply["file"]["id"], file_id);

    let changes = invoke(&app, &mcp, "list_changes", json!({"since":"2020-01-01T00:00:00Z"})).await;
    let added: Vec<_> = changes["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["number"] == number && c["kind"] == "file_added" && c["file"] == file_id)
        .collect();
    assert_eq!(added.len(), 1);
    assert_eq!(added[0]["by"]["name"], "Faro");
    assert_eq!(added[0]["by"]["client"], chosen_client);

    let download = app
        .get(format!("/notes/{number}/attachments/{file_id}"))
        .with_cookies_from(&owner)
        .await;
    download.assert_ok();
    assert_eq!(download.bytes().as_ref(), payload);

    for conflict in [
        json!({"number":number,"name":"Other.csv","content":STANDARD.encode(payload),"retry_key":key}),
        json!({"number":number,"name":"Renewals.csv","content":STANDARD.encode(b"changed"),"retry_key":key}),
        json!({"number":other,"name":"Renewals.csv","content":STANDARD.encode(payload),"retry_key":key}),
    ] {
        let http = app.post(PATH).token(&api).json(conflict.clone()).await;
        http.assert_status(409);
        assert_eq!(
            http.json()["error"],
            json!({"code":"retry_key_conflict","field":"retry_key","retryable":false})
        );
        assert_eq!(invoke(&app, &mcp, "attach_file", conflict).await, http.json());
    }

    let oversized = STANDARD.encode(vec![b'x'; 256 * 1024 + 1]);
    for (bad, field) in [
        (json!({"name":"a.txt","content":""}), "number"),
        (json!({"number":0,"name":"a.txt","content":""}), "number"),
        (json!({"number":number,"name":"","content":""}), "name"),
        (json!({"number":number,"name":"   ","content":""}), "name"),
        (json!({"number":number,"name":"x".repeat(256),"content":""}), "name"),
        (
            json!({"number":number,"name":"a.txt","content":"","retry_key":"bad"}),
            "retry_key",
        ),
        (
            json!({"number":number,"name":"Renewals.csv","content":"*","retry_key":key}),
            "content",
        ),
        (
            json!({"number":number,"name":"Renewals.csv","content":oversized,"retry_key":key}),
            "content",
        ),
        (json!({"number":number,"name":"a.txt","sha256":"abc"}), "sha256"),
        (
            json!({"number":number,"name":"a.txt","sha256":"g".repeat(64)}),
            "sha256",
        ),
        (json!({"number":number,"name":"a.txt"}), "arguments"),
        (
            json!({"number":number,"name":"a.txt","content":"","sha256":sha256_hex(b"")}),
            "content",
        ),
        (
            json!({"number":number,"name":"a.txt","content":"","extra":true}),
            "extra",
        ),
    ] {
        let http = app.post(PATH).token(&api).json(bad.clone()).await;
        http.assert_unprocessable();
        assert_eq!(
            http.json()["error"],
            json!({"code":"invalid_arguments","field":field,"retryable":false})
        );
        assert_eq!(invoke(&app, &mcp, "attach_file", bad).await, http.json());
    }

    let pdf = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n";
    let pdf_key = Uuid::new_v4();
    let pdf_reply = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"../invoice\u{202E}fdp.exe","content":STANDARD.encode(pdf),"retry_key":pdf_key}),
    )
    .await;
    assert!(pdf_reply["error"].is_null());
    let pdf_id = pdf_reply["file"]["id"].as_str().unwrap().to_owned();
    let sanitized_conflict = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"invoicefdp.exe","content":STANDARD.encode(pdf),"retry_key":pdf_key}),
    )
    .await;
    assert_eq!(sanitized_conflict["error"]["code"], "retry_key_conflict");
    let script_reply = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"spoof.pdf","content":STANDARD.encode(b"<script>alert(1)</script>")}),
    )
    .await;
    assert!(script_reply["error"].is_null());
    let script_id = script_reply["file"]["id"].as_str().unwrap().to_owned();

    let empty_first = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"empty.txt","content":""}),
    )
    .await;
    let empty_second = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"empty.txt","content":""}),
    )
    .await;
    assert_ne!(empty_first["file"]["id"], empty_second["file"]["id"]);

    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let files = read["note"]["files"].as_array().unwrap();
    let pdf_meta = files.iter().find(|f| f["id"] == pdf_id).unwrap();
    assert_eq!(pdf_meta["name"], "invoicefdp.exe");
    assert_eq!(pdf_meta["opens"], true);
    assert_eq!(pdf_meta["picture"], false);
    let script_meta = files.iter().find(|f| f["id"] == script_id).unwrap();
    assert_eq!(script_meta["opens"], false);
    Ok(())
}

#[laravel::test]
async fn upload_url_streams_large_and_unicode_files_verifies_digest_and_replays(
    app: Application,
) -> laravel::Result<()> {
    let disk = storage::fake(AttachmentModel::DISK)?;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let api = api_token(&app, &owner, &client, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    create_note::allow(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing, "Invoices", "Yearly.").await;
    let other = create(&app, &owner, &billing, "Archive", "Old.").await;

    let big = vec![b'A'; 25 * 1024 * 1024];
    let params = json!({
        "number": number,
        "name": "Invoices.txt",
        "sha256": sha256_hex(&big).to_uppercase(),
        "retry_key": Uuid::new_v4(),
    });
    let issued = invoke(&app, &mcp, "attach_file", params.clone()).await;
    assert!(issued["error"].is_null());
    assert!(issued["file"].is_null());
    let url = issued["upload_url"].as_str().unwrap();
    assert!(url.starts_with(&resource("uploads?ticket=")));
    let path = upload_path(url);

    let wrong = app
        .put(&path)
        .header("accept", "application/json")
        .attach(
            "file",
            Attachment::from_data(b"wrong bytes".to_vec(), "untrusted.jpg").mime("image/jpeg"),
        )
        .await;
    wrong.assert_unprocessable();
    assert_eq!(
        wrong.json()["error"],
        json!({"code":"invalid_arguments","field":"file","retryable":false})
    );
    assert_eq!(stored_files().await?.len(), 0);

    let missing_field = app
        .put(&path)
        .header("accept", "application/json")
        .json(json!({"file":"not-multipart"}))
        .await;
    missing_field.assert_unprocessable();
    assert_eq!(missing_field.json()["error"]["code"], "invalid_arguments");
    assert_eq!(missing_field.json()["error"]["field"], "file");

    let over_file = app
        .put(&path)
        .header("accept", "application/json")
        .attach("file", Attachment::fake("big.bin", 25 * 1024 + 1))
        .await;
    over_file.assert_unprocessable();
    assert_eq!(over_file.json()["error"]["code"], "invalid_arguments");

    app.put(&path)
        .header("accept", "application/json")
        .attach("file", Attachment::fake("huge.bin", 27 * 1024))
        .await
        .assert_status(413);
    assert_eq!(stored_files().await?.len(), 0);

    let (first, second) = tokio::join!(
        app.put(&path).header("accept", "application/json").attach(
            "file",
            Attachment::from_data(big.clone(), "untrusted.jpg").mime("image/jpeg"),
        ),
        app.put(&path).header("accept", "application/json").attach(
            "file",
            Attachment::from_data(big.clone(), "untrusted.jpg").mime("image/jpeg"),
        ),
    );
    first.assert_ok();
    second.assert_ok();
    assert_eq!(first.json(), second.json());
    assert!(first.header("cache-control").unwrap().contains("no-store"));
    first.assert_header("referrer-policy", "no-referrer");
    let saved = first.json();
    let file_id = saved["file"]["id"].as_str().unwrap().to_owned();
    disk.assert_exists(&file_id).await;
    assert_eq!(stored_files().await?.len(), 1);

    let replay_http = app.post(PATH).token(&api).json(params.clone()).await;
    replay_http.assert_ok();
    assert_eq!(replay_http.json(), saved);

    let replay_upload = app
        .put(&path)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(big.clone(), "again.bin"))
        .await;
    replay_upload.assert_ok();
    assert_eq!(replay_upload.json(), saved);
    assert_eq!(stored_files().await?.len(), 1);

    let replay_wrong = app
        .put(&path)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(b"not matching".to_vec(), "again.bin"))
        .await;
    replay_wrong.assert_unprocessable();
    assert_eq!(replay_wrong.json()["error"]["code"], "invalid_arguments");
    assert_eq!(replay_wrong.json(), wrong.json());
    let replay_missing = app.put(&path).json(json!({})).await;
    replay_missing.assert_unprocessable();
    assert_eq!(replay_missing.json(), missing_field.json());
    let replay_oversized = app
        .put(&path)
        .attach("file", Attachment::fake("big.bin", 25 * 1024 + 1))
        .await;
    replay_oversized.assert_unprocessable();
    assert_eq!(replay_oversized.json(), over_file.json());

    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    assert_eq!(read["note"]["files"].as_array().unwrap().len(), 1);
    let meta = &read["note"]["files"][0];
    assert_eq!(meta["id"], file_id);
    assert_eq!(meta["name"], "Invoices.txt");
    assert_eq!(meta["size"], big.len() as i64);
    assert_eq!(meta["by"]["client"], "Atlas");
    assert_eq!(meta["opens"], false);

    let unicode_name = "📄".repeat(255);
    let unicode_bytes = b"unicode file content";
    let unicode_issue = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":unicode_name,"sha256":sha256_hex(unicode_bytes)}),
    )
    .await;
    let unicode_path = upload_path(unicode_issue["upload_url"].as_str().unwrap());
    let unicode_saved = app
        .put(&unicode_path)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(unicode_bytes.to_vec(), "ignored.txt"))
        .await;
    unicode_saved.assert_ok();
    let unicode_replay = app
        .put(&unicode_path)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(unicode_bytes.to_vec(), "ignored.txt"))
        .await;
    unicode_replay.assert_ok();
    assert_eq!(unicode_replay.json(), unicode_saved.json());
    let unicode_id = unicode_saved.json()["file"]["id"].as_str().unwrap().to_owned();
    let read = invoke(&app, &mcp, "read_note", json!({"number":number})).await;
    let unicode_meta = read["note"]["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["id"] == unicode_id)
        .unwrap();
    assert_eq!(unicode_meta["name"], unicode_name);

    let escaped_name = "\"\\".repeat(127) + "\"";
    let escaped_issue = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":escaped_name,"sha256":sha256_hex(unicode_bytes)}),
    )
    .await;
    app.put(upload_path(escaped_issue["upload_url"].as_str().unwrap()))
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(unicode_bytes.to_vec(), "ignored.txt"))
        .await
        .assert_ok();

    let shared_key = Uuid::new_v4();
    let race_bytes = b"shared key across notes";
    let ticket_a = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"a.txt","sha256":sha256_hex(race_bytes),"retry_key":shared_key}),
    )
    .await;
    let ticket_b = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":other,"name":"b.txt","sha256":sha256_hex(race_bytes),"retry_key":shared_key}),
    )
    .await;
    let up_a = app
        .put(upload_path(ticket_a["upload_url"].as_str().unwrap()))
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(race_bytes.to_vec(), "a.txt"))
        .await;
    up_a.assert_ok();
    let up_b = app
        .put(upload_path(ticket_b["upload_url"].as_str().unwrap()))
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(race_bytes.to_vec(), "b.txt"))
        .await;
    up_b.assert_status(409);
    assert_eq!(
        up_b.json()["error"],
        json!({"code":"retry_key_conflict","field":"retry_key","retryable":false})
    );
    assert_eq!(
        invoke(&app, &mcp, "read_note", json!({"number":other})).await["note"]["files"]
            .as_array()
            .unwrap()
            .len(),
        0
    );
    assert_eq!(stored_files().await?.len(), 4);
    Ok(())
}

#[laravel::test]
async fn upload_endpoint_enforces_origin_purpose_expiry_and_live_credentials_before_body(
    app: Application,
) -> laravel::Result<()> {
    let _disk = storage::fake(AttachmentModel::DISK)?;
    let admin = support::sign_in(&app, &support::community().await?).await;
    let person = support::person("Ari", "ari@acme.example", false).await?;
    let owner = support::sign_in(&app, &person).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    let secret = space(&app, &admin, "members_only").await;
    create_note::allow(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing, "Terms", "Monthly.").await;
    let hidden_note = create(&app, &admin, &secret, "Secret", "Hidden.").await;

    let missing = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":99999,"name":"a.txt","content":""}),
    )
    .await;
    assert_eq!(missing["error"]["code"], "not_found");
    assert_eq!(missing["spaces"], json!([]));
    assert_eq!(
        invoke(
            &app,
            &mcp,
            "attach_file",
            json!({"number":hidden_note,"name":"a.txt","content":""}),
        )
        .await,
        missing
    );

    let payload = b"hello world";
    let issued = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"hello.txt","sha256":sha256_hex(payload)}),
    )
    .await;
    let upload_url = upload_path(issued["upload_url"].as_str().unwrap());

    app.put(&upload_url)
        .header("origin", "https://evil.example")
        .attach("file", Attachment::from_data(payload.to_vec(), "hello.txt"))
        .await
        .assert_forbidden();

    app.get(upload_url.replace("/uploads?", "/downloads?"))
        .await
        .assert_not_found();

    let big_id = app
        .post(format!("/notes/{number}/attachments"))
        .with_cookies_from(&owner)
        .header("accept", "application/json")
        .attach("file", Attachment::from_data(vec![0xfe; 256 * 1024 + 1], "big.bin"))
        .await
        .json()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let download_url =
        invoke(&app, &mcp, "read_note", json!({"number":number,"file":big_id})).await["file"]["download"]
            .as_str()
            .unwrap()
            .to_owned();
    let download_as_upload = upload_path(&download_url).replace("/downloads?", "/uploads?");

    let expected_expired = app.put("/uploads").await;
    expected_expired.assert_status(410);
    assert_eq!(
        expected_expired.json()["error"],
        json!({"code":"upload_expired","field":"ticket","retryable":true})
    );
    assert_eq!(expected_expired.json()["spaces"], json!([]));
    assert!(expected_expired.header("cache-control").unwrap().contains("no-store"));
    expected_expired.assert_header("referrer-policy", "no-referrer");

    for bad_path in [
        "/uploads?ticket=tampered".to_owned(),
        format!("{upload_url}x"),
        format!("{upload_url}&ticket=extra"),
        download_as_upload,
    ] {
        let reply = app
            .put(&bad_path)
            .header("content-type", "multipart/form-data; boundary=broken")
            .body("--broken\r\nnot-closed")
            .await;
        reply.assert_status(410);
        assert_eq!(reply.json(), expected_expired.json());
    }

    for kind in ["pause", "block"] {
        let actor = if kind == "pause" { &owner } else { &admin };
        app.put(format!("/agents/{agent}/{kind}"))
            .with_cookies_from(actor)
            .await
            .assert_no_content();
        let suspended = app
            .put(&upload_url)
            .attach("file", Attachment::from_data(payload.to_vec(), "hello.txt"))
            .await;
        suspended.assert_status(410);
        assert_eq!(suspended.json(), expected_expired.json());
        app.delete(format!("/agents/{agent}/{kind}"))
            .with_cookies_from(actor)
            .await
            .assert_no_content();
    }

    app.travel(15.minutes());
    let expired_reply = app
        .put(&upload_url)
        .attach("file", Attachment::from_data(payload.to_vec(), "hello.txt"))
        .await;
    expired_reply.assert_status(410);
    assert_eq!(expired_reply.json(), expected_expired.json());

    let fresh = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":number,"name":"hello.txt","sha256":sha256_hex(payload)}),
    )
    .await;
    let fresh_url = upload_path(fresh["upload_url"].as_str().unwrap());
    let second_mcp = connect(&app, &owner, &client, agent).await;
    let second_fresh = invoke(
        &app,
        &second_mcp,
        "attach_file",
        json!({"number":number,"name":"hello2.txt","sha256":sha256_hex(payload)}),
    )
    .await;
    let second_url = upload_path(second_fresh["upload_url"].as_str().unwrap());

    let cred_id: i64 = db::table("credentials")
        .filter(col("agent_id").eq(agent))
        .order_by(col("id").asc())
        .value("id")
        .await?
        .unwrap();
    app.delete(format!("/credentials/{cred_id}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let revoked = app
        .put(&fresh_url)
        .attach("file", Attachment::from_data(payload.to_vec(), "hello.txt"))
        .await;
    revoked.assert_status(410);
    assert_eq!(revoked.json(), expected_expired.json());

    app.delete(format!("/people/{}", person.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();
    let owner_gone = app
        .put(&second_url)
        .attach("file", Attachment::from_data(payload.to_vec(), "hello2.txt"))
        .await;
    owner_gone.assert_status(410);
    assert_eq!(owner_gone.json(), expected_expired.json());

    let expiring_agent = create_agent(&app, &admin).await;
    let expiring_space = space(&app, &admin, "members_only").await;
    create_note::allow(&app, &admin, &expiring_space, expiring_agent).await;
    let expiring_note = create(&app, &admin, &expiring_space, "Expiry", "Clamped.").await;
    let expiring_mcp = connect(&app, &admin, &client, expiring_agent).await;
    app.travel((90 * 24 * 60 - 5).minutes());
    let clamped = invoke(
        &app,
        &expiring_mcp,
        "attach_file",
        json!({"number":expiring_note,"name":"late.txt","sha256":sha256_hex(payload)}),
    )
    .await;
    let clamped_url = upload_path(clamped["upload_url"].as_str().unwrap());
    app.travel(5.minutes());
    let clamped_expired = app
        .put(&clamped_url)
        .attach("file", Attachment::from_data(payload.to_vec(), "late.txt"))
        .await;
    clamped_expired.assert_status(410);
    assert_eq!(clamped_expired.json(), expected_expired.json());

    assert_eq!(db::table("attachments").count().await?, 1);
    Ok(())
}

#[laravel::test]
async fn permissions_removal_trash_purge_and_storage_failure_preserve_invariants(
    app: Application,
) -> laravel::Result<()> {
    let disk = storage::fake(AttachmentModel::DISK)?;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let api = api_token(&app, &owner, &client, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    create_note::allow(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing, "Terms", "Monthly.").await;
    let other = create(&app, &owner, &billing, "Next", "Quarterly.").await;

    let payload = b"csv,data\n1,2\n";
    let key = Uuid::new_v4();
    let inline_args = json!({
        "number": number,
        "name": "summary.csv",
        "content": STANDARD.encode(payload),
        "retry_key": key,
    });
    let first = invoke(&app, &mcp, "attach_file", inline_args.clone()).await;
    let file_id = first["file"]["id"].as_str().unwrap().to_owned();

    let pending_args = json!({
        "number": number,
        "name": "pending.csv",
        "sha256": sha256_hex(payload),
        "retry_key": Uuid::new_v4(),
    });
    let pending_url = upload_path(
        app.post(PATH).token(&api).json(pending_args.clone()).await.json()["upload_url"]
            .as_str()
            .unwrap(),
    );

    grant(&app, &owner, &billing, agent).await;
    let read_only_upload = app
        .put(&pending_url)
        .attach("file", Attachment::from_data(payload.to_vec(), "pending.csv"))
        .await;
    read_only_upload.assert_forbidden();
    assert_eq!(read_only_upload.json()["error"]["code"], "read_only");
    assert_eq!(read_only_upload.json()["spaces"], json!([{"id":billing}]));

    let read_only_fresh = app
        .post(PATH)
        .token(&api)
        .json(json!({"number":number,"name":"new.csv","content":STANDARD.encode(payload),"retry_key":Uuid::new_v4()}))
        .await;
    read_only_fresh.assert_forbidden();
    assert_eq!(read_only_fresh.json()["error"]["code"], "read_only");

    assert_eq!(invoke(&app, &mcp, "attach_file", inline_args.clone()).await, first);
    assert_eq!(stored_files().await?.len(), 1);

    create_note::allow(&app, &owner, &billing, agent).await;
    app.delete(format!("/notes/{number}/attachments/{file_id}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let after_remove = app.post(PATH).token(&api).json(inline_args.clone()).await;
    after_remove.assert_ok();
    assert_eq!(after_remove.json(), first);
    assert_eq!(
        invoke(&app, &mcp, "read_note", json!({"number":number})).await["note"]["files"]
            .as_array()
            .unwrap()
            .len(),
        0
    );

    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let trashed_replay = app.post(PATH).token(&api).json(inline_args.clone()).await;
    trashed_replay.assert_not_found();
    assert_eq!(trashed_replay.json()["error"]["code"], "not_found");
    let trashed_upload = app
        .put(&pending_url)
        .attach("file", Attachment::from_data(payload.to_vec(), "pending.csv"))
        .await;
    trashed_upload.assert_not_found();
    assert_eq!(trashed_upload.json()["error"]["code"], "not_found");

    app.put(format!("/spaces/{billing}/trash/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    assert_eq!(invoke(&app, &mcp, "attach_file", inline_args.clone()).await, first);

    app.delete(format!("/notes/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(format!("/spaces/{billing}/trash/{number}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let purged_replay = app.post(PATH).token(&api).json(inline_args.clone()).await;
    purged_replay.assert_not_found();
    assert_eq!(purged_replay.json()["error"]["code"], "not_found");

    let reuse_purged = app
        .post(PATH)
        .token(&api)
        .json(json!({"number":other,"name":"summary.csv","content":STANDARD.encode(payload),"retry_key":key}))
        .await;
    reuse_purged.assert_status(409);
    assert_eq!(reuse_purged.json()["error"]["code"], "retry_key_conflict");
    assert_eq!(
        invoke(&app, &mcp, "read_note", json!({"number":other})).await["note"]["files"]
            .as_array()
            .unwrap()
            .len(),
        0
    );

    let root = disk.path("")?.unwrap();
    let mut permissions = std::fs::metadata(&root)?.permissions();
    permissions.set_mode(0o500);
    std::fs::set_permissions(&root, permissions)?;

    let before_attachments = db::table("attachments").count().await?;
    let before_receipts = db::table("receipts").count().await?;
    let before_changes = db::table("note_changes").count().await?;
    let fail_inline = app
        .post(PATH)
        .token(&api)
        .json(json!({"number":other,"name":"fail.txt","content":STANDARD.encode(b"data"),"retry_key":Uuid::new_v4()}))
        .await;
    fail_inline.assert_status(500);

    let fail_ticket = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":other,"name":"fail2.txt","sha256":sha256_hex(b"data"),"retry_key":Uuid::new_v4()}),
    )
    .await;
    let fail_upload = app
        .put(upload_path(fail_ticket["upload_url"].as_str().unwrap()))
        .attach("file", Attachment::from_data(b"data".to_vec(), "fail2.txt"))
        .await;
    fail_upload.assert_status(500);

    let mut restore = std::fs::metadata(&root)?.permissions();
    restore.set_mode(0o700);
    std::fs::set_permissions(&root, restore)?;

    assert_eq!(db::table("attachments").count().await?, before_attachments);
    assert_eq!(db::table("receipts").count().await?, before_receipts);
    assert_eq!(db::table("note_changes").count().await?, before_changes);

    let archive = space(&app, &owner, "members_only").await;
    create_note::allow(&app, &owner, &archive, agent).await;
    let archived_note = create(&app, &owner, &archive, "Archive", "To purge.").await;
    let archive_key = Uuid::new_v4();
    let archived = invoke(
        &app,
        &mcp,
        "attach_file",
        json!({"number":archived_note,"name":"keep.txt","content":STANDARD.encode(payload),"retry_key":archive_key}),
    )
    .await;
    assert!(archived["file"]["id"].is_string());
    app.delete(format!("/spaces/{archive}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    app.delete(format!("/spaces/deleted/{archive}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let reuse_space_purged = app
        .post(PATH)
        .token(&api)
        .json(json!({"number":other,"name":"keep.txt","content":STANDARD.encode(payload),"retry_key":archive_key}))
        .await;
    reuse_space_purged.assert_status(409);
    assert_eq!(reuse_space_purged.json()["error"]["code"], "retry_key_conflict");
    let null_receipts = db::table("receipts")
        .filter(col("note_id").is_null() & col("attachment_id").is_null())
        .count()
        .await?;
    assert!(null_receipts >= 2);
    Ok(())
}

#[laravel::test]
async fn phase_two_publish_rechecks_access_expiry_and_cleans_up_staged_bytes(app: Application) -> laravel::Result<()> {
    let disk = storage::fake(AttachmentModel::DISK)?;
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let mcp = connect(&app, &owner, &client, agent).await;
    let billing = space(&app, &owner, "members_only").await;
    let space_id: Uuid = billing.parse().unwrap();
    create_note::allow(&app, &owner, &billing, agent).await;
    let number = create(&app, &owner, &billing, "PhaseTwo", "Body.").await;
    let other = create(&app, &owner, &billing, "Other", "Body.").await;

    let payload = b"staged content";
    let issue = async |note_num: i64, name: &str, key: Uuid| {
        let reply = invoke(
            &app,
            &mcp,
            "attach_file",
            json!({"number":note_num,"name":name,"sha256":sha256_hex(payload),"retry_key":key}),
        )
        .await;
        ticket_from_url(reply["upload_url"].as_str().unwrap())
    };
    let stage = async |name: &str| -> laravel::Result<Staged> {
        let id = str::uuid7();
        storage::disk(AttachmentModel::DISK)?
            .put(&AttachmentModel::path(id), payload.to_vec())
            .await?;
        Ok(Staged {
            id,
            name: name.to_owned(),
            size: payload.len() as u64,
            content_type: None,
        })
    };

    let raw_disk = storage::disk(AttachmentModel::DISK)?;

    let t_read_only = issue(number, "ro.txt", Uuid::new_v4()).await;
    let s_read_only = stage("ro.txt").await?;
    grant(&app, &owner, &billing, agent).await;
    let res = publish(&t_read_only, space_id, s_read_only.clone(), &raw_disk).await?;
    assert_eq!(res["error"]["code"], "read_only");
    disk.assert_missing(&s_read_only.id.to_string()).await;

    create_note::allow(&app, &owner, &billing, agent).await;
    let t_revoked_grant = issue(number, "nogrant.txt", Uuid::new_v4()).await;
    let s_revoked_grant = stage("nogrant.txt").await?;
    app.delete(format!("/spaces/{billing}/agents/{agent}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let res = publish(&t_revoked_grant, space_id, s_revoked_grant.clone(), &raw_disk).await?;
    assert_eq!(res["error"]["code"], "not_found");
    disk.assert_missing(&s_revoked_grant.id.to_string()).await;

    create_note::allow(&app, &owner, &billing, agent).await;
    let winner_key = Uuid::new_v4();
    let t_winner = issue(number, "race.txt", winner_key).await;
    let t_cross = issue(other, "race.txt", winner_key).await;
    let s_winner = stage("race.txt").await?;
    let s_loser = stage("race.txt").await?;
    let s_cross = stage("race.txt").await?;
    let won = publish(&t_winner, space_id, s_winner.clone(), &raw_disk).await?;
    assert_eq!(won["file"]["id"], s_winner.id.to_string());
    disk.assert_exists(&s_winner.id.to_string()).await;

    let replayed = publish(&t_winner, space_id, s_loser.clone(), &raw_disk).await?;
    assert_eq!(replayed, won);
    disk.assert_missing(&s_loser.id.to_string()).await;

    let conflicted = publish(&t_cross, space_id, s_cross.clone(), &raw_disk).await?;
    assert_eq!(conflicted["error"]["code"], "retry_key_conflict");
    disk.assert_missing(&s_cross.id.to_string()).await;

    let t_trashed = issue(other, "trash.txt", Uuid::new_v4()).await;
    let s_trashed = stage("trash.txt").await?;
    app.delete(format!("/notes/{other}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let res = publish(&t_trashed, space_id, s_trashed.clone(), &raw_disk).await?;
    assert_eq!(res["error"]["code"], "not_found");
    disk.assert_missing(&s_trashed.id.to_string()).await;

    let t_paused = issue(number, "paused.txt", Uuid::new_v4()).await;
    let s_paused = stage("paused.txt").await?;
    app.put(format!("/agents/{agent}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let res = publish(&t_paused, space_id, s_paused.clone(), &raw_disk).await?;
    assert_eq!(res["error"]["code"], "upload_expired");
    disk.assert_missing(&s_paused.id.to_string()).await;
    app.delete(format!("/agents/{agent}/pause"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();

    let t_expired = issue(number, "exp.txt", Uuid::new_v4()).await;
    let s_expired = stage("exp.txt").await?;
    app.travel(15.minutes());
    let res = publish(&t_expired, space_id, s_expired.clone(), &raw_disk).await?;
    assert_eq!(res["error"]["code"], "upload_expired");
    disk.assert_missing(&s_expired.id.to_string()).await;

    let t_cred = issue(number, "cred.txt", Uuid::new_v4()).await;
    let s_cred = stage("cred.txt").await?;
    let cred_id: i64 = db::table("credentials")
        .filter(col("agent_id").eq(agent))
        .value("id")
        .await?
        .unwrap();
    app.delete(format!("/credentials/{cred_id}"))
        .with_cookies_from(&owner)
        .await
        .assert_no_content();
    let res = publish(&t_cred, space_id, s_cred.clone(), &raw_disk).await?;
    assert_eq!(res["error"]["code"], "upload_expired");
    disk.assert_missing(&s_cred.id.to_string()).await;

    assert_eq!(stored_files().await?.len(), 1);
    assert_eq!(db::table("attachments").count().await?, 1);
    Ok(())
}
