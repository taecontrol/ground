use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use super::inbox::{Seen, manage};
use crate::access::Evidence;
use crate::actions::{attention::Answer, inbox::Action};
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct ResponseText {
    #[validate(min_value(1))]
    pub person: i64,
    #[validate(min_value(1))]
    pub revision: i32,
    #[validate(min_value(1))]
    pub text_version: i64,
    #[validate(min_value(0))]
    pub card_version: i64,
    pub proposal: Option<String>,
    pub reply: String,
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(input): Valid<ResponseText>,
) -> laravel::Result<Response> {
    let answer = Answer::new(input.reply, input.proposal, input.text_version, input.card_version)
        .map_err(|_| laravel::abort(422))?;
    let seen = Seen {
        person: input.person,
        revision: input.revision,
    };
    manage(Evidence::of(&person, &session), number, seen, Action::Reply(answer)).await
}
