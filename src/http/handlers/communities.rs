use laravel::auth::{Auth, Authenticated};
use laravel::cookie::Cookie;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::validation::invalid;
use webauthn_rs::prelude::RegisterPublicKeyCredential;

use crate::actions::{self, sessions};
use crate::models::{Community, Person};
use crate::services::Passkeys;

pub async fn create(request: Request) -> laravel::Result<Page> {
    if Community::exists().await? {
        laravel::abort!(404);
    }
    let status = actions::setup::status(request.cookie(actions::setup::COOKIE).as_deref()).await?;

    Ok(inertia::render("Setup", props! { status => status }))
}

pub async fn store(
    auth: Auth<Person>,
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Response> {
    let body = request.content().or_abort(400)?;
    let credential: RegisterPublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some((credential, account)) = passkeys.finish_setup(&session, &credential).await? else {
        invalid!(passkey => "The passkey was not created.");
    };
    let secret = request.cookie(actions::setup::COOKIE);
    let Some(person) = actions::setup::complete(secret.as_deref(), &account, &credential).await? else {
        invalid!(passkey => "The passkey was not created.");
    };

    sessions::start(&auth, &session, &person).await?;
    inertia::flash("welcome", true)?;

    Ok(Response::new(StatusCode::NO_CONTENT)
        .with_cookie(Cookie::new(sessions::SIGNED_IN_COOKIE, "1").forever())
        .without_cookie(actions::setup::COOKIE))
}

pub async fn show(Authenticated(_person): Authenticated<Person>) -> Page {
    inertia::render("About", props! {})
}
