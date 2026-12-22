use laravel::auth::Authenticated;
use laravel::inertia::Page;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;
use laravel::validation::Validate;

use crate::access::{self, Evidence, Refusal};
use crate::actions::notes::{CreateNote, NoteText, SaveNote, Saved, ShowNote};
use crate::actions::trash::TrashNote;
use crate::http::handlers::spaces;
use crate::models::Person;

#[laravel::input]
#[validate(authenticated)]
pub struct NewNote {
    pub person: Option<i64>,
    pub card: Option<serde_json::Value>,
    pub opening: Uuid,
    pub request: Uuid,
    pub title: String,
    pub body: String,
    pub tags: Vec<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Draft {
    pub person: Option<i64>,
    pub opening: Uuid,
    pub request: Uuid,
    #[validate(min_value(1))]
    pub seen_text: i32,
    #[validate(max_length(200), not_regex(r"\p{Cc}"))]
    pub title: String,
    #[validate(max_length(200000), not_regex(r"\x00"))]
    pub body: String,
    #[validate(max_items(30), distinct, each(required, max_length(60), not_regex(r"\p{Cc}")))]
    pub tags: Vec<String>,
}

fn written_by(writer: Option<i64>, person: &Person) -> laravel::Result<()> {
    match writer {
        Some(writer) if writer != person.member_id => Err(Refusal::SignedOut.into()),
        _ => Ok(()),
    }
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(input): Valid<NewNote>,
) -> laravel::Result<Json<Saved>> {
    written_by(input.person, &person)?;
    let text = NoteText {
        title: input.title,
        body: input.body,
        tags: input.tags,
    };
    text.validate().await?;
    let create = CreateNote {
        card: input
            .card
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| laravel::abort(422))?,
        space,
        opening: input.opening,
        request: input.request,
        text,
    };

    Ok(Json(access::execute_in(Evidence::of(&person, &session), create).await?))
}

pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
) -> laravel::Result<Page> {
    let (space, notes, note) = access::execute_on_note(Evidence::of(&person, &session), ShowNote { number }).await?;

    Ok(spaces::page_for(space, None, notes, Some(note)))
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(input): Valid<Draft>,
) -> laravel::Result<Json<Saved>> {
    written_by(input.person, &person)?;
    let save = SaveNote {
        number,
        opening: input.opening,
        request: input.request,
        seen_text: input.seen_text,
        title: input.title,
        body: input.body,
        tags: input.tags,
    };

    Ok(Json(
        access::execute_on_note(Evidence::of(&person, &session), save).await?,
    ))
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
) -> laravel::Result<Response> {
    access::execute_on_note(Evidence::of(&person, &session), TrashNote { number }).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
