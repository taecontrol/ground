use super::oauth::issuer;
use crate::access::credentials::{self, Admission, AgentPermit};
use crate::access::credentials::{Transfer, TransferTicket};
use crate::actions::catalog::{self, OPERATIONS, Operation};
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

enum Reply {
    Direct(Response),
    Api(catalog::Output),
    Mcp(Value, catalog::Output),
}

struct Connection<'a> {
    token: Option<String>,
    base: &'a str,
    path: &'a str,
}

impl Connection<'_> {
    async fn admit(&self) -> laravel::Result<Result<AgentPermit, Response>> {
        let Self { token, base, path } = self;
        let admission = match token {
            Some(token) => credentials::admit(token, &format!("{base}/{path}")).await?,
            None => Admission::Invalid,
        };
        Ok(match admission {
            Admission::Invalid => Err(Response::new(StatusCode::UNAUTHORIZED).with_header(
                "www-authenticate",
                format!(r#"Bearer resource_metadata="{base}/.well-known/oauth-protected-resource/{path}""#),
            )),
            Admission::Suspended => Err(Json(json!({"error":"agent_suspended"})).with_status(StatusCode::FORBIDDEN)),
            Admission::Granted(permit) => Ok(permit),
        })
    }
}

impl Reply {
    async fn send(self, connection: &Connection<'_>) -> laravel::Result<Response> {
        let (id, output) = match self {
            Self::Direct(response) => return Ok(response),
            Self::Api(output) => (None, output),
            Self::Mcp(id, output) => (Some(id), output),
        };
        let body = match output {
            catalog::Output::Ready(body) => body,
            catalog::Output::File(page) => page.read().await?,
            catalog::Output::Upload(pending) => pending.finish().await?,
            catalog::Output::Search(mut search) => {
                search.embed().await;
                let result = db::transaction(async |_| match connection.admit().await? {
                    Ok(permit) => Ok(Ok(search.read(permit).await?)),
                    Err(response) => Ok(Err(response)),
                })
                .await?;
                match result {
                    Ok(body) => body,
                    Err(response) => return Ok(response),
                }
            }
        };
        if let Some(id) = id {
            let result = json!({"isError":!body["error"].is_null(),"content":[{"type":"text","text":body.to_string()}],"structuredContent":body});
            Ok(Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response())
        } else {
            let status = catalog::status(&body);
            Ok(Json(body).with_status(status))
        }
    }
}

pub async fn api(request: Request) -> laravel::Result<Response> {
    protected(request, "api", |_, permit| async move {
        Ok(Reply::Direct(
            Json(json!({"agent_id":permit.agent(),"credential_id":permit.credential()})).into_response(),
        ))
    })
    .await
}

pub async fn run(request: Request, operation: Operation) -> laravel::Result<Response> {
    protected(request, "api", |request, permit| async move {
        let args = match request.content() {
            Some(bytes) if !bytes.is_empty() => serde_json::from_slice(bytes).unwrap_or(Value::Null),
            _ => json!({}),
        };
        operation.run(permit, &args).await.map(Reply::Api)
    })
    .await
}

pub(crate) fn transfer_ticket(request: &Request) -> Option<TransferTicket> {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Query {
        ticket: String,
    }
    let raw = request
        .uri()
        .query()
        .filter(|q| q.len() <= credentials::MAX_TICKET_QUERY)?;
    let query: Query = serde_urlencoded::from_str(raw).ok()?;
    TransferTicket::open(&query.ticket)
}

pub async fn download(request: Request) -> laravel::Result<Response> {
    let response = if request.header("origin").is_some_and(|origin| origin != issuer()) {
        Response::new(StatusCode::FORBIDDEN)
    } else if let Some(ticket) = transfer_ticket(&request)
        && let Transfer::Download { number, file, revision } = *ticket.transfer()
    {
        let attachment = db::transaction(async |_| {
            if let Some(permit) = ticket.redeem().await?
                && let Some((_, note)) = permit.read_note(number).await?
                && let Some(attachment) = crate::actions::attachments::active(&note, file).await?
                && attachment.restorations == revision.unwrap_or_default()
                && !permit.expired()
            {
                return Ok(Some(attachment));
            }
            Ok(None)
        })
        .await?;
        match attachment {
            Some(file) => super::attachments::serve(file)?,
            None => Response::new(StatusCode::NOT_FOUND),
        }
    } else {
        Response::new(StatusCode::NOT_FOUND)
    };
    Ok(response
        .with_header("cache-control", "private, no-store")
        .with_header("referrer-policy", "no-referrer"))
}

pub async fn upload(request: Request) -> laravel::Result<Response> {
    let body = match request.extension::<TransferTicket>().cloned() {
        Some(ticket) => crate::actions::attach_file::upload(ticket, request).await?,
        None => crate::actions::attach_file::expired_result().await?,
    };
    let status = catalog::status(&body);
    Ok(Json(body).with_status(status))
}

pub async fn stream(request: Request) -> laravel::Result<Response> {
    protected(request, "mcp", |_, _| async {
        Ok(Reply::Direct(
            Response::new(StatusCode::METHOD_NOT_ALLOWED).with_header("allow", "POST"),
        ))
    })
    .await
}

pub async fn mcp(request: Request) -> laravel::Result<Response> {
    protected(request, "mcp", rpc).await
}

async fn protected<F: Future<Output = laravel::Result<Reply>> + Send>(
    request: Request,
    path: &str,
    respond: impl FnOnce(Request, AgentPermit) -> F + Send,
) -> laravel::Result<Response> {
    let base = issuer();
    if request.header("origin").is_some_and(|origin| origin != base) {
        return Ok(Response::new(StatusCode::FORBIDDEN));
    }
    let connection = Connection {
        token: request
            .bearer_token()
            .filter(|_| request.headers().get_all("authorization").iter().count() == 1)
            .map(str::to_owned),
        base: &base,
        path,
    };
    let reply = db::transaction(async |_| match connection.admit().await? {
        Ok(permit) => respond(request, permit).await,
        Err(response) => Ok(Reply::Direct(response)),
    })
    .await?;
    Ok(reply.send(&connection).await?.with_header("cache-control", "no-store"))
}

async fn rpc(request: Request, permit: AgentPermit) -> laravel::Result<Reply> {
    let Some(message) = request.content().and_then(|b| serde_json::from_slice::<Value>(b).ok()) else {
        return Ok(Reply::Direct(Response::new(StatusCode::BAD_REQUEST)));
    };
    let id = &message["id"];
    let method = message["method"].as_str().unwrap_or_default();
    if message["jsonrpc"] != "2.0" || method.is_empty() {
        return Ok(Reply::Direct(Response::new(StatusCode::BAD_REQUEST)));
    }
    if method.starts_with("notifications/") && message.get("id").is_none() {
        return Ok(Reply::Direct(Response::new(StatusCode::ACCEPTED)));
    }
    if !id.is_string() && !id.is_number() {
        return Ok(Reply::Direct(Response::new(StatusCode::BAD_REQUEST)));
    }
    let result = match method {
        "initialize" => {
            let version = if message["params"]["protocolVersion"] == "2025-06-18" {
                "2025-06-18"
            } else {
                "2025-11-25"
            };
            json!({
                "protocolVersion":version,
                "capabilities":{"tools":{}},
                "serverInfo":{"name":"Ground","version":env!("CARGO_PKG_VERSION")},
                "instructions":catalog::instructions()
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":OPERATIONS.map(Operation::tool)}),
        "tools/call" => {
            let params = &message["params"];
            let Some(operation) = OPERATIONS.into_iter().find(|op| params["name"] == op.name()) else {
                return Ok(rpc_error(id, -32602, "Unknown tool"));
            };
            let empty = json!({});
            let output = operation.run(permit, params.get("arguments").unwrap_or(&empty)).await?;
            return Ok(Reply::Mcp(id.clone(), output));
        }
        _ => return Ok(rpc_error(id, -32601, "Method not found")),
    };
    Ok(Reply::Direct(
        Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response(),
    ))
}

fn rpc_error(id: &Value, code: i32, message: &str) -> Reply {
    Reply::Direct(Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}})).into_response())
}
