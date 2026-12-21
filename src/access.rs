use std::marker::PhantomData;

use laravel::db::{self, col};
use laravel::errors::Status;
use laravel::session::Session;
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::actions::{confirmations, sessions};
use crate::config::session::SessionLimits;
use crate::models::{Client, Community, Person};

mod agents;
pub mod credentials;
mod notes;
mod spaces;
pub(crate) mod webhooks;

pub(crate) use notes::WritableNote;
pub use notes::{NoteOperation, NotePermit, execute_on_note};
pub(crate) use spaces::{NoteAccess, NoteStamp, WritableColumns};
pub use spaces::{Reach, Reached, SpaceOperation, SpacePermit, SpaceRule, execute_in};

#[derive(Clone)]
pub enum Evidence {
    PersonSession {
        person: i64,
        session: String,
        started_at: Option<i64>,
        confirmation: Option<Uuid>,
    },
}

impl Evidence {
    pub fn of(person: &Person, session: &Session) -> Self {
        Self::PersonSession {
            person: person.member_id,
            session: session.id(),
            started_at: sessions::started_at(session),
            confirmation: confirmations::held(session),
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Rule {
    Anyone,
    Admins,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Confirmation {
    NotNeeded,
    Checked,
    Spent,
}

pub trait Operation: Sized + Send {
    type Output: Send;

    const RULE: Rule;
    const CHANGES_MEMBERSHIP: bool = false;
    const CHANGES_SIGN_IN: bool = false;
    const CONFIRMATION: Confirmation = Confirmation::NotNeeded;

    fn perform(self, permit: Permit<Self>) -> impl Future<Output = laravel::Result<Self::Output>> + Send;
}

#[derive(Clone, Copy)]
pub struct Stamp {
    author: i64,
    client: Client,
    at: Timestamp,
}

impl Stamp {
    pub fn by(person: &Person, at: Timestamp) -> Self {
        Self {
            author: person.member_id,
            client: Client::Web,
            at,
        }
    }

    pub fn author(&self) -> i64 {
        self.author
    }

    pub fn client(&self) -> Client {
        self.client
    }

    pub fn at(&self) -> Timestamp {
        self.at
    }
}

pub struct Permit<O> {
    actor: Person,
    session: String,
    stamp: Stamp,
    operation: PhantomData<O>,
}

impl<O> Permit<O> {
    pub fn actor(&self) -> &Person {
        &self.actor
    }

    pub fn session(&self) -> &str {
        &self.session
    }

    pub fn stamp(&self) -> Stamp {
        self.stamp
    }
}

#[derive(Debug, thiserror::Error, Status)]
pub enum Refusal {
    #[error("Sign in to continue.")]
    #[status(401)]
    SignedOut,
    #[error("Only an admin can do this.")]
    #[status(403)]
    AdminsOnly,
    #[error("Not found.")]
    #[status(404)]
    NotFound,
    #[error("The community needs at least one admin.")]
    #[status(409)]
    OnlyAdmin,
    #[error("Confirm with a passkey to continue.")]
    #[status(403)]
    Unconfirmed,
    #[error("A person keeps at least one passkey.")]
    #[status(409)]
    OnlyPasskey,
    #[error("Only people in this Space can do this.")]
    #[status(403)]
    NotOnList,
    #[error("Only the owner can do this.")]
    #[status(403)]
    OwnerOnly,
    #[error("A members-only Space keeps at least one person.")]
    #[status(409)]
    OnlyMember,
}

struct Admitted {
    actor: Person,
    session: String,
    confirmation: Option<Uuid>,
    stamp: Stamp,
}

async fn admit(evidence: Evidence, changes_actor: bool) -> laravel::Result<Admitted> {
    let Evidence::PersonSession {
        person,
        session,
        started_at,
        confirmation,
    } = evidence;
    let limit = laravel::config().section::<SessionLimits>().absolute();

    let actor = Person::query()
        .with(Person::member)
        .filter(Person::member_id.eq(person) & Person::removed_at.is_null());
    let actor = if changes_actor {
        actor.lock_for_update()
    } else {
        actor.shared_lock()
    };
    let Some(actor) = actor.first().await? else {
        return Err(Refusal::SignedOut.into());
    };

    let live: Option<String> = db::table("sessions")
        .filter(col("id").eq(session.as_str()) & col("user_id").eq(person))
        .shared_lock()
        .value("id")
        .await?;
    if live.is_none() || sessions::is_over(&actor, &session, started_at, limit) {
        return Err(Refusal::SignedOut.into());
    }

    let stamp = Stamp::by(&actor, laravel::now().timestamp());

    Ok(Admitted {
        actor,
        session,
        confirmation,
        stamp,
    })
}

pub async fn execute<O: Operation>(evidence: Evidence, operation: O) -> laravel::Result<O::Output> {
    db::transaction(async |_| {
        if O::CHANGES_MEMBERSHIP {
            Community::query().lock_for_update().first().await?;
        }

        let Admitted {
            actor,
            session,
            confirmation,
            stamp,
        } = admit(evidence, O::CHANGES_MEMBERSHIP || O::CHANGES_SIGN_IN).await?;

        if O::RULE == Rule::Admins && !actor.is_admin {
            return Err(Refusal::AdminsOnly.into());
        }
        let confirmed = match O::CONFIRMATION {
            Confirmation::NotNeeded => true,
            Confirmation::Checked => confirmations::check(&actor, confirmation).await?,
            Confirmation::Spent => confirmations::spend(&actor, confirmation).await?,
        };
        if !confirmed {
            return Err(Refusal::Unconfirmed.into());
        }

        operation
            .perform(Permit {
                actor,
                session,
                stamp,
                operation: PhantomData,
            })
            .await
    })
    .await
}
