use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;

use crate::access::{self, Evidence};
use crate::actions::spaces::ChooseInitialView;
use crate::models::{Person, SpaceView};

#[laravel::input]
#[validate(authenticated)]
pub struct Choice {
    #[validate(one_of([SpaceView::Notes, SpaceView::Board, SpaceView::List]))]
    pub view: SpaceView,
}

pub async fn update(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Params(space): Params<Uuid>,
    Valid(choice): Valid<Choice>,
) -> laravel::Result<Response> {
    let action = ChooseInitialView {
        space,
        view: choice.view,
    };
    access::execute_in(Evidence::of(&person, &session), action).await?;

    Ok(Response::new(StatusCode::NO_CONTENT))
}
