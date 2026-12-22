use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;
use laravel::time::civil::Date;

use crate::access::{self, Evidence};
use crate::actions::search::{FindNotes, Preview};
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct Search {
    #[validate(max_length(200))]
    pub q: Option<String>,
    pub space: Option<Uuid>,
    #[validate(max_length(60), not_regex(r"\p{Cc}"))]
    pub tag: Option<String>,
    #[validate(max_length(12))]
    pub state: Option<String>,
    pub assignee: Option<i64>,
    pub from: Option<Date>,
    pub to: Option<Date>,
    #[validate(max_length(2048), not_regex(r"\p{Cc}"))]
    pub reference: Option<String>,
}

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Valid(input): Valid<Search>,
) -> laravel::Result<Response> {
    let search = FindNotes {
        meaning: None,
        query: input.q.unwrap_or_default(),
        space: input.space,
        tag: input.tag,
        state: input.state,
        assignee: input.assignee,
        from: input.from,
        to: input.to,
        reference: input.reference,
    };
    let found = search.run(Evidence::of(&person, &session)).await?;

    Ok(Json(found).with_header("cache-control", "private, no-store"))
}

pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
) -> laravel::Result<Response> {
    let preview = access::execute_on_note(Evidence::of(&person, &session), Preview { number }).await?;

    Ok(Json(preview).with_header("cache-control", "private, no-store"))
}
