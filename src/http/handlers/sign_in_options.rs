use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::RequestChallengeResponse;

use crate::models::Community;
use crate::services::Passkeys;

pub async fn store(session: Session, passkeys: Inject<Passkeys>) -> laravel::Result<Json<RequestChallengeResponse>> {
    if !Community::exists().await? {
        laravel::abort!(404);
    }

    Ok(Json(passkeys.begin_sign_in(&session).await?))
}
