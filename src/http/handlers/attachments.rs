use laravel::auth::Authenticated;
use laravel::http::UploadedFile;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::storage;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::attachments::{self, Change, ChangeFile, File, OpenFile};
use crate::models::{Attachment, Person};

#[laravel::input]
#[validate(authenticated)]
pub struct NewFile {
    #[validate(required, max_kilobytes(25600))]
    pub file: UploadedFile,
}

pub async fn store(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(number): Params<i64>,
    Valid(input): Valid<NewFile>,
) -> laravel::Result<Json<File>> {
    Ok(Json(
        attachments::attach(Evidence::of(&person, &session), number, &input.file).await?,
    ))
}

pub async fn show(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((number, attachment)): Params<(i64, Uuid)>,
) -> laravel::Result<Response> {
    let open = OpenFile { number, attachment };
    let attachment = access::execute_on_note(Evidence::of(&person, &session), open).await?;
    serve(attachment)
}

pub(super) fn serve(attachment: Attachment) -> laravel::Result<Response> {
    let disk = storage::disk(Attachment::DISK)?;
    let path = Attachment::path(attachment.id);
    let file = match &attachment.content_type {
        Some(kind) if attachment.opens_in_the_browser() => disk.response(&path)?.content_type(kind),
        _ => disk.download(&path)?.content_type("application/octet-stream"),
    };

    Ok(file
        .name(attachment.name)
        .with_header("cache-control", "private, no-store"))
}

#[laravel::input]
#[validate(authenticated)]
pub struct Restoration {
    #[validate(min_value(0))]
    pub revision: i32,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((number, attachment)): Params<(i64, Uuid)>,
    Valid(input): Valid<Restoration>,
) -> laravel::Result<Response> {
    let restore = ChangeFile {
        change: Change::Restore,
        number,
        attachment,
        revision: input.revision,
    };
    access::execute_on_note(Evidence::of(&person, &session), restore).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}

#[laravel::query]
pub struct Removal {
    #[default]
    pub revision: i32,
}

pub async fn destroy(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params((number, attachment)): Params<(i64, Uuid)>,
    Query(removal): Query<Removal>,
) -> laravel::Result<Response> {
    let remove = ChangeFile {
        change: Change::Remove,
        number,
        attachment,
        revision: removal.revision,
    };
    access::execute_on_note(Evidence::of(&person, &session), remove).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
