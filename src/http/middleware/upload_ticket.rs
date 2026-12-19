use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::access::credentials::Transfer;
use crate::actions::{attach_file, catalog};
use crate::http::handlers::{machines, oauth};

#[middleware]
pub async fn require_upload_ticket(mut request: Request, next: Next) -> laravel::Result<Response> {
    let response = if request.header("origin").is_some_and(|origin| origin != oauth::issuer()) {
        Response::new(StatusCode::FORBIDDEN)
    } else if let Some(ticket) = machines::transfer_ticket(&request)
        && matches!(ticket.transfer(), Transfer::Upload { .. })
    {
        request.extensions_mut().insert(ticket);
        next.run(request).await
    } else {
        let body = attach_file::expired_result().await?;
        let status = catalog::status(&body);
        Json(body).with_status(status)
    };
    Ok(response
        .with_header("cache-control", "private, no-store")
        .with_header("referrer-policy", "no-referrer"))
}
