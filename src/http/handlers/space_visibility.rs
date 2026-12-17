use laravel::auth::Authenticated;
use laravel::inertia::Page;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::{CloseSpace, Closed, OpenSpace, Panel};
use crate::http::handlers::spaces;
use crate::models::{Person, Visibility};

#[laravel::input]
#[validate(authenticated)]
pub struct Switched {
    #[validate(one_of([Visibility::Open, Visibility::MembersOnly]))]
    pub visibility: Visibility,
}

pub async fn open(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::Opening)).await
}

pub async fn close(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    spaces::page(&session, &person, space, Some(Panel::Closing)).await
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(switched): Valid<Switched>,
) -> laravel::Result<Json<Closed>> {
    let evidence = Evidence::of(&person, &session);
    let closed = match switched.visibility {
        Visibility::Open => {
            access::execute_in(evidence, OpenSpace { space }).await?;
            Closed { still_visible: true }
        }
        Visibility::MembersOnly => access::execute_in(evidence, CloseSpace { space }).await?,
    };

    Ok(Json(closed))
}
