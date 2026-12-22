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
    IdentityConfirmed,
    AdminGranted,
    AdminRevoked,
    PasskeyAdded,
    PasskeyRenamed,
    PasskeyRemoved,
    PairingLinkCreated,
    PairingLinkCancelled,
    AccountRecovered,
    NotificationsOn,
    NotificationsOff,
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
    #[serde(skip)]
    pub detail: Option<serde_json::Value>,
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
        Self::record(person_id, kind, SecurityActor::Person, Some(actor_id), client, None).await
    }

    pub async fn by_person_about(
        person_id: i64,
        kind: SecurityEventKind,
        actor_id: i64,
        client: Client,
        detail: serde_json::Value,
    ) -> laravel::Result<()> {
        Self::record(
            person_id,
            kind,
            SecurityActor::Person,
            Some(actor_id),
            client,
            Some(detail),
        )
        .await
    }

    pub async fn by_console(person_id: i64, kind: SecurityEventKind) -> laravel::Result<()> {
        Self::record(person_id, kind, SecurityActor::Console, None, Client::Web, None).await
    }

    pub async fn by_console_about(
        person_id: i64,
        kind: SecurityEventKind,
        detail: serde_json::Value,
    ) -> laravel::Result<()> {
        Self::record(person_id, kind, SecurityActor::Console, None, Client::Web, Some(detail)).await
    }

    async fn record(
        person_id: i64,
        kind: SecurityEventKind,
        actor: SecurityActor,
        actor_id: Option<i64>,
        client: Client,
        detail: Option<serde_json::Value>,
    ) -> laravel::Result<()> {
        laravel::model::create!(SecurityEvent {
            person_id,
            kind,
            actor,
            actor_id,
            client,
            detail,
        })
        .await?;

        Ok(())
    }
}
