use laravel::auth::Authenticated;
use laravel::inertia::Page;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::Panel;
use crate::actions::trash::{PurgeNote, RestoreNote};
use crate::http::handlers::spaces;
use crate::models::Person;

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::Trash)).await
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((space, number)): Params<(Uuid, i64)>,
) -> laravel::Result<Response> {
    access::execute_on_note(Evidence::of(&person, &session), RestoreNote { space, number }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((space, number)): Params<(Uuid, i64)>,
) -> laravel::Result<Response> {
    access::execute_on_note(Evidence::of(&person, &session), PurgeNote { space, number }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
