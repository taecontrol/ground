use laravel::auth::Auth;
use laravel::cookie::Cookie;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use serde::Serialize;
use webauthn_rs::prelude::RegisterPublicKeyCredential;

use crate::actions::pairing::{self, Redemption, TOKEN_HEADER};
use crate::actions::passkeys::PasskeyRefused;
use crate::actions::sessions::{self, SIGNED_IN_COOKIE, Through};
use crate::models::{Community, Person};
use crate::services::Passkeys;

#[derive(Serialize)]
pub struct Waiting {
    passkey: String,
    name: String,
    email: String,
}

pub async fn create() -> laravel::Result<Page> {
    if !Community::exists().await? {
        laravel::abort!(404);
    }

    Ok(inertia::render("Pair", props! {}))
}

pub async fn show(request: Request) -> laravel::Result<Json<Waiting>> {
    let opened = pairing::pending(request.header(TOKEN_HEADER)).await?.or_abort(404)?;

    Ok(Json(Waiting {
        passkey: opened.link.name,
        name: opened.owner.name().to_owned(),
        email: opened.owner.email,
    }))
}

pub async fn store(
    auth: Auth<Person>,
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Response> {
    let token = request.header(TOKEN_HEADER).or_abort(404)?;
    let opened = pairing::pending(Some(token)).await?.or_abort(404)?;

    let body = request.content().or_abort(400)?;
    let credential: RegisterPublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some((credential, pairing)) = passkeys.finish_pairing(&session, &credential).await? else {
        return Err(PasskeyRefused.into());
    };
    if pairing.link_id != opened.link.id {
        return Err(PasskeyRefused.into());
    }

    let Redemption::Paired { person, passkey } = pairing::redeem(token, &pairing, &credential).await? else {
        laravel::abort!(404);
    };
    if !sessions::start(&auth, &session, &person, Through::NewPasskey(passkey)).await? {
        laravel::abort!(404);
    }

    Ok(Response::new(StatusCode::NO_CONTENT).with_cookie(Cookie::new(SIGNED_IN_COOKIE, "1").forever()))
}
