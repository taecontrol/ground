use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::inbox::{OpenInbox, ProcessRequest};
use crate::models::Person;

#[laravel::query]
pub struct Selection {
    pub number: Option<i64>,
}

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Query(selection): Query<Selection>,
) -> laravel::Result<Response> {
    let inbox = access::execute(
        Evidence::of(&person, &session),
        OpenInbox {
            number: selection.number,
        },
    )
    .await?;
    Ok(Json(inbox).with_header("cache-control", "private, no-store"))
}

#[laravel::input]
#[validate(authenticated)]
pub struct Seen {
    #[validate(min_value(1))]
    pub revision: i32,
    #[validate(min_value(1))]
    pub person: i64,
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(seen): Valid<Seen>,
) -> laravel::Result<Response> {
    let request = ProcessRequest {
        number,
        person: seen.person,
        revision: seen.revision,
    };
    access::execute_on_note(Evidence::of(&person, &session), request).await?;
    Ok(Response::new(StatusCode::NO_CONTENT))
}
