use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::work::{ListWork, OpenWork};
use crate::models::Person;

pub async fn index(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let (is_admin, work) = access::execute(Evidence::of(&person, &session), OpenWork).await?;
    Ok(inertia::render("Work", props! { is_admin => is_admin, work => work }))
}

pub async fn cards(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Response> {
    let work = access::execute(Evidence::of(&person, &session), ListWork).await?;
    Ok(Json(work).with_header("cache-control", "private, no-store"))
}
