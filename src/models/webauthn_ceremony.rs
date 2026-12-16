use laravel::model::model;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum CeremonyPurpose {
    Setup,
    SignIn,
    Invite,
    Confirm,
    Confirmed,
    Add,
    Pair,
    Recovery,
}

#[model]
pub struct WebauthnCeremony {
    pub id: Uuid,
    pub purpose: CeremonyPurpose,
    #[serde(skip)]
    pub state: serde_json::Value,
    #[serde(skip)]
    pub account: Option<serde_json::Value>,
    pub expires_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
