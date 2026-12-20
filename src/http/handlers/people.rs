use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::catalog;
use crate::actions::membership::{Directory, RemovePerson};
use crate::models::Person;

pub async fn index(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let listing = access::execute(Evidence::of(&person, &session), Directory).await?;

    Ok(inertia::render(
        "People",
        props! { listing, agent_setup => catalog::agent_setup() },
    ))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(target): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), RemovePerson { person: target }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
