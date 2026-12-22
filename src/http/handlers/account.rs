use laravel::auth::{Auth, Authenticated};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::account::OwnSecurity;
use crate::actions::membership::{Leave, OwnStanding};
use crate::actions::notifications::OwnNotifications;
use crate::actions::sessions::SIGNED_IN_COOKIE;
use crate::models::Person;

pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let evidence = Evidence::of(&person, &session);
    let security = access::execute(evidence.clone(), OwnSecurity).await?;
    let own = evidence.clone();

    Ok(inertia::render(
        "Account",
        props! {
            standing => inertia::lazy(async move || access::execute(evidence, OwnStanding).await),
            notifications => inertia::lazy(async move || access::execute(own, OwnNotifications).await),
            passkeys => security.passkeys,
            webhook => security.webhook,
            link => security.link,
            history => security.history,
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
