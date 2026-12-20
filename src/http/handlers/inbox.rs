use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::time::{Span, today};

use crate::access::{self, Evidence};
use crate::actions::inbox::{Action, ManageRequest, OpenInbox};
use crate::models::Person;

#[laravel::query]
pub struct Selection {
    pub number: Option<i64>,
    pub later: Option<bool>,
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
            later: selection.later.unwrap_or(false),
        },
    )
    .await?;
    Ok(Json(inbox).with_header("cache-control", "private, no-store"))
}

#[laravel::input]
#[validate(authenticated)]
pub struct Seen {
    #[validate(min_value(0))]
    pub revision: i32,
    #[validate(min_value(1))]
    pub person: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Snooze {
    #[validate(min_value(1))]
    pub revision: i32,
    #[validate(min_value(1))]
    pub person: i64,
    #[validate(regex(r"^(now|tomorrow|week|[0-9]{4}-[0-9]{2}-[0-9]{2})$"))]
    pub until: String,
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(seen): Valid<Seen>,
) -> laravel::Result<Response> {
    manage(Evidence::of(&person, &session), number, seen, Action::Save).await
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(input): Valid<Snooze>,
) -> laravel::Result<Response> {
    let day = today();
    let until = match input.until.as_str() {
        "now" => day,
        "tomorrow" => day.saturating_add(Span::new().days(1)),
        "week" => day.saturating_add(Span::new().days(7)),
        value => value
            .parse()
            .ok()
            .filter(|date| *date > day)
            .ok_or_else(|| laravel::abort(422))?,
    };
    let seen = Seen {
        person: input.person,
        revision: input.revision,
    };
    manage(Evidence::of(&person, &session), number, seen, Action::Snooze(until)).await
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(seen): Valid<Seen>,
) -> laravel::Result<Response> {
    if seen.revision == 0 {
        return Err(laravel::abort(422));
    }
    manage(Evidence::of(&person, &session), number, seen, Action::Process).await
}

pub(super) async fn manage(evidence: Evidence, number: i64, seen: Seen, action: Action) -> laravel::Result<Response> {
    let request = ManageRequest {
        number,
        person: seen.person,
        revision: seen.revision,
        action,
    };
    access::execute_on_note(evidence, request).await?;
    Ok(Response::new(StatusCode::NO_CONTENT))
}
