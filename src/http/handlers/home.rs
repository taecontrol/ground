use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::OwnStanding;
use crate::actions::spaces::Browse;
use crate::models::Person;

#[laravel::auth::page(home)]
pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let standing = access::execute(Evidence::of(&person, &session), OwnStanding).await?;
    let browsing = access::execute(Evidence::of(&person, &session), Browse).await?;

    Ok(inertia::render(
        "Home",
        props! {
            is_admin => standing.is_admin,
            alone => standing.alone,
            spaces_to_find => browsing.spaces.len(),
        },
    ))
}
