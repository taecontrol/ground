use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::RequestChallengeResponse;

use crate::access::{self, Evidence};
use crate::actions::confirmations::OwnCredentials;
use crate::models::Person;
use crate::services::Passkeys;

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    Authenticated(person): Authenticated<Person>,
) -> laravel::Result<Json<RequestChallengeResponse>> {
    let owner = access::execute(Evidence::of(&person, &session), OwnCredentials).await?;

    Ok(Json(passkeys.begin_confirmation(&session, &owner.credentials).await?))
}
