use laravel::model::{BelongsTo, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{Client, Person};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SecurityEventKind {
    AccountCreated,
    SignedIn,
    SignedOut,
    AdminGranted,
    AdminRevoked,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SecurityActor {
    Person,
    Console,
}

#[model]
pub struct SecurityEvent {
    pub id: i64,
    pub person_id: i64,
    pub kind: SecurityEventKind,
    pub actor: SecurityActor,
    pub actor_id: Option<i64>,
    pub client: Client,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to(owner_key = "member_id")]
    pub person: BelongsTo<Person>,
}

impl SecurityEvent {
    pub async fn by_person(
        person_id: i64,
        kind: SecurityEventKind,
        actor_id: i64,
        client: Client,
    ) -> laravel::Result<()> {
        laravel::model::create!(SecurityEvent {
            person_id,
            kind,
            actor: SecurityActor::Person,
            actor_id: Some(actor_id),
            client,
        })
        .await?;

        Ok(())
    }

    pub async fn by_console(person_id: i64, kind: SecurityEventKind) -> laravel::Result<()> {
        laravel::model::create!(SecurityEvent {
            person_id,
            kind,
            actor: SecurityActor::Console,
            actor_id: None::<i64>,
            client: Client::Web,
        })
        .await?;

        Ok(())
    }
}
