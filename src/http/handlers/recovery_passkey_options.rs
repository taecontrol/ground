use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::CreationChallengeResponse;

use crate::actions::recovery::{self, COOKIE};
use crate::services::{Passkeys, RecoveryAccount};

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Json<CreationChallengeResponse>> {
    let (grant, person) = recovery::approved_grant(request.cookie(COOKIE).as_deref())
        .await?
        .filter(|(grant, _)| grant.reference.as_deref() == request.header("x-ground-reference"))
        .or_abort(404)?;

    let account = RecoveryAccount {
        grant_id: grant.id,
        person_id: person.member_id,
        user_handle: person.webauthn_user_handle,
        email: person.email.clone(),
        name: person.name().to_owned(),
    };

    Ok(Json(passkeys.begin_recovery(&session, &account).await?))
}
