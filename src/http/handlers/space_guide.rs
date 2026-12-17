use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::{ClearGuide, SetGuide};
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct Guide {
    #[validate(min_value(1))]
    pub note: i64,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(guide): Valid<Guide>,
) -> laravel::Result<Response> {
    access::execute_in(
        Evidence::of(&person, &session),
        SetGuide {
            space,
            note: guide.note,
        },
    )
    .await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((space, note)): Params<(Uuid, i64)>,
) -> laravel::Result<Response> {
    access::execute_in(Evidence::of(&person, &session), ClearGuide { space, note }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
