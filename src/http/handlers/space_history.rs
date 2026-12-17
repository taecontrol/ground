use laravel::auth::Authenticated;
use laravel::inertia::Page;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::actions::spaces::Panel;
use crate::http::handlers::spaces;
use crate::models::Person;

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::History)).await
}
