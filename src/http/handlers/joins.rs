use laravel::auth::Auth;
use laravel::cookie::Cookie;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::validation::invalid;
use webauthn_rs::prelude::RegisterPublicKeyCredential;

use crate::actions::invites::{self, EmailTaken, Redemption, TOKEN_HEADER};
use crate::actions::sessions::{self, SIGNED_IN_COOKIE, Through};
use crate::models::{Community, Person};
use crate::services::Passkeys;

pub async fn create() -> laravel::Result<Page> {
    if !Community::exists().await? {
        laravel::abort!(404);
    }

    Ok(inertia::render("Join", props! {}))
}

pub async fn show(request: Request) -> laravel::Result<Response> {
    invites::pending(request.header(TOKEN_HEADER)).await?.or_abort(404)?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn store(
    auth: Auth<Person>,
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Response> {
    let token = request.header(TOKEN_HEADER).or_abort(404)?;
    let invite = invites::pending(Some(token)).await?.or_abort(404)?;

    let body = request.content().or_abort(400)?;
    let credential: RegisterPublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some((credential, account)) = passkeys.finish_join(&session, &credential).await? else {
        invalid!(passkey => "The passkey was not created.");
    };
    if account.invite_id != invite.id {
        invalid!(passkey => "The passkey was not created.");
    }

    let person = match invites::redeem(token, &account, &credential).await? {
        Redemption::Joined(person) => person,
        Redemption::Gone => laravel::abort!(404),
        Redemption::EmailTaken => return Err(EmailTaken.into()),
        Redemption::PasskeyRefused => invalid!(passkey => "The passkey was not created."),
    };
    if !sessions::start(&auth, &session, &person, Through::NewAccount).await? {
        invalid!(passkey => "The passkey was not created.");
    }
    inertia::flash("welcome", true)?;

    Ok(Response::new(StatusCode::NO_CONTENT).with_cookie(Cookie::new(SIGNED_IN_COOKIE, "1").forever()))
}
