use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::session::Session;
use webauthn_rs::prelude::CreationChallengeResponse;

use crate::actions::pairing::{self, TOKEN_HEADER};
use crate::actions::passkeys;
use crate::services::{Pairing, Passkeys};

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Json<CreationChallengeResponse>> {
    let opened = pairing::pending(request.header(TOKEN_HEADER)).await?.or_abort(404)?;
    let key = format!("pairing-passkeys:{}:{}", opened.link.id, request.ip_network());
    rate_limit::attempt(&key, Limit::per_minute(10)).await??;

    let owner = passkeys::owner(&opened.owner).await?;
    let pairing = Pairing {
        link_id: opened.link.id,
    };

    Ok(Json(passkeys.begin_pairing(&session, &owner, &pairing).await?))
}
