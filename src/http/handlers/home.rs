use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::inbox::OpenHome;
use crate::actions::membership::OwnStanding;
use crate::models::Person;

#[laravel::auth::page(home)]
pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    request: Request,
) -> laravel::Result<Page> {
    let evidence = Evidence::of(&person, &session);
    let partial = request.header("x-inertia-partial-component") == Some("Home")
        && request.header("x-inertia-partial-data").is_some();
    let prefetch = [request.header("purpose"), request.header("sec-purpose")]
        .into_iter()
        .flatten()
        .any(|value| value.to_ascii_lowercase().contains("prefetch"));
    if partial || prefetch {
        let standing = access::execute(evidence, OwnStanding).await?;
        return Ok(inertia::render(
            "Home",
            props! {
                is_admin => standing.is_admin,
                alone => standing.alone,
            },
        )
        .with_header("cache-control", "private, no-store"));
    }
    let home = access::execute(evidence, OpenHome).await?;

    Ok(inertia::render(
        "Home",
        props! {
            is_admin => home.is_admin,
            alone => home.alone,
        },
    )
    .flash("inbox", home.inbox)
    .with_header("cache-control", "private, no-store"))
}
