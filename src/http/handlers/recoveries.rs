use laravel::auth::Auth;
use laravel::cookie::Cookie;
use laravel::inertia::{self, props};
use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::RegisterPublicKeyCredential;

use crate::actions::passkeys::PasskeyRefused;
use crate::actions::recovery::{self, COOKIE, Completion};
use crate::actions::sessions::{self, SIGNED_IN_COOKIE, Through};
use crate::http::handlers::communities;
use crate::models::{Community, Person};
use crate::services::Passkeys;

pub async fn create(request: Request) -> laravel::Result<Response> {
    if !Community::exists().await? {
        return Ok(redirect!(communities::create).into_response());
    }
    let status = recovery::status(request.cookie(COOKIE).as_deref()).await?;

    Ok(inertia::render("Recover", props! { status => status }).into_response())
}

pub async fn store(
    auth: Auth<Person>,
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Response> {
    if !Community::exists().await? {
        laravel::abort!(404);
    }

    let secret = request.cookie(COOKIE).or_abort(404)?;
    let (grant, person) = recovery::approved_grant(Some(&secret)).await?.or_abort(404)?;

    let body = request.content().or_abort(400)?;
    let credential: RegisterPublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some((credential, account)) = passkeys.finish_recovery(&session, &credential).await? else {
        return Err(PasskeyRefused.into());
    };
    if account.grant_id != grant.id || account.person_id != person.member_id {
        return Err(PasskeyRefused.into());
    }

    let Completion::Recovered { person, passkey } = recovery::complete(Some(&secret), &account, &credential).await?
    else {
        laravel::abort!(404);
    };
    if !sessions::start(&auth, &session, &person, Through::Recovered(passkey)).await? {
        laravel::abort!(404);
    }

    Ok(Response::new(StatusCode::NO_CONTENT)
        .with_cookie(Cookie::new(SIGNED_IN_COOKIE, "1").forever())
        .without_cookie(COOKIE))
}
