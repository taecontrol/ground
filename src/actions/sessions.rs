use std::time::Duration;

use laravel::auth::Auth;
use laravel::db::{self, col};
use laravel::model::update;
use laravel::session::Session;
use serde_json::json;

use crate::actions::passkeys;
use crate::models::{Client, Passkey, Person, SecurityEvent, SecurityEventKind};
use crate::services::UsedPasskey;

pub const SIGNED_IN_COOKIE: &str = "ground_signed_in";

const STARTED_AT: &str = "auth.started_at";

pub enum Through<'a> {
    NewAccount,
    NewPasskey(i64),
    Recovered(i64),
    Passkey(&'a UsedPasskey),
}

pub async fn start(
    auth: &Auth<Person>,
    session: &Session,
    person: &Person,
    through: Through<'_>,
) -> laravel::Result<bool> {
    let recovered = matches!(through, Through::Recovered(_));
    let Some(started_at) = admit(person, through).await? else {
        return Ok(false);
    };

    auth.login(person).await?;
    session.put(STARTED_AT, started_at);
    if recovered {
        update!(Person::query().filter(
            Person::member_id.eq(person.member_id)
                & Person::sessions_ended_at.is_not_null()
                & Person::kept_session.is_null()
        ) {
            kept_session: session.id(),
        })
        .await?;
    }

    Ok(true)
}

pub async fn admit(person: &Person, through: Through<'_>) -> laravel::Result<Option<i64>> {
    db::transaction(async |_| {
        let active = Person::query()
            .filter(Person::member_id.eq(person.member_id) & Person::removed_at.is_null())
            .shared_lock()
            .first()
            .await?;
        if active.is_none() {
            return Ok(None);
        }

        let (passkey, used) = match through {
            Through::NewAccount => (None, None),
            Through::NewPasskey(id) | Through::Recovered(id) => (Some(id), None),
            Through::Passkey(used) => (Some(used.id), Some(&used.result)),
        };
        let mut detail = None;
        if let Some(id) = passkey {
            let Some(passkey) = Passkey::query()
                .filter(Passkey::id.eq(id) & Passkey::person_id.eq(person.member_id))
                .lock_for_update()
                .first()
                .await?
            else {
                return Ok(None);
            };
            detail = Some(match used {
                Some(result) => passkeys::record_use(passkey, result).await?,
                None => json!({ "passkey": id }),
            });
        }

        let actor = person.member_id;
        match detail {
            Some(detail) => {
                SecurityEvent::by_person_about(actor, SecurityEventKind::SignedIn, actor, Client::Web, detail).await?;
            }
            None => SecurityEvent::by_person(actor, SecurityEventKind::SignedIn, actor, Client::Web).await?,
        }

        Ok(Some(laravel::now().timestamp().as_second()))
    })
    .await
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

pub fn is_over(person: &Person, session: &str, started_at: Option<i64>, limit: Duration) -> bool {
    let Some(started_at) = started_at else {
        return true;
    };
    let ended_with_the_others = person
        .sessions_ended_at
        .is_some_and(|ended| started_at <= ended.as_second())
        && person.kept_session.as_deref() != Some(session);
    let age = laravel::now().timestamp().as_second().saturating_sub(started_at);

    ended_with_the_others || u64::try_from(age).map_or(true, |age| age >= limit.as_secs())
}
