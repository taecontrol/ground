use crate::access::{self, Evidence};
use crate::actions::webhooks::{Register, Remove};
use crate::models::Person;
use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

#[laravel::input]
#[validate(authenticated)]
pub struct Destination {
    #[validate(required, max_length(2048))]
    pub url: String,
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(member): Params<i64>,
    Valid(input): Valid<Destination>,
) -> laravel::Result<Response> {
    let result = access::execute(Evidence::of(&person, &session), Register { member, url: input.url }).await?;
    Ok(Json(result).with_header("cache-control", "private, no-store"))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((member, id)): Params<(i64, Uuid)>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), Remove { member, id }).await?;
    Ok(Response::new(StatusCode::NO_CONTENT))
}
