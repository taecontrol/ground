use app::services::embeddings::{Embeddings, Error};
use laravel::http::client;
use laravel::testing::prelude::*;

fn cloud() -> Application {
    app::testing::configure()
        .with_envs([
            ("SEMANTIC_SEARCH_ENABLED", "true"),
            ("AI_EMBEDDINGS_PROVIDER", "openrouter"),
            ("OPENROUTER_API_KEY", "test-key"),
        ])
        .create()
}

fn local() -> Application {
    app::testing::configure()
        .with_envs([
            ("SEMANTIC_SEARCH_ENABLED", "true"),
            ("AI_EMBEDDINGS_PROVIDER", "local"),
            ("LOCAL_EMBEDDINGS_URL", "http://127.0.0.1:11434/v1/embeddings"),
            ("LOCAL_EMBEDDINGS_MODEL", "local-model"),
            ("OPENROUTER_API_KEY", "unused"),
        ])
        .create()
}

fn batch() -> Embeddings {
    Embeddings::for_texts(vec!["Billing".into(), "Facturación".into()])
}

#[laravel::test]
async fn disabled_search_never_sends_text(_app: Application) {
    let http = client::fake();
    assert_eq!(batch().generate().await.unwrap_err(), Error::Disabled);
    http.assert_nothing_sent();
}

#[laravel::test(app = cloud)]
async fn openrouter_returns_one_vector_per_input_in_input_order(_app: Application) {
    let http = client::fake().with(
        "*",
        json!({"usage":{"prompt_tokens":5},"data":[
            {"index":1,"embedding":vec![0.25; 1536]},
            {"index":0,"embedding":vec![-0.25; 1536]}
        ]}),
    );
    let result = batch().generate().await.unwrap();
    assert_eq!(result.provider, "openrouter");
    assert_eq!(result.usage.input_tokens, 5);
    assert_eq!(result.model, "openai/text-embedding-3-small");
    assert_eq!(result.embeddings.len(), 2);
    assert_eq!(result.embeddings[0][0], -0.25);
    assert_eq!(result.embeddings[1][0], 0.25);
    http.assert_sent_count(1);
    http.assert_sent(|request| {
        request.method() == laravel::http::Method::POST
            && request.url() == "https://openrouter.ai/api/v1/embeddings"
            && request.has_header("authorization", "Bearer test-key")
            && request.data()["model"] == "openai/text-embedding-3-small"
            && request.data()["input"] == json!(["Billing", "Facturación"])
            && request.data()["encoding_format"] == "float"
            && request.data()["provider"]["data_collection"] == "deny"
    });
}

#[laravel::test(app = local)]
async fn local_requests_never_use_cloud_credentials_or_fall_back_to_the_cloud(_app: Application) {
    let http = client::fake().with(
        "*",
        client::sequence()
            .push(json!({"data":[{"index":0,"embedding":[0.2,0.8]}]}))
            .push(client::failed_connection())
            .push(client::response().status(503).body("Private response")),
    );
    let result = Embeddings::for_texts(vec!["One".into()]).generate().await.unwrap();
    assert_eq!(result.model, "local-model");
    assert_eq!(&*result.embeddings[0], &[0.2, 0.8]);
    for _ in 0..2 {
        assert_eq!(batch().generate().await.unwrap_err(), Error::Unavailable);
    }
    http.assert_sent_count(3);
    http.assert_not_sent(|request| {
        request.url() != "http://127.0.0.1:11434/v1/embeddings"
            || request.header("authorization").is_some()
            || request.data().get("provider").is_some()
            || request.data()["model"] != "local-model"
    });
}

#[laravel::test(app = local)]
async fn a_bad_response_cannot_pair_text_with_another_texts_vector(_app: Application) {
    for data in [
        json!([{"index":0,"embedding":[1]}]),
        json!([{"embedding":[1]},{"index":1,"embedding":[2]}]),
        json!([{"index":0,"embedding":"AACAPw=="},{"index":1,"embedding":[2]}]),
        json!([{"index":0,"embedding":[1]},{"index":0,"embedding":[2]}]),
        json!([{"index":0,"embedding":[1]},{"index":2,"embedding":[2]}]),
        json!([{"index":0,"embedding":[1]},{"index":1,"embedding":[1,2]}]),
        json!([{"index":0,"embedding":[1]},{"index":1,"embedding":[0]}]),
        json!([{"index":0,"embedding":[1]},{"index":1,"embedding":[1e60]}]),
    ] {
        let http = client::fake().with("*", json!({"data":data}));
        assert_eq!(batch().generate().await.unwrap_err(), Error::InvalidResponse);
        http.assert_sent_count(1);
    }
}

#[laravel::test(app = local)]
async fn valid_embeddings_are_not_limited_by_the_size_of_the_response(_app: Application) {
    let body = format!(
        r#"{{"data":[{{"index":0,"embedding":[1]}}]}}{}"#,
        " ".repeat(8 * 1024 * 1024)
    );
    let http = client::fake().with("*", client::response().body(body));
    let result = Embeddings::for_texts(vec!["Billing".into()]).generate().await;
    assert_eq!(result.unwrap().embeddings[0].as_ref(), &[1.0]);
    http.assert_sent_count(1);
}

#[laravel::test]
async fn a_local_service_keeps_its_exact_address_and_receives_repeated_inputs() {
    let endpoint = "http://localhost:11434/custom/vectorize?version=2";
    let app = app::testing::configure()
        .with_envs([
            ("SEMANTIC_SEARCH_ENABLED", "true"),
            ("AI_EMBEDDINGS_PROVIDER", "local"),
            ("LOCAL_EMBEDDINGS_URL", endpoint),
            ("LOCAL_EMBEDDINGS_MODEL", "private-model"),
        ])
        .create();
    app.scope(async || {
        let http = client::fake().with(
            "*",
            json!({"model":"alias", "data":[{"index":0,"embedding":[1]},{"index":1,"embedding":[1]}]}),
        );
        let result = Embeddings::for_texts(vec!["One".into(), "One".into()])
            .generate()
            .await
            .unwrap();
        assert_eq!(result.model, "private-model");
        assert_eq!(result.embeddings.len(), 2);
        http.assert_sent_count(1);
        http.assert_sent(|request| request.url() == endpoint && request.data()["input"] == json!(["One", "One"]));
    })
    .await;
}

#[laravel::test]
async fn a_misconfigured_provider_cannot_send_text_elsewhere() {
    let local = "http://127.0.0.1/embeddings";
    for (provider, url, model, key) in [
        ("locla", local, "model", "unused"),
        ("local", "", "model", "unused"),
        ("local", "https://203.0.113.42/v1/embeddings", "model", "unused"),
        ("local", local, "   ", "unused"),
        ("openrouter", "", "", ""),
        ("openrouter", "", "", "   "),
        ("openrouter", "", "", "test-key\n"),
    ] {
        let app = app::testing::configure()
            .with_envs([
                ("SEMANTIC_SEARCH_ENABLED", "true"),
                ("AI_EMBEDDINGS_PROVIDER", provider),
                ("LOCAL_EMBEDDINGS_URL", url),
                ("LOCAL_EMBEDDINGS_MODEL", model),
                ("OPENROUTER_API_KEY", key),
            ])
            .create();
        app.scope(async || {
            let http = client::fake();
            assert_eq!(batch().generate().await.unwrap_err(), Error::Configuration);
            http.assert_nothing_sent();
        })
        .await;
    }
}

#[laravel::test(app = cloud)]
async fn invalid_input_never_reaches_openrouter(_app: Application) {
    let http = client::fake();
    for texts in [
        vec![],
        vec!["  ".into()],
        vec!["x".repeat(32769)],
        vec!["x".into(); 101],
        vec!["x".repeat(32768); 33],
    ] {
        assert_eq!(
            Embeddings::for_texts(texts).generate().await.unwrap_err(),
            Error::InvalidInput
        );
    }
    http.assert_nothing_sent();
}

#[laravel::test(app = cloud)]
async fn openrouter_cannot_retry_without_the_data_collection_restriction(_app: Application) {
    let http = client::fake().with("*", 404);
    assert_eq!(batch().generate().await.unwrap_err(), Error::Unavailable);
    http.assert_sent_count(1);
    http.assert_sent(|request| request.data()["provider"]["data_collection"] == "deny");
}
