use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::access::credentials::Transfer;
use crate::actions::{attach_file, catalog};
use crate::http::handlers::{machines, oauth};

#[middleware]
pub async fn require_upload_ticket(mut request: Request, next: Next) -> laravel::Result<Response> {
    if request.header("origin").is_some_and(|origin| origin != oauth::issuer()) {
        return Ok(Response::new(StatusCode::FORBIDDEN)
            .with_header("cache-control", "private, no-store")
            .with_header("referrer-policy", "no-referrer"));
    }
    let Some(ticket) =
        machines::transfer_ticket(&request).filter(|ticket| matches!(ticket.transfer(), Transfer::Upload { .. }))
    else {
        let body = attach_file::expired_result().await?;
        let status = catalog::status(&body);
        return Ok(Json(body)
            .with_status(status)
            .with_header("cache-control", "private, no-store")
            .with_header("referrer-policy", "no-referrer"));
    };
    request.extensions_mut().insert(ticket);
    Ok(next.run(request).await)
}
