mod support;
#[path = "oauth/webhooks.rs"]
mod webhooks;

use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::Value;
use sha2::{Digest, Sha256};
use webauthn_rs::prelude::Url;

const CALLBACK: &str = "http://127.0.0.1:4010/callback";
const VERIFIER: &str = "test-verifier-for-ground-which-has-at-least-forty-three-characters";

async fn register(app: &Application) -> String {
    let response = app
        .post("/oauth/register")
        .json(json!({
            "redirect_uris":[CALLBACK],"client_name":"Atlas","token_endpoint_auth_method":"none"
        }))
        .await;
    response.assert_status(201);
    response.json()["client_id"].as_str().unwrap().to_owned()
}

fn resource(path: &str) -> String {
    format!("{}/{}", laravel::config().app.url.trim_end_matches('/'), path)
}

fn authorize(client: &str, destination: &str) -> String {
    let mut url = Url::parse(&resource("oauth/authorize")).unwrap();
    url.query_pairs_mut().extend_pairs([
        ("response_type", "code"),
        ("client_id", client),
        ("redirect_uri", CALLBACK),
        ("code_challenge_method", "S256"),
        ("code_challenge", &support::base64_url(&Sha256::digest(VERIFIER))),
        ("resource", &resource(destination)),
        ("state", "a/b + c"),
    ]);
    format!("/oauth/authorize?{}", url.query().unwrap())
}

async fn prompt(app: &Application, owner: &TestResponse, client: &str, destination: &str) -> String {
    let page = app.get(authorize(client, destination)).with_cookies_from(owner).await;
    page.assert_ok();
    let view = page.assert_inertia();
    view.component("Consent");
    view.prop("ticket").unwrap().as_str().unwrap().to_owned()
}

async fn approve(app: &Application, owner: &TestResponse, ticket: &str, agent: i64) -> String {
    let reply = app
        .post("/oauth/authorize")
        .with_cookies_from(owner)
        .json(json!({"ticket":ticket,"decision":"approve","agent":agent,"expiry":"90"}))
        .await;
    reply.assert_ok();
    let url = Url::parse(reply.json()["redirect"].as_str().unwrap()).unwrap();
    assert!(url.as_str().starts_with(CALLBACK));
    let params = url.query_pairs().collect::<std::collections::HashMap<_, _>>();
    assert_eq!(params["state"], "a/b + c");
    params["code"].to_string()
}

fn token_form(client: &str, code: &str, destination: &str, verifier: &str) -> Value {
    json!({
        "grant_type": "authorization_code",
        "client_id": client,
        "redirect_uri": CALLBACK,
        "code": code,
        "code_verifier": verifier,
        "resource": resource(destination)
    })
}

async fn exchange(app: &Application, client: &str, code: &str, destination: &str, verifier: &str) -> TestResponse {
    app.post("/oauth/token")
        .form(token_form(client, code, destination, verifier))
        .await
}

async fn call(app: &Application, token: &str) -> TestResponse {
    app.post("/mcp")
        .token(token)
        .json(json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}))
        .await
}

#[laravel::test]
async fn discovery_and_registration_do_not_grant_access(app: Application) -> laravel::Result<()> {
    support::community().await?;
    let challenge = app.post("/mcp").json(json!({})).await;
    challenge.assert_status(401);
    assert!(
        challenge
            .header("www-authenticate")
            .unwrap()
            .contains("/.well-known/oauth-protected-resource/mcp")
    );
    let metadata = app.get("/.well-known/oauth-authorization-server").await;
    metadata.assert_ok();
    assert_eq!(metadata.json()["code_challenge_methods_supported"], json!(["S256"]));
    app.post("/oauth/register")
        .json(json!({
            "redirect_uris": [CALLBACK],
            "token_endpoint_auth_method": "private_key_jwt",
            "token_endpoint_auth_methods_supported": ["none", "private_key_jwt"]
        }))
        .await
        .assert_status(400);
    let client = register(&app).await;
    call(&app, &client).await.assert_status(401);
    app.get(authorize(&client, "mcp")).await.assert_redirect();
    Ok(())
}

#[laravel::test]
async fn only_the_owner_can_connect_and_each_destination_has_its_own_credential(
    app: Application,
) -> laravel::Result<()> {
    let admin = support::sign_in(&app, &support::community().await?).await;
    let owner = support::sign_in(&app, &support::person("Ari", "ari@acme.example", false).await?).await;
    let agent = app
        .post("/agents")
        .with_cookies_from(&owner)
        .json(json!({"name":"Faro"}))
        .await
        .json()["id"]
        .as_i64()
        .unwrap();
    let client = register(&app).await;
    let ticket = prompt(&app, &owner, &client, "mcp").await;
    app.post("/oauth/authorize")
        .with_cookies_from(&admin)
        .json(json!({"ticket":ticket,"decision":"approve","agent":agent,"expiry":"90"}))
        .await
        .assert_not_found();
    let code = approve(&app, &owner, &ticket, agent).await;
    exchange(&app, &client, &code, "api", VERIFIER).await.assert_status(400);
    exchange(&app, &client, &code, "mcp", "wrong").await.assert_status(400);
    let issued = exchange(&app, &client, &code, "mcp", VERIFIER).await;
    issued.assert_ok();
    let mcp = issued.json()["access_token"].as_str().unwrap().to_owned();
    call(&app, &mcp).await.assert_ok();
    app.get("/api").token(&mcp).await.assert_status(401);
    let ticket = prompt(&app, &owner, &client, "api").await;
    let code = approve(&app, &owner, &ticket, agent).await;
    let api = exchange(&app, &client, &code, "api", VERIFIER).await.json()["access_token"]
        .as_str()
        .unwrap()
        .to_owned();
    app.get("/api").token(&api).await.assert_ok();
    call(&app, &api).await.assert_status(401);
    exchange(&app, &client, &code, "api", VERIFIER).await.assert_status(400);
    app.get("/api").token(&api).await.assert_status(401);
    call(&app, &mcp).await.assert_ok();
    app.assert_database_count("agent_grants", 0).await;
    Ok(())
}

async fn create_agent(app: &Application, owner: &TestResponse) -> i64 {
    app.post("/agents")
        .with_cookies_from(owner)
        .json(json!({"name":"Faro"}))
        .await
        .json()["id"]
        .as_i64()
        .unwrap()
}

async fn connect(app: &Application, owner: &TestResponse, client: &str, agent: i64) -> String {
    let ticket = prompt(app, owner, client, "mcp").await;
    let code = approve(app, owner, &ticket, agent).await;
    let token = exchange(app, client, &code, "mcp", VERIFIER).await;
    token.assert_ok();
    assert!(token.json().get("refresh_token").is_none());
    token.json()["access_token"].as_str().unwrap().to_owned()
}

#[laravel::test]
async fn public_exchange_rejects_client_authentication_without_consuming_the_code(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let ticket = prompt(&app, &owner, &client, "mcp").await;
    let code = approve(&app, &owner, &ticket, agent).await;
    let grant = token_form(&client, &code, "mcp", VERIFIER);
    for field in ["client_assertion", "client_assertion_type", "client_secret"] {
        let mut form = grant.clone();
        form[field] = json!("unsupported");
        let rejected = app.post("/oauth/token").form(form).await;
        rejected.assert_status(400);
        assert_eq!(rejected.json()["error"], "invalid_client");
    }
    for (scheme, challenge) in [
        ("Basic", r#"Basic realm="Ground""#),
        ("Bearer", "Bearer"),
        ("Negotiate", "Negotiate"),
    ] {
        let rejected = app
            .post("/oauth/token")
            .header("authorization", format!("{scheme} YTpi"))
            .form(&grant)
            .await;
        rejected.assert_status(401);
        assert_eq!(rejected.json()["error"], "invalid_client");
        assert_eq!(rejected.header("www-authenticate"), Some(challenge));
    }
    app.post("/oauth/token").form(grant).await.assert_ok();
    Ok(())
}

#[laravel::test]
async fn a_decision_is_bound_to_the_session_and_only_consumed_once(app: Application) -> laravel::Result<()> {
    let person = support::community().await?;
    let owner = support::sign_in(&app, &person).await;
    let other = support::sign_in(&app, &person).await;
    let client = register(&app).await;
    let ticket = prompt(&app, &owner, &client, "mcp").await;
    let create = json!({"ticket":ticket,"decision":"approve","name":"Faro","expiry":"never"});
    app.post("/oauth/authorize")
        .with_cookies_from(&other)
        .json(create.clone())
        .await
        .assert_not_found();
    let cancel = app
        .post("/oauth/authorize")
        .with_cookies_from(&owner)
        .json(json!({"ticket":ticket,"decision":"cancel"}))
        .await;
    cancel.assert_ok();
    assert!(
        cancel.json()["redirect"]
            .as_str()
            .unwrap()
            .contains("error=access_denied")
    );
    app.post("/oauth/authorize")
        .with_cookies_from(&owner)
        .json(create)
        .await
        .assert_not_found();
    app.assert_database_count("agents", 0).await;
    let ticket = prompt(&app, &owner, &client, "mcp").await;
    let create = json!({"ticket":ticket,"decision":"approve","name":"Linterna","expiry":"never"});
    app.post("/oauth/authorize")
        .with_cookies_from(&owner)
        .json(create.clone())
        .await
        .assert_ok();
    app.post("/oauth/authorize")
        .with_cookies_from(&owner)
        .json(create)
        .await
        .assert_not_found();
    app.assert_database_count("agents", 1).await;
    app.assert_database_count("credentials", 0).await;
    app.assert_database_count("agent_grants", 0).await;
    Ok(())
}

#[laravel::test]
async fn suspension_blocks_approval_exchange_and_calls_but_preserves_valid_connections(
    app: Application,
) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let token = connect(&app, &owner, &client, agent).await;
    let pending = approve(&app, &owner, &prompt(&app, &owner, &client, "mcp").await, agent).await;
    let before = prompt(&app, &owner, &client, "mcp").await;
    for kind in ["pause", "block"] {
        app.put(format!("/agents/{agent}/{kind}"))
            .with_cookies_from(&owner)
            .await
            .assert_no_content();
    }
    app.get(authorize(&client, "mcp"))
        .with_cookies_from(&owner)
        .await
        .assert_inertia()
        .has_count("agents", 0);
    app.post("/oauth/authorize")
        .with_cookies_from(&owner)
        .json(json!({"ticket":before,"decision":"approve","agent":agent,"expiry":"90"}))
        .await
        .assert_status(409);
    exchange(&app, &client, &pending, "mcp", VERIFIER)
        .await
        .assert_status(400);
    for kind in ["pause", "block"] {
        call(&app, &token).await.assert_forbidden();
        app.delete(format!("/agents/{agent}/{kind}"))
            .with_cookies_from(&owner)
            .await
            .assert_no_content();
    }
    call(&app, &token).await.assert_ok();
    exchange(&app, &client, &pending, "mcp", VERIFIER)
        .await
        .assert_status(400);
    app.travel((91 * 24).hours());
    call(&app, &token).await.assert_status(401);
    Ok(())
}

#[laravel::test]
async fn revocation_is_private_and_departure_ends_pending_and_active_connections(
    app: Application,
) -> laravel::Result<()> {
    let admin = support::sign_in(&app, &support::community().await?).await;
    let person = support::person("Ari", "ari@acme.example", false).await?;
    let owner = support::sign_in(&app, &person).await;
    let stranger = support::sign_in(&app, &support::person("Kim", "kim@acme.example", false).await?).await;
    let agent = create_agent(&app, &owner).await;
    let client = register(&app).await;
    let first = connect(&app, &owner, &client, agent).await;
    let second = connect(&app, &owner, &client, agent).await;
    let pending = approve(&app, &owner, &prompt(&app, &owner, &client, "mcp").await, agent).await;
    app.get("/people")
        .with_cookies_from(&stranger)
        .await
        .assert_inertia()
        .equals("listing.agents.0.connections", json!(null));
    let page = app.get("/people").with_cookies_from(&admin).await;
    let id = page.assert_inertia().prop("listing.agents.0.connections").unwrap()[0]["id"]
        .as_i64()
        .unwrap();
    let path = format!("/credentials/{id}");
    app.delete(&path).with_cookies_from(&stranger).await.assert_not_found();
    app.delete(&path).with_cookies_from(&admin).await.assert_no_content();
    call(&app, &second).await.assert_status(401);
    call(&app, &first).await.assert_ok();
    app.delete(format!("/people/{}", person.member_id))
        .with_cookies_from(&admin)
        .await
        .assert_no_content();
    call(&app, &first).await.assert_status(401);
    exchange(&app, &client, &pending, "mcp", VERIFIER)
        .await
        .assert_status(400);
    Ok(())
}

#[laravel::test]
async fn callbacks_proof_and_destination_are_not_interchangeable(app: Application) -> laravel::Result<()> {
    let owner = support::sign_in(&app, &support::community().await?).await;
    for redirect in [
        "http://example.org/cb",
        "https://user@example.org/cb",
        "https://example.org/cb#fragment",
        "file:///callback",
    ] {
        app.post("/oauth/register")
            .json(json!({"redirect_uris":[redirect]}))
            .await
            .assert_status(400);
    }
    let client = register(&app).await;
    let start = authorize(&client, "mcp");
    for bad in [
        start.replace("127.0.0.1", "example.org"),
        format!("{start}&redirect_uri={CALLBACK}"),
        format!("{start}&client_id=another&scope=mcp"),
    ] {
        let response = app.get(bad).with_cookies_from(&owner).await;
        response.assert_status(400);
        assert!(response.header("location").is_none());
        assert!(response.json()["error"].is_string());
    }
    for (bad, reason) in [
        (start.replace("S256", "plain"), "invalid_request"),
        (start.replace("code_challenge=", "missing="), "invalid_request"),
        (start.replace("resource=", "other="), "invalid_target"),
        (format!("{start}&resource=x"), "invalid_request"),
        (authorize(&client, "other"), "invalid_target"),
        (format!("{start}&scope=mcp"), "invalid_scope"),
        (
            start.replace("response_type=code", "response_type=token"),
            "unsupported_response_type",
        ),
    ] {
        let response = app.get(bad).with_cookies_from(&owner).await;
        response.assert_status(400);
        assert!(response.header("location").is_none());
        let page = response.assert_inertia();
        page.component("AuthorizationError");
        let url = Url::parse(page.prop("redirect").unwrap().as_str().unwrap()).unwrap();
        assert_eq!(url.as_str().split('?').next(), Some(CALLBACK));
        let params = url.query_pairs().collect::<std::collections::HashMap<_, _>>();
        assert_eq!(params["error"], reason);
        assert_eq!(params["state"], "a/b + c");
        assert_eq!(params["iss"], laravel::config().app.url.trim_end_matches('/'));
        assert!(!params.contains_key("code"));
    }
    app.assert_database_count("credentials", 0).await;
    Ok(())
}

#[path = "oauth/configure_columns.rs"]
mod configure_columns;
#[path = "oauth/list_spaces.rs"]
mod list_spaces;

async fn invoke(app: &Application, token: &str, name: &str, args: Value) -> Value {
    let response = app
        .post("/mcp")
        .token(token)
        .json(json!({
            "jsonrpc":"2.0","id":"list","method":"tools/call","params":{"name":name,"arguments":args}
        }))
        .await;
    response.assert_ok();
    let result = &response.json()["result"];
    let body = &result["structuredContent"];
    assert!(body.is_object(), "{result}");
    assert_eq!(result["isError"], body["error"].is_object());
    assert_eq!(result["content"], json!([{"type":"text","text":body.to_string()}]));
    body.clone()
}

async fn space(app: &Application, owner: &TestResponse, visibility: &str) -> String {
    let created = app
        .post("/spaces")
        .with_cookies_from(owner)
        .json(json!({"name":"Billing","purpose":"Rates","visibility":visibility}))
        .await;
    created.assert_ok();
    created.json()["id"].as_str().unwrap().to_owned()
}

async fn grant(app: &Application, owner: &TestResponse, space: &str, agent: i64) {
    app.put(format!("/spaces/{space}/agents/{agent}"))
        .with_cookies_from(owner)
        .json(json!({"access":"read"}))
        .await
        .assert_no_content();
}

#[path = "oauth/read_note.rs"]
mod read_note;

#[path = "oauth/create_note.rs"]
mod create_note;

#[path = "oauth/list_changes.rs"]
mod list_changes;

async fn create(app: &Application, owner: &TestResponse, space: &str, title: &str, body: &str) -> i64 {
    let response = app
        .post(format!("/spaces/{space}/notes"))
        .with_cookies_from(owner)
        .json(json!({"opening":laravel::str::Uuid::new_v4(),"request":laravel::str::Uuid::new_v4(),"title":title,"body":body,"tags":["rates"]}))
        .await;
    response.assert_ok();
    response.json()["number"].as_i64().unwrap()
}

#[path = "oauth/attach_file.rs"]
mod attach_file;
#[path = "oauth/attention.rs"]
mod attention;
#[path = "oauth/edit_note.rs"]
mod edit_note;
#[path = "oauth/search_notes.rs"]
mod search_notes;

#[path = "oauth/brief_space.rs"]
mod brief_space;

#[path = "oauth/cards.rs"]
mod cards;
#[path = "oauth/delete_note.rs"]
mod delete_note;
#[path = "oauth/list_inbox.rs"]
mod list_inbox;

#[path = "oauth/instructions.rs"]
mod instructions;
