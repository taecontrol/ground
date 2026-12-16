use laravel::prelude::*;
use laravel::session::Session;
use laravel::validation::ValidRequest;
use webauthn_rs::prelude::CreationChallengeResponse;

use crate::actions::setup::{self, COOKIE};
use crate::services::{Passkeys, SetupAccount};

#[laravel::input]
#[validate(anyone)]
pub struct NewAccount {
    #[validate(required, max_length(80))]
    pub community: String,
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(required, email, max_length(254))]
    pub email: String,
}

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    input: ValidRequest<NewAccount>,
) -> laravel::Result<Json<CreationChallengeResponse>> {
    let (account, request) = input.into_parts();
    let grant = setup::approved_grant(request.cookie(COOKIE).as_deref())
        .await?
        .or_abort(404)?;

    let user_handle = grant.webauthn_user_handle.or_abort(404)?;

    let account = SetupAccount {
        grant_id: grant.id,
        community: account.community,
        name: account.name,
        email: account.email,
        user_handle,
    };

    Ok(Json(passkeys.begin_setup(&session, &account).await?))
}
