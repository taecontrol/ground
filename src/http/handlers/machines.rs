use super::oauth::issuer;
use crate::access::credentials::{self, Admission, AgentPermit};
use laravel::db;
use laravel::prelude::*;
use serde_json::{Value, json};

fn metadata(path: &str) -> Json<Value> {
    let base = issuer();
    Json(
        json!({"resource":format!("{base}/{path}"),"authorization_servers":[base],"bearer_methods_supported":["header"]}),
    )
}

pub async fn mcp_metadata() -> Json<Value> {
    metadata("mcp")
}
pub async fn api_metadata() -> Json<Value> {
    metadata("api")
}

pub async fn api(request: Request) -> laravel::Result<Response> {
    protected(request, "api", |_, permit| {
        Json(json!({"agent_id":permit.agent(),"credential_id":permit.credential()})).into_response()
    })
    .await
}

pub async fn stream(request: Request) -> laravel::Result<Response> {
    protected(request, "mcp", |_, _| {
        Response::new(StatusCode::METHOD_NOT_ALLOWED).with_header("allow", "POST")
    })
    .await
}

pub async fn mcp(request: Request) -> laravel::Result<Response> {
    protected(request, "mcp", rpc).await
}

async fn protected(
    request: Request,
    path: &str,
    respond: impl FnOnce(&Request, AgentPermit) -> Response + Send,
) -> laravel::Result<Response> {
    let base = issuer();
    if request.header("origin").is_some_and(|origin| origin != base) {
        return Ok(Response::new(StatusCode::FORBIDDEN));
    }
    db::transaction(async |_| {
        let admission = match request.bearer_token() {
            Some(token) if request.headers().get_all("authorization").iter().count() == 1 => {
                credentials::admit(token, &format!("{base}/{path}")).await?
            }
            _ => Admission::Invalid,
        };
        let response = match admission {
            Admission::Invalid => Response::new(StatusCode::UNAUTHORIZED).with_header(
                "www-authenticate",
                format!("Bearer resource_metadata=\"{base}/.well-known/oauth-protected-resource/{path}\""),
            ),
            Admission::Suspended => Json(json!({"error":"agent_suspended"})).with_status(StatusCode::FORBIDDEN),
            Admission::Granted(permit) => respond(&request, permit),
        };
        Ok(response.with_header("cache-control", "no-store"))
    })
    .await
}

fn rpc(request: &Request, _permit: AgentPermit) -> Response {
    let Some(message) = request.content().and_then(|b| serde_json::from_slice::<Value>(b).ok()) else {
        return Response::new(StatusCode::BAD_REQUEST);
    };
    let id = &message["id"];
    let method = message["method"].as_str().unwrap_or_default();
    if message["jsonrpc"] != "2.0" || method.is_empty() {
        return Response::new(StatusCode::BAD_REQUEST);
    }
    if method.starts_with("notifications/") && message.get("id").is_none() {
        return Response::new(StatusCode::ACCEPTED);
    }
    if !id.is_string() && !id.is_number() {
        return Response::new(StatusCode::BAD_REQUEST);
    }
    let result = match method {
        "initialize" => {
            let version = if message["params"]["protocolVersion"] == "2025-06-18" {
                "2025-06-18"
            } else {
                "2025-11-25"
            };
            json!({"protocolVersion":version,"capabilities":{"tools":{}},"serverInfo":{"name":"Ground","version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":[]}),
        _ => {
            return Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}))
                .into_response();
        }
    };
    Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response()
}
