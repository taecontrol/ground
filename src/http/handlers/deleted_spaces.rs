use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::{DeletedSpaces, FindDeleted, Panel, PurgeSpace, RestoreSpace};
use crate::http::handlers::spaces;
use crate::models::Person;

pub async fn index(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let (browsing, trash) = access::execute(Evidence::of(&person, &session), DeletedSpaces).await?;

    Ok(inertia::render(
        "Spaces",
        props! { view => "deleted", is_admin => browsing.is_admin, browsing => browsing, trash => trash },
    ))
}

pub async fn create(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::Deleting)).await
}

pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    access::execute_in(Evidence::of(&person, &session), FindDeleted { space }).await?;
    let (browsing, trash) = access::execute(Evidence::of(&person, &session), DeletedSpaces).await?;

    Ok(inertia::render(
        "Spaces",
        props! {
            view => "deleted",
            is_admin => browsing.is_admin,
            browsing => browsing,
            trash => trash,
            purging => space,
        },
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
