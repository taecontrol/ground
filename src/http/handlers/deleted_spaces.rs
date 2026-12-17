use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::{DeletedSpaces, PurgeSpace, RestoreSpace};
use crate::models::Person;

pub async fn index(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let trash = access::execute(Evidence::of(&person, &session), DeletedSpaces).await?;

    Ok(inertia::render(
        "Spaces",
        props! { view => "deleted", is_admin => trash.is_admin, trash => trash.spaces },
    ))
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Response> {
    access::execute_in(Evidence::of(&person, &session), RestoreSpace { space }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Response> {
    access::execute_in(Evidence::of(&person, &session), PurgeSpace { space }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
