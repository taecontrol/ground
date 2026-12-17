use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::{Browse, ClaimSpace, UnattendedSpaces};
use crate::models::Person;

pub async fn index(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let unclaimed = access::execute(Evidence::of(&person, &session), UnattendedSpaces).await?;
    let browsing = access::execute(Evidence::of(&person, &session), Browse).await?;

    Ok(inertia::render(
        "Spaces",
        props! { view => "unattended", is_admin => true, browsing => browsing, unclaimed => unclaimed },
    ))
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Response> {
    access::execute_in(Evidence::of(&person, &session), ClaimSpace { space }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
