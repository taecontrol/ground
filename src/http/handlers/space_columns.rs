use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::states::ReorderColumns;
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct Columns {
    pub seen: Vec<i32>,
    pub order: Vec<i32>,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(input): Valid<Columns>,
) -> laravel::Result<Response> {
    let reorder = ReorderColumns {
        space,
        seen: input.seen,
        order: input.order,
    };
    access::execute_in(Evidence::of(&person, &session), reorder).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
