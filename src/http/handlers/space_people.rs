use laravel::auth::Authenticated;
use laravel::inertia::Page;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::{AddPerson, Panel, TakeOff};
use crate::http::handlers::spaces;
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct Added {
    #[validate(required)]
    pub person: i64,
}

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::People)).await
}

pub async fn create(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::Adding)).await
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(added): Valid<Added>,
) -> laravel::Result<Response> {
    let add = AddPerson {
        space,
        person: added.person,
    };
    access::execute_in(Evidence::of(&person, &session), add).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((space, target)): Params<(Uuid, i64)>,
) -> laravel::Result<Response> {
    let take_off = TakeOff {
        space,
        person: Some(target),
    };
    access::execute_in(Evidence::of(&person, &session), take_off).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
