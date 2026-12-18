use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::notes::{ListVersions, ShowVersion};
use crate::models::Person;

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
) -> laravel::Result<Response> {
    let history = access::execute_on_note(Evidence::of(&person, &session), ListVersions { number }).await?;

    Ok(Json(history).with_header("cache-control", "private, no-store"))
}

pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((number, version)): Params<(i64, i32)>,
) -> laravel::Result<Response> {
    let version = access::execute_on_note(Evidence::of(&person, &session), ShowVersion { number, version }).await?;

    Ok(Json(version).with_header("cache-control", "private, no-store"))
}
