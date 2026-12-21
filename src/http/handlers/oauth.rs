use crate::access::{self, Evidence, credentials::Revoke};
use crate::actions::consent::{Authorization, Decide, Selection};
use crate::models::{OAuthClient, Person};
use crate::services::oauth_clients::{self, Metadata};
use crate::services::oauth_issuer::{self, Exchange};
use crate::support::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use laravel::auth::Authenticated;
use laravel::inertia::{self, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::session::Session;
use serde::Deserialize;
use serde_json::{Value, json};

pub(crate) fn issuer() -> String {
    laravel::config().app.url.trim_end_matches('/').to_owned()
}

fn destination(resource: &str) -> Option<&'static str> {
    if resource == format!("{}/mcp", issuer()) {
        Some("MCP")
    } else if resource == format!("{}/api", issuer()) {
        Some("HTTP")
    } else {
        None
    }
}

pub async fn metadata() -> Json<Value> {
    let root = issuer();
    Json(json!({
        "issuer":root,"authorization_endpoint":format!("{root}/oauth/authorize"),
        "token_endpoint":format!("{root}/oauth/token"),"registration_endpoint":format!("{root}/oauth/register"),
        "response_types_supported":["code"],"grant_types_supported":["authorization_code"],
        "token_endpoint_auth_methods_supported":["none"],"code_challenge_methods_supported":["S256"],
        "client_id_metadata_document_supported":true,"authorization_response_iss_parameter_supported":true
    }))
}

fn error(code: &str) -> Response {
    Json(json!({"error":code}))
        .with_status(StatusCode::BAD_REQUEST)
        .with_header("cache-control", "no-store")
}

fn body<'a>(request: &'a Request, kind: &str) -> Option<&'a [u8]> {
    if !request
        .header("content-type")?
        .split(';')
        .next()?
        .trim()
        .eq_ignore_ascii_case(kind)
    {
        return None;
    }
    request.content().filter(|v| v.len() <= 32768).map(AsRef::as_ref)
}

pub async fn register(request: Request) -> laravel::Result<Response> {
    let Some(info) = body(&request, "application/json")
        .and_then(|b| serde_json::from_slice::<Metadata>(b).ok())
        .filter(Metadata::valid_registration)
    else {
        return Ok(error("invalid_client_metadata"));
    };
    let name = info.client_name.unwrap_or_else(|| "OAuth client".into());
    let client = create!(OAuthClient {
        identifier: secrets::random(),
        name,
        redirects: laravel::db::Json(info.redirect_uris)
    })
    .await?;
    Ok(Json(json!({
        "client_id":client.identifier,"client_name":client.name,"redirect_uris":client.redirects.0,
        "token_endpoint_auth_method":"none","grant_types":["authorization_code"],"response_types":["code"]
    }))
    .with_status(StatusCode::CREATED)
    .with_header("cache-control", "no-store"))
}

#[derive(Deserialize)]
struct ClientRequest {
    client_id: String,
    redirect_uri: String,
    state: Option<String>,
}

#[derive(Deserialize)]
struct Start {
    response_type: String,
    code_challenge_method: String,
    code_challenge: String,
    resource: Option<String>,
    scope: Option<String>,
}

pub async fn authorize(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    request: Request,
) -> laravel::Result<Response> {
    let query = request.uri().query().unwrap_or_default();
    let Ok(client) = serde_urlencoded::from_str::<ClientRequest>(query) else {
        return Ok(error("invalid_request"));
    };
    let Some(name) = oauth_clients::identify(&client.client_id, &client.redirect_uri).await? else {
        return Ok(error("invalid_client"));
    };
    let callback = oauth_clients::callback(&client.redirect_uri).or_abort(400)?;
    let reject = |reason: &str| {
        let redirect = oauth_clients::response(callback.clone(), client.state.as_deref(), Err(reason));
        consent_page(
            inertia::render(
                "AuthorizationError",
                props! { reason => reason.to_owned(), redirect => redirect },
            )
            .clear_history()
            .into_response(),
        )
        .with_status(StatusCode::BAD_REQUEST)
    };
    let Ok(input) = serde_urlencoded::from_str::<Start>(query) else {
        return Ok(reject("invalid_request"));
    };
    let resource = input.resource.unwrap_or_default();
    let Some(target) = destination(&resource) else {
        return Ok(reject("invalid_target"));
    };
    if input.response_type != "code" {
        return Ok(reject("unsupported_response_type"));
    }
    if input.code_challenge_method != "S256"
        || !URL_SAFE_NO_PAD
            .decode(&input.code_challenge)
            .is_ok_and(|v| v.len() == 32)
    {
        return Ok(reject("invalid_request"));
    }
    if input.scope.is_some_and(|s| !s.is_empty()) {
        return Ok(reject("invalid_scope"));
    }
    let publisher = url::Url::parse(&client.client_id)
        .ok()
        .and_then(|url| url.domain().map(str::to_owned));
    let authorization = Authorization {
        client_id: client.client_id,
        name: name.clone(),
        redirect_uri: client.redirect_uri,
        challenge: input.code_challenge,
        resource,
        state: client.state,
    };
    let (ticket, agents) = access::execute(Evidence::of(&person, &session), authorization).await?;
    Ok(consent_page(
        inertia::render(
            "Consent",
            props! {
                ticket => ticket,
                agents => agents,
                client => name,
                publisher => publisher,
                destination => target,
                callback => callback.origin().ascii_serialization(),
                local => oauth_clients::local(&callback)
            },
        )
        .clear_history()
        .into_response(),
    ))
}

fn consent_page(page: Response) -> Response {
    page.with_header("cache-control", "private, no-store")
        .with_header("referrer-policy", "no-referrer")
        .with_header("content-security-policy", "frame-ancestors 'none'")
}

#[laravel::input]
#[validate(authenticated)]
pub struct Decision {
    #[validate(required)]
    pub ticket: String,
    pub decision: String,
    pub agent: Option<i64>,
    #[validate(
        max_length(120),
        not_regex(r"^[\p{Z}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}]*$|[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]")
    )]
    pub name: Option<String>,
    pub expiry: Option<String>,
}

pub async fn decide(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Valid(input): Valid<Decision>,
) -> laravel::Result<Response> {
    let selection = match (input.decision.as_str(), input.agent, input.name) {
        ("cancel", _, _) => Selection::Cancel,
        ("approve", Some(id), None) => Selection::Existing(id),
        ("approve", None, Some(name)) => Selection::New(name),
        _ => laravel::abort!(422),
    };
    let permanent = match input.expiry.as_deref() {
        Some("never") => true,
        Some("90") => false,
        None if matches!(selection, Selection::Cancel) => false,
        _ => laravel::abort!(422),
    };
    let redirect = access::execute(
        Evidence::of(&person, &session),
        Decide {
            ticket: input.ticket,
            selection,
            permanent,
        },
    )
    .await?;
    Ok(Json(json!({"redirect":redirect})).with_header("cache-control", "no-store"))
}

#[derive(Deserialize)]
struct Grant {
    grant_type: String,
    client_id: String,
    #[serde(default)]
    client_assertion: String,
    #[serde(default)]
    client_assertion_type: String,
    #[serde(default)]
    client_secret: String,
    redirect_uri: String,
    code: String,
    code_verifier: String,
    resource: Option<String>,
}

pub async fn token(request: Request) -> laravel::Result<Response> {
    if request.headers().contains_key("authorization") {
        let Some(scheme) = request
            .header("authorization")
            .and_then(|header| header.split_ascii_whitespace().next())
            .filter(|scheme| {
                scheme
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b))
            })
        else {
            return Ok(error("invalid_client"));
        };
        let challenge = if scheme.eq_ignore_ascii_case("basic") {
            r#"Basic realm="Ground""#
        } else {
            scheme
        };
        return Ok(error("invalid_client")
            .with_status(StatusCode::UNAUTHORIZED)
            .with_header("www-authenticate", challenge));
    }
    let Some(input) =
        body(&request, "application/x-www-form-urlencoded").and_then(|b| serde_urlencoded::from_bytes::<Grant>(b).ok())
    else {
        return Ok(error("invalid_request"));
    };
    if !input.client_assertion.is_empty() || !input.client_assertion_type.is_empty() || !input.client_secret.is_empty()
    {
        return Ok(error("invalid_client"));
    }
    if input.grant_type != "authorization_code" {
        return Ok(error("unsupported_grant_type"));
    }
    let resource = input.resource.unwrap_or_default();
    if destination(&resource).is_none() {
        return Ok(error("invalid_target"));
    }
    if !(43..=128).contains(&input.code_verifier.len())
        || !input
            .code_verifier
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-._~".contains(&c))
    {
        return Ok(error("invalid_grant"));
    }
    let Some(issued) = oauth_issuer::exchange(Exchange {
        client_id: input.client_id,
        redirect_uri: input.redirect_uri,
        code: input.code,
        resource,
        challenge: URL_SAFE_NO_PAD.encode(secrets::digest(&input.code_verifier)),
    })
    .await?
    else {
        return Ok(error("invalid_grant"));
    };
    let mut json = json!({"access_token":issued.token,"token_type":"Bearer"});
    if let Some(seconds) = issued.expires_in {
        json["expires_in"] = json!(seconds)
    }
    Ok(Json(json)
        .with_header("cache-control", "no-store")
        .with_header("pragma", "no-cache"))
}

pub async fn revoke(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), Revoke { id }).await?;
    Ok(Response::new(StatusCode::NO_CONTENT))
}
