use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::notes::LeaveNote;
use crate::models::Person;

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((number, opening)): Params<(i64, Uuid)>,
) -> laravel::Result<Response> {
    access::execute_on_note(Evidence::of(&person, &session), LeaveNote { number, opening }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
