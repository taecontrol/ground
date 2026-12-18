use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;
use serde::Serialize;

use crate::access::{self, Evidence};
use crate::actions::notes::{self, ListNotes};
use crate::actions::spaces::{Browse, ChangeSpace, CreateSpace, DeleteSpace, Panel, ShowSpace};
use crate::models::{Person, Visibility};

#[laravel::input]
#[validate(authenticated)]
pub struct NewSpace {
    #[validate(required, max_length(80), not_regex(r"\p{Cc}"))]
    pub name: String,
    #[validate(max_length(160), not_regex(r"\p{Cc}"))]
    pub purpose: Option<String>,
    #[validate(one_of([Visibility::Open, Visibility::MembersOnly]))]
    pub visibility: Visibility,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Described {
    #[validate(required, max_length(80), not_regex(r"\p{Cc}"))]
    pub name: String,
    #[validate(max_length(160), not_regex(r"\p{Cc}"))]
    pub purpose: Option<String>,
}

#[derive(Serialize)]
pub struct Created {
    id: Uuid,
}

pub async fn index(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let browsing = access::execute(Evidence::of(&person, &session), Browse).await?;

    Ok(inertia::render(
        "Spaces",
        props! { view => "browse", is_admin => browsing.is_admin, browsing => browsing },
    ))
}

pub async fn create(session: Session, Authenticated(person): Authenticated<Person>) -> laravel::Result<Page> {
    let browsing = access::execute(Evidence::of(&person, &session), Browse).await?;

    Ok(inertia::render(
        "Spaces",
        props! { view => "new", is_admin => browsing.is_admin, browsing => browsing },
    ))
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Valid(input): Valid<NewSpace>,
) -> laravel::Result<Json<Created>> {
    let create = CreateSpace {
        name: input.name,
        purpose: input.purpose,
        visibility: input.visibility,
    };
    let id = access::execute(Evidence::of(&person, &session), create).await?;

    Ok(Json(Created { id }))
}

pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    page(&session, &person, space, None).await
}

pub async fn edit(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Page> {
    page(&session, &person, space, Some(Panel::Settings)).await
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(input): Valid<Described>,
) -> laravel::Result<Response> {
    let change = ChangeSpace {
        space,
        name: input.name,
        purpose: input.purpose,
    };
    access::execute_in(Evidence::of(&person, &session), change).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
) -> laravel::Result<Response> {
    access::execute_in(Evidence::of(&person, &session), DeleteSpace { space }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn page(session: &Session, person: &Person, space: Uuid, panel: Option<Panel>) -> laravel::Result<Page> {
    render(session, person, space, panel, None).await
}

pub async fn render(
    session: &Session,
    person: &Person,
    space: Uuid,
    panel: Option<Panel>,
    note: Option<notes::Shown>,
) -> laravel::Result<Page> {
    let listed = access::execute_in(Evidence::of(person, session), ListNotes { space }).await?;
    let shown = access::execute_in(Evidence::of(person, session), ShowSpace { space, panel }).await?;

    Ok(inertia::render(
        "Space",
        props! { is_admin => shown.is_admin, space => shown, panel => panel, notes => listed, note => note },
    ))
}
