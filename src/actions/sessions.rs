use std::time::Duration;

use laravel::auth::Auth;
use laravel::db::{self, col};
use laravel::session::Session;

use crate::models::{Person, SecurityActor, SecurityEvent, SecurityEventKind};

pub const SIGNED_IN_COOKIE: &str = "ground_signed_in";

const STARTED_AT: &str = "auth.started_at";

pub async fn start(auth: &Auth<Person>, session: &Session, person: &Person) -> laravel::Result<()> {
    SecurityEvent::record(person.member_id, SecurityEventKind::SignedIn, SecurityActor::Person).await?;
    auth.login(person).await?;
    session.put(STARTED_AT, laravel::now().timestamp().as_second());

    Ok(())
}

pub async fn end(auth: &Auth<Person>, session: &Session, person: &Person) -> laravel::Result<()> {
    db::transaction(async |_| {
        SecurityEvent::record(person.member_id, SecurityEventKind::SignedOut, SecurityActor::Person).await?;
        db::table("sessions")
            .filter(col("id").eq(session.id()))
            .delete()
            .await?;

        Ok(())
    })
    .await?;

    auth.logout().await
}

pub fn has_outlived(session: &Session, limit: Duration) -> bool {
    let Some(started_at) = session.get::<i64>(STARTED_AT) else {
        return true;
    };
    let age = laravel::now().timestamp().as_second().saturating_sub(started_at);

    u64::try_from(age).map_or(true, |age| age >= limit.as_secs())
}
