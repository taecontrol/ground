use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::session::Session;
use laravel::str::Uuid;
use webauthn_rs::prelude::CreationChallengeResponse;

use crate::actions::invites::{self, EmailTaken, TOKEN_HEADER};
use crate::services::{JoinAccount, Passkeys};

#[laravel::input]
#[validate(anyone)]
pub struct NewPerson {
    #[validate(required, max_length(120))]
    pub name: String,
    #[validate(required, email, max_length(254))]
    pub email: String,
}

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Json<CreationChallengeResponse>> {
    let invite = invites::pending(request.header(TOKEN_HEADER)).await?.or_abort(404)?;
    let key = format!("invite-accounts:{}:{}", invite.id, request.ip_network());
    rate_limit::attempt(&key, Limit::per_minute(10)).await??;

    let person: NewPerson = request.validate().await?;
    if invites::email_is_taken(&person.email).await? {
        return Err(EmailTaken.into());
    }

    let account = JoinAccount {
        invite_id: invite.id,
        name: person.name,
        email: person.email,
        user_handle: Uuid::new_v4(),
    };

    Ok(Json(passkeys.begin_join(&session, &account).await?))
}
