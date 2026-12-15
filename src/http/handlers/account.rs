use laravel::auth::{Auth, Authenticated};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::{Leave, OwnStanding};
use crate::actions::sessions::SIGNED_IN_COOKIE;
use crate::models::Person;

pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let standing = access::execute(Evidence::of(&person, &session), OwnStanding).await?;

    Ok(inertia::render("Account", props! { standing => standing }))
}

pub async fn destroy(
    auth: Auth<Person>,
    session: Session,
    Authenticated(person): Authenticated<Person>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), Leave).await?;
    auth.logout().await?;

    Ok(Response::new(StatusCode::NO_CONTENT).without_cookie(SIGNED_IN_COOKIE))
}
