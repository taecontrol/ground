use laravel::auth::Authenticated;
use laravel::db;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::notes::cards::UpdateCard;
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct Edit {
    pub request: Uuid,
    #[validate(min_value(0))]
    pub seen_card: i32,
    pub change: serde_json::Value,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(input): Valid<Edit>,
) -> laravel::Result<Response> {
    let edit = UpdateCard {
        number,
        request: input.request,
        seen_card: input.seen_card,
        change: serde_json::from_value(input.change).map_err(|_| laravel::abort(422))?,
    };
    let answer = match access::execute_on_note(Evidence::of(&person, &session), edit).await {
        Err(error) if reference_in_use(&error) => {
            return Ok(Json(serde_json::json!({"reference_in_use":true}))
                .with_status(StatusCode::CONFLICT)
                .with_header("cache-control", "private, no-store"));
        }
        result => result?,
    };
    let status = if answer.conflict.is_some() {
        StatusCode::CONFLICT
    } else {
        StatusCode::OK
    };
    Ok(Json(answer)
        .with_status(status)
        .with_header("cache-control", "private, no-store"))
}

fn reference_in_use(error: &laravel::Error) -> bool {
    let Some(db::DatabaseError::Database(detail)) = error.downcast_ref::<db::DatabaseError>() else {
        return false;
    };
    detail.constraint.as_deref() == Some("notes_space_external_reference_unique")
}
