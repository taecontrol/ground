use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::CreationChallengeResponse;

use crate::access::{self, Evidence};
use crate::actions::passkeys::BeginAddition;
use crate::http::handlers::passkeys::Named;
use crate::models::Person;
use crate::services::Passkeys;

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    Authenticated(person): Authenticated<Person>,
    Valid(named): Valid<Named>,
) -> laravel::Result<Json<CreationChallengeResponse>> {
    let (owner, addition) =
        access::execute(Evidence::of(&person, &session), BeginAddition { name: named.name }).await?;

    Ok(Json(passkeys.begin_addition(&session, &owner, &addition).await?))
}
