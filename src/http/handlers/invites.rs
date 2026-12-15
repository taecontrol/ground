use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{self, Evidence};
use crate::actions::invites::{CreateInvite, RevokeInvite};
use crate::models::Person;

#[derive(Serialize)]
pub struct NewLink {
    url: String,
    expires_at: Timestamp,
}

pub async fn store(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Json<NewLink>> {
    let invite = access::execute(Evidence::of(&person, &session), CreateInvite).await?;
    let origin = laravel::config().app.url.trim_end_matches('/').to_owned();

    Ok(Json(NewLink {
        url: format!("{origin}/invite#{}", invite.token),
        expires_at: invite.expires_at,
    }))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(invite): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), RevokeInvite { invite }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
