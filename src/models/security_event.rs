use laravel::model::{BelongsTo, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::Person;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SecurityEventKind {
    AccountCreated,
    SignedIn,
    SignedOut,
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
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to(owner_key = "member_id")]
    pub person: BelongsTo<Person>,
}

impl SecurityEvent {
    pub async fn record(person_id: i64, kind: SecurityEventKind, actor: SecurityActor) -> laravel::Result<()> {
        laravel::model::create!(SecurityEvent { person_id, kind, actor }).await?;

        Ok(())
    }
}
