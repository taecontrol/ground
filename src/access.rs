use std::marker::PhantomData;

use laravel::db::{self, col};
use laravel::errors::Status;
use laravel::session::Session;
use laravel::time::Timestamp;

use crate::actions::sessions;
use crate::config::session::SessionLimits;
use crate::models::{Client, Community, Person};

pub enum Evidence {
    PersonSession {
        person: i64,
        session: String,
        started_at: Option<i64>,
    },
}

impl Evidence {
    pub fn of(person: &Person, session: &Session) -> Self {
        Self::PersonSession {
            person: person.member_id,
            session: session.id(),
            started_at: sessions::started_at(session),
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Rule {
    Anyone,
    Admins,
}

pub trait Operation: Sized + Send {
    type Output: Send;

    const RULE: Rule;
    const CHANGES_MEMBERSHIP: bool = false;

    fn perform(self, permit: Permit<Self>) -> impl Future<Output = laravel::Result<Self::Output>> + Send;
}

#[derive(Clone, Copy)]
pub struct Stamp {
    author: i64,
    client: Client,
    at: Timestamp,
}

impl Stamp {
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
    stamp: Stamp,
    operation: PhantomData<O>,
}

impl<O> Permit<O> {
    pub fn actor(&self) -> &Person {
        &self.actor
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
}

pub async fn execute<O: Operation>(evidence: Evidence, operation: O) -> laravel::Result<O::Output> {
    let Evidence::PersonSession {
        person,
        session,
        started_at,
    } = evidence;
    let limit = laravel::config().section::<SessionLimits>().absolute();

    db::transaction(async |_| {
        if O::CHANGES_MEMBERSHIP {
            Community::query().lock_for_update().first().await?;
        }

        let actor = Person::query()
            .with(Person::member)
            .filter(Person::member_id.eq(person) & Person::removed_at.is_null());
        let actor = if O::CHANGES_MEMBERSHIP {
            actor.lock_for_update()
        } else {
            actor.shared_lock()
        };
        let Some(actor) = actor.first().await? else {
            return Err(Refusal::SignedOut.into());
        };

        let live: Option<String> = db::table("sessions")
            .filter(col("id").eq(session) & col("user_id").eq(person))
            .shared_lock()
            .value("id")
            .await?;
        if live.is_none() || sessions::has_outlived(started_at, limit) {
            return Err(Refusal::SignedOut.into());
        }

        if O::RULE == Rule::Admins && !actor.is_admin {
            return Err(Refusal::AdminsOnly.into());
        }

        let stamp = Stamp {
            author: actor.member_id,
            client: Client::Web,
            at: laravel::now().timestamp(),
        };

        operation
            .perform(Permit {
                actor,
                stamp,
                operation: PhantomData,
            })
            .await
    })
    .await
}
