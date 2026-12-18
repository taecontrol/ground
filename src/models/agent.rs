use laravel::model::{BelongsTo, model};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{Client, Member};

#[model]
pub struct Agent {
    #[key]
    pub member_id: i64,
    pub owner_id: i64,
    #[default]
    pub paused: bool,
    #[default]
    pub blocked: bool,
    pub removed_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
    #[belongs_to(foreign_key = "member_id")]
    pub member: BelongsTo<Member>,
}

#[model]
pub struct AgentEvent {
    pub id: i64,
    pub agent_id: i64,
    pub actor_id: i64,
    pub client: Client,
    pub name: String,
    pub paused: bool,
    pub blocked: bool,
    pub removed: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Access {
    Read,
    Write,
}

#[model]
pub struct AgentGrant {
    pub id: i64,
    pub space_id: Uuid,
    pub agent_id: i64,
    pub access: Access,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
