use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::RequestChallengeResponse;

use crate::services::Passkeys;

pub async fn store(session: Session, passkeys: Inject<Passkeys>) -> laravel::Result<Json<RequestChallengeResponse>> {
    Ok(Json(passkeys.begin_sign_in(&session).await?))
}
