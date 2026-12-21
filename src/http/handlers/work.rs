use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::OwnStanding;
use crate::actions::work::{ListWork, OpenWork};
use crate::models::Person;

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    request: Request,
) -> laravel::Result<Page> {
    let evidence = Evidence::of(&person, &session);
    let partial = request.header("x-inertia-partial-component") == Some("Work")
        && request.header("x-inertia-partial-data").is_some();
    let prefetch = [request.header("purpose"), request.header("sec-purpose")]
        .into_iter()
        .flatten()
        .any(|value| value.to_ascii_lowercase().contains("prefetch"));
    if partial || prefetch {
        let standing = access::execute(evidence, OwnStanding).await?;
        return Ok(inertia::render("Work", props! { is_admin => standing.is_admin })
            .with_header("cache-control", "private, no-store"));
    }
    let (is_admin, work) = access::execute(evidence, OpenWork).await?;
    Ok(inertia::render("Work", props! { is_admin => is_admin })
        .flash("work", work)
        .with_header("cache-control", "private, no-store"))
}

pub async fn cards(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Response> {
    let work = access::execute(Evidence::of(&person, &session), ListWork).await?;
    Ok(Json(work).with_header("cache-control", "private, no-store"))
}
