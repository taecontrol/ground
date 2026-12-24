use laravel::cookie::Cookie;
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};

use crate::actions::setup::{self, COOKIE, GRANT_MINUTES, Status};

pub async fn store(request: Request) -> laravel::Result<Response> {
    if let Some(status) = setup::status(request.cookie(COOKIE).as_deref()).await? {
        return Ok(Json(status).into_response());
    }

    limit(&request).await?;
    Ok(waiting(setup::request().await?))
}

pub async fn update(Params(reference): Params<String>, request: Request) -> laravel::Result<Response> {
    let secret = request.cookie(COOKIE).or_abort(404)?;
    limit(&request).await?;
    let created = setup::replace(&secret, &reference).await?.or_abort(404)?;
    Ok(waiting(created))
}

async fn limit(request: &Request) -> laravel::Result<()> {
    let key = format!("setup-requests:{}", request.ip_network());
    rate_limit::attempt(&key, Limit::per_minute(5)).await??;

    Ok(())
}

fn waiting(created: setup::NewRequest) -> Response {
    Json(Status::Waiting {
        reference: created.reference,
        expires_at: created.expires_at,
    })
    .into_response()
    .with_cookie(Cookie::new(COOKIE, created.secret).max_age(GRANT_MINUTES.minutes()))
}

pub async fn show(request: Request) -> laravel::Result<Json<Status>> {
    let status = setup::status(request.cookie(COOKIE).as_deref()).await?.or_abort(404)?;

    Ok(Json(status))
}
