use laravel::auth::{Auth, Authenticated};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::validation::invalid;
use webauthn_rs::prelude::RegisterPublicKeyCredential;

use crate::access::{self, Evidence};
use crate::actions;
use crate::actions::membership::OwnStanding;
use crate::actions::sessions::{self, Through};
use crate::models::Person;
use crate::services::{Passkeys, embeddings::Embeddings};

pub async fn create(request: Request) -> laravel::Result<Page> {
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

    if !sessions::start(&auth, &session, &person, Through::NewAccount).await? {
        invalid!(passkey => "The passkey was not created.");
    }
    inertia::flash("welcome", true)?;

    Ok(super::sessions::signed_in().without_cookie(actions::setup::COOKIE))
}

pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let standing = access::execute(Evidence::of(&person, &session), OwnStanding).await?;

    let search_provider = Embeddings::index_key().map(|_| {
        laravel::config()
            .section::<crate::config::embeddings::EmbeddingSettings>()
            .provider
            .clone()
    });
    Ok(inertia::render(
        "About",
        props! { is_admin => standing.is_admin, search_provider => search_provider },
    ))
}
