use std::time::Duration;

use laravel::auth::Auth;
use laravel::db::{self, col};
use laravel::session::Session;

use crate::models::{Client, Person, SecurityEvent, SecurityEventKind};

pub const SIGNED_IN_COOKIE: &str = "ground_signed_in";

const STARTED_AT: &str = "auth.started_at";

pub async fn start(auth: &Auth<Person>, session: &Session, person: &Person) -> laravel::Result<bool> {
    let admitted = db::transaction(async |_| {
        let active = Person::query()
            .filter(Person::member_id.eq(person.member_id) & Person::removed_at.is_null())
            .shared_lock()
            .first()
            .await?;
        if active.is_none() {
            return Ok(false);
        }

        SecurityEvent::by_person(
            person.member_id,
            SecurityEventKind::SignedIn,
            person.member_id,
            Client::Web,
        )
        .await?;

        Ok(true)
    })
    .await?;
    if !admitted {
        return Ok(false);
    }

    auth.login(person).await?;
    session.put(STARTED_AT, laravel::now().timestamp().as_second());

    Ok(true)
}

pub async fn end(auth: &Auth<Person>, session: &Session, person: &Person) -> laravel::Result<()> {
    db::transaction(async |_| {
        SecurityEvent::by_person(
            person.member_id,
            SecurityEventKind::SignedOut,
            person.member_id,
            Client::Web,
        )
        .await?;
        db::table("sessions")
            .filter(col("id").eq(session.id()))
            .delete()
            .await?;

        Ok(())
    })
    .await?;

    auth.logout().await
}

pub fn started_at(session: &Session) -> Option<i64> {
    session.get::<i64>(STARTED_AT)
}

pub fn has_outlived(started_at: Option<i64>, limit: Duration) -> bool {
    let Some(started_at) = started_at else {
        return true;
    };
    let age = laravel::now().timestamp().as_second().saturating_sub(started_at);

    u64::try_from(age).map_or(true, |age| age >= limit.as_secs())
}
