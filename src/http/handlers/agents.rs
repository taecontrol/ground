use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;
use serde::Serialize;

use crate::access::{self, Evidence};
use crate::actions::agents::{ChangeAgent, CreateAgent, Edit, SetGrant};
use crate::models::{Access, Person};

#[laravel::input]
#[validate(authenticated)]
pub struct Named {
    #[validate(
        required,
        max_length(120),
        not_regex(r"^[\p{Z}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}]*$|[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]")
    )]
    pub name: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Level {
    #[validate(one_of([Access::Read,Access::Write]))]
    pub access: Access,
}

#[derive(Serialize)]
pub struct Created {
    id: i64,
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Valid(input): Valid<Named>,
) -> laravel::Result<Json<Created>> {
    let id = access::execute(Evidence::of(&person, &session), CreateAgent { name: input.name }).await?;
    Ok(Json(Created { id }))
}

async fn change(session: Session, person: Person, id: i64, edit: Edit) -> laravel::Result<Response> {
    access::execute(Evidence::of(&person, &session), ChangeAgent { id, edit }).await?;
    Ok(Response::new(StatusCode::NO_CONTENT))
}

async fn set(
    session: Session,
    person: Person,
    (space, agent): (Uuid, i64),
    access: Option<Access>,
) -> laravel::Result<Response> {
    access::execute_in(Evidence::of(&person, &session), SetGrant { space, agent, access }).await?;
    Ok(Response::new(StatusCode::NO_CONTENT))
}

pub async fn grant(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(ids): Params<(Uuid, i64)>,
    Valid(level): Valid<Level>,
) -> laravel::Result<Response> {
    set(session, person, ids, Some(level.access)).await
}

pub async fn revoke(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(ids): Params<(Uuid, i64)>,
) -> laravel::Result<Response> {
    set(session, person, ids, None).await
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
    Valid(input): Valid<Named>,
) -> laravel::Result<Response> {
    change(session, person, id, Edit::Rename(input.name)).await
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
) -> laravel::Result<Response> {
    change(session, person, id, Edit::Remove).await
}

pub async fn pause(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
) -> laravel::Result<Response> {
    change(session, person, id, Edit::Pause(true)).await
}

pub async fn resume(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
) -> laravel::Result<Response> {
    change(session, person, id, Edit::Pause(false)).await
}

pub async fn block(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
) -> laravel::Result<Response> {
    change(session, person, id, Edit::Block(true)).await
}

pub async fn unblock(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(id): Params<i64>,
) -> laravel::Result<Response> {
    change(session, person, id, Edit::Block(false)).await
}
