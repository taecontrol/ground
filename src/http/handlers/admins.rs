use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::SetAdmin;
use crate::models::Person;

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(target): Params<i64>,
) -> laravel::Result<Response> {
    let grant = SetAdmin {
        person: target,
        is_admin: true,
    };
    access::execute(Evidence::of(&person, &session), grant).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(target): Params<i64>,
) -> laravel::Result<Response> {
    let revoke = SetAdmin {
        person: target,
        is_admin: false,
    };
    access::execute(Evidence::of(&person, &session), revoke).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
