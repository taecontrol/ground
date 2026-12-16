use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use webauthn_rs::prelude::RegisterPublicKeyCredential;

use crate::access::{self, Evidence};
use crate::actions::passkeys::{AddPasskey, PasskeyRefused, RemovePasskey, RenamePasskey};
use crate::models::Person;
use crate::services::Passkeys;

#[laravel::input]
#[validate(authenticated)]
pub struct Named {
    #[validate(required, max_length(60), not_regex(r"\p{Cc}"))]
    pub name: String,
}

pub async fn store(
    session: Session,
    passkeys: Inject<Passkeys>,
    Authenticated(person): Authenticated<Person>,
    request: Request,
) -> laravel::Result<Response> {
    let body = request.content().or_abort(400)?;
    let credential: RegisterPublicKeyCredential = serde_json::from_slice(body).ok().or_abort(422)?;
    let Some((credential, addition)) = passkeys.finish_addition(&session, &credential).await? else {
        return Err(PasskeyRefused.into());
    };

    access::execute(Evidence::of(&person, &session), AddPasskey { credential, addition }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(passkey): Params<i64>,
    Valid(named): Valid<Named>,
) -> laravel::Result<Response> {
    let rename = RenamePasskey {
        passkey,
        name: named.name,
    };
    access::execute(Evidence::of(&person, &session), rename).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(passkey): Params<i64>,
) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), RemovePasskey { passkey }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
