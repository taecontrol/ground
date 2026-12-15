use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};

use crate::models::Person;

#[laravel::auth::page(home)]
pub async fn show(Authenticated(person): Authenticated<Person>) -> Page {
    inertia::render("Home", props! { is_admin => person.is_admin })
}
