use laravel::auth::{Auth, Authenticated};
use laravel::cookie::Cookie;
use laravel::inertia::{self, props};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::session::Session;
use laravel::validation::invalid;
use webauthn_rs::prelude::{PublicKeyCredential, Url};

use crate::actions::sessions::{self, SIGNED_IN_COOKIE, Through};
use crate::http::handlers::communities;
use crate::models::{Community, Person};
use crate::services::Passkeys;

#[laravel::auth::page(login)]
pub async fn create(session: Session, request: Request) -> laravel::Result<Response> {
    if !Community::exists().await? {
        return Ok(redirect!(communities::create).into_response());
    }
    let ended = request.cookie(SIGNED_IN_COOKIE).is_some();
    let resume = session
        .get::<String>("url.intended")
        .and_then(|url| Url::parse(&url).ok())
        .filter(|url| url.path().starts_with('/') && !url.path().starts_with("//"))
        .map(|url| match url.query() {
            Some(query) => format!("{}?{query}", url.path()),
            None => url.path().to_owned(),
        })
        .unwrap_or_else(|| "/".into());

    Ok(inertia::render("SignIn", props! { ended => ended, resume => resume })
        .clear_history()
        .into_response()
        .without_cookie(SIGNED_IN_COOKIE))
}

pub async fn store(
    auth: Auth<Person>,
    session: Session,
    passkeys: Inject<Passkeys>,
    request: Request,
) -> laravel::Result<Response> {
    let key = format!("sign-in:{}", request.ip_network());
    let limit = Limit::per_minute(10);
    rate_limit::check(&key, limit).await??;
    if !Community::exists().await? {
        laravel::abort!(404);
    }

    let body = request.content().or_abort(400)?;
    let credential: PublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some((person, used)) = passkeys.finish_sign_in(&session, &credential).await? else {
        rate_limit::hit(&key, limit).await?;
        invalid!(passkey => "Sign-in did not work.");
    };
    if !sessions::start(&auth, &session, &person, Through::Passkey(&used)).await? {
        rate_limit::hit(&key, limit).await?;
        invalid!(passkey => "Sign-in did not work.");
    }
    session.forget("url.intended");
    rate_limit::clear(&key).await?;

    Ok(signed_in())
}

pub(super) fn signed_in() -> Response {
    Response::new(StatusCode::NO_CONTENT).with_cookie(Cookie::new(SIGNED_IN_COOKIE, "1").forever())
}

pub async fn destroy(
    auth: Auth<Person>,
    session: Session,
    Authenticated(person): Authenticated<Person>,
) -> laravel::Result<Response> {
    sessions::end(&auth, &session, &person).await?;
    inertia::flash("signedOut", true)?;

    Ok(redirect!(create).without_cookie(SIGNED_IN_COOKIE).into_response())
}
