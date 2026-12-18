use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::states::SaveState;
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct StateInput {
    pub change: serde_json::Value,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(input): Valid<StateInput>,
) -> laravel::Result<Response> {
    let save = SaveState {
        space,
        change: serde_json::from_value(input.change).map_err(|_| laravel::abort(422))?,
    };
    let saved = access::execute_in(Evidence::of(&person, &session), save).await?;
    Ok(Json(saved).with_header("cache-control", "private, no-store"))
}
