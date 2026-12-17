use laravel::auth::Authenticated;
use laravel::prelude::*;
use laravel::session::Session;

use crate::access::{self, Evidence};
use crate::actions::citations::{Citable, FindCitable};
use crate::models::Person;

#[laravel::query]
pub struct Search {
    #[validate(max_length(200))]
    pub q: Option<String>,
}

pub async fn index(
    session: Session,
    Authenticated(person): Authenticated<Person>,
    Query(search): Query<Search>,
) -> laravel::Result<Json<Vec<Citable>>> {
    let find = FindCitable {
        query: search.q.unwrap_or_default(),
    };

    Ok(Json(access::execute(Evidence::of(&person, &session), find).await?))
}
