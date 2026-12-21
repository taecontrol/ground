use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::inbox::OpenHome;
use crate::models::Person;

#[laravel::auth::page(home)]
pub async fn show(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let home = access::execute(Evidence::of(&person, &session), OpenHome).await?;

    Ok(inertia::render(
        "Home",
        props! {
            is_admin => home.is_admin,
            alone => home.alone,
            inbox => home.inbox,
        },
    ))
}
