use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::validation::invalid;
use webauthn_rs::prelude::PublicKeyCredential;

use crate::access::{self, Evidence};
use crate::actions::confirmations::{self, Confirm};
use crate::models::Person;
use crate::services::Passkeys;

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    Authenticated(person): Authenticated<Person>,
    request: Request,
) -> laravel::Result<Response> {
    let body = request.content().or_abort(400)?;
    let credential: PublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some(result) = passkeys.finish_confirmation(&session, &credential).await? else {
        invalid!(passkey => "The passkey did not confirm.");
    };

    let confirmation = access::execute(Evidence::of(&person, &session), Confirm { result }).await?;
    confirmations::hold(&session, confirmation);

    Ok(Response::new(StatusCode::NO_CONTENT))
}
