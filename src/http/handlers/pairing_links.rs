use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{self, Evidence};
use crate::actions::pairing::{CancelPairingLink, CreatePairingLink};
use crate::http::handlers::passkeys::Named;
use crate::models::Person;

#[derive(Serialize)]
pub struct NewLink {
    id: i64,
    url: String,
    expires_at: Timestamp,
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Valid(named): Valid<Named>,
) -> laravel::Result<Json<NewLink>> {
    let link = access::execute(Evidence::of(&person, &session), CreatePairingLink { name: named.name }).await?;
    let origin = laravel::config().app.url.trim_end_matches('/').to_owned();

    Ok(Json(NewLink {
        id: link.id,
        url: format!("{origin}/pair#{}", link.token),
        expires_at: link.expires_at,
    }))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(link): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), CancelPairingLink { link }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
