use laravel::cookie::Cookie;
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};

use crate::actions::recovery::{self, COOKIE, GRANT_MINUTES, Status};
use crate::models::Community;

pub async fn store(request: Request) -> laravel::Result<Response> {
    if !Community::exists().await? {
        laravel::abort!(404);
    }
    if let Some(status) = recovery::status(request.cookie(COOKIE).as_deref()).await? {
        return Ok(Json(status).into_response());
    }

    let key = format!("recovery-requests:{}", request.ip_network());
    rate_limit::attempt(&key, Limit::per_minute(5)).await??;

    let created = recovery::request().await?;

    Ok(Json(Status::Waiting {
        reference: created.reference,
    })
    .into_response()
    .with_cookie(Cookie::new(COOKIE, created.secret).max_age(GRANT_MINUTES.minutes())))
}

pub async fn show(request: Request) -> laravel::Result<Json<Status>> {
    let status = recovery::status(request.cookie(COOKIE).as_deref())
        .await?
        .or_abort(404)?;

    Ok(Json(status))
}

pub async fn destroy(Params(reference): Params<String>, request: Request) -> laravel::Result<Response> {
    let secret = request.cookie(COOKIE).or_abort(404)?;
    if !recovery::cancel(&secret, &reference).await? {
        let current = recovery::status(Some(&secret)).await?.or_abort(404)?;
        return Ok(Json(current).into_response());
    }

    Ok(Response::new(StatusCode::NO_CONTENT).without_cookie(COOKIE))
}
