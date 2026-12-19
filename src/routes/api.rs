use crate::http::handlers::{machines, oauth};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

pub fn routes(route: &mut Router) {
    route.get("/.well-known/oauth-authorization-server", oauth::metadata);
    route.get("/.well-known/oauth-protected-resource/mcp", machines::mcp_metadata);
    route.get("/.well-known/oauth-protected-resource/api", machines::api_metadata);
    route
        .post("/oauth/register", oauth::register)
        .middleware(Throttle::per_minute(20).bucket("oauth-register"));
    route
        .post("/oauth/token", oauth::token)
        .middleware(Throttle::per_minute(60).bucket("oauth-token"));
    route.post("/mcp", machines::mcp);
    route.get("/mcp", machines::stream);
    route.get("/api", machines::api);
    route.get("/api/notes/{number}/attachments/{attachment}", machines::download);
    for operation in crate::actions::catalog::OPERATIONS {
        route.post(&format!("/api/{}", operation.name()), move |request: Request| {
            machines::run(request, operation)
        });
    }
}
