use laravel::cookie::Cookie;
use laravel::prelude::*;

use crate::support::locale::{COOKIE, Locale};

#[laravel::input]
#[validate(anyone)]
pub struct ChosenLocale {
    #[validate(required, one_of("en", "es"))]
    pub locale: String,
}

pub async fn update(Valid(chosen): Valid<ChosenLocale>) -> laravel::Result<Response> {
    let locale = Locale::from_tag(&chosen.locale).or_abort(422)?;

    Ok(Response::new(StatusCode::NO_CONTENT).with_cookie(Cookie::new(COOKIE, locale.as_tag()).forever()))
}
