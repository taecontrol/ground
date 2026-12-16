use laravel::auth::Auth;
use laravel::config::Section;
use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::actions::sessions;
use crate::config::session::SessionLimits;
use crate::models::Person;

#[middleware]
pub async fn end_outlived_sessions(
    auth: Auth<Person>,
    limits: Section<SessionLimits>,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if let Some(person) = auth.user().await? {
        let session = request.session()?;
        if sessions::is_over(&person, &session.id(), sessions::started_at(session), limits.absolute()) {
            auth.logout().await?;
        }
    }

    Ok(next.run(request).await)
}
