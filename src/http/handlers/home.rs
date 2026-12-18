use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::OwnStanding;
use crate::actions::spaces::CountSpaces;
use crate::models::Person;

#[laravel::auth::page(home)]
pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let standing = access::execute(Evidence::of(&person, &session), OwnStanding).await?;
    let spaces_to_find = access::execute(Evidence::of(&person, &session), CountSpaces).await?;

    Ok(inertia::render(
        "Home",
        props! {
            is_admin => standing.is_admin,
            alone => standing.alone,
            spaces_to_find => spaces_to_find,
        },
    ))
}
