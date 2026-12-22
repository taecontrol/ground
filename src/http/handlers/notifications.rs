use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::validation::ValidRequest;

use crate::access::{self, Evidence, Refusal};
use crate::actions::notifications::{TurnOff, TurnOn, sender_holding};
use crate::actions::sessions;
use crate::models::Person;
use crate::services::push::Destination;
use crate::support::locale::Locale;

#[laravel::input]
#[validate(authenticated)]
pub struct Device {
    #[validate(required, max_length(2048))]
    pub endpoint: String,
    #[validate(required, max_length(100))]
    pub device_key: String,
    #[validate(required, max_length(100))]
    pub device_secret: String,
    #[validate(required, max_length(100))]
    pub sender_key: String,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    input: ValidRequest<Device>,
) -> laravel::Result<StatusCode> {
    let (device, request) = input.into_parts();
    let destination = Destination::new(device.endpoint, device.device_key, device.device_secret).or_abort(422)?;
    if sender_holding(&device.sender_key)?.is_none() {
        laravel::abort!(422);
    }
    let turn_on = TurnOn {
        destination,
        sender_key: device.sender_key,
        started_at: sessions::started_at(&session).ok_or(Refusal::SignedOut)?,
        locale: Locale::of(&request),
    };
    access::execute(Evidence::of(&person, &session), turn_on).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn destroy(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<StatusCode> {
    access::execute(Evidence::of(&person, &session), TurnOff).await?;

    Ok(StatusCode::NO_CONTENT)
}
