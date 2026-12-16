use laravel::auth::{Auth, Authenticated};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::{Leave, OwnStanding};
use crate::actions::passkeys::OwnKeyring;
use crate::actions::security_history::OwnSecurityHistory;
use crate::actions::sessions::SIGNED_IN_COOKIE;
use crate::models::Person;

pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let standing = access::execute(Evidence::of(&person, &session), OwnStanding).await?;
    let keyring = access::execute(Evidence::of(&person, &session), OwnKeyring).await?;
    let history = access::execute(Evidence::of(&person, &session), OwnSecurityHistory).await?;

    Ok(inertia::render(
        "Account",
        props! {
            standing => standing,
            passkeys => keyring.passkeys,
            link => keyring.link,
            history => history,
        },
    ))
}

pub async fn destroy(
    auth: Auth<Person>,
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(leaving): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), Leave { person: leaving }).await?;
    auth.logout().await?;

    Ok(Response::new(StatusCode::NO_CONTENT).without_cookie(SIGNED_IN_COOKIE))
}
