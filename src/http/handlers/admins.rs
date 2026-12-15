use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::{GrantAdmin, RevokeAdmin};
use crate::models::Person;

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(target): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), GrantAdmin { person: target }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(target): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), RevokeAdmin { person: target }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
