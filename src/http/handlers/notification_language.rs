use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::notifications::WriteIn;
use crate::models::Person;
use crate::support::locale::Locale;

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    request: Request,
) -> laravel::Result<StatusCode> {
    let locale = Locale::of(&request);
    access::execute(Evidence::of(&person, &session), WriteIn { locale }).await?;

    Ok(StatusCode::NO_CONTENT)
}
