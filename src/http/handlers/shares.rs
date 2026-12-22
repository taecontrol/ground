use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::membership::OwnStanding;
use crate::models::Person;

pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let standing = access::execute(Evidence::of(&person, &session), OwnStanding).await?;

    Ok(inertia::render("Share", props! { is_admin => standing.is_admin }))
}
