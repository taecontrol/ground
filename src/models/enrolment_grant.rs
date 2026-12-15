use laravel::model::model;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum GrantKind {
    Setup,
}

#[model]
pub struct EnrolmentGrant {
    pub id: i64,
    pub kind: GrantKind,
    #[serde(skip)]
    pub secret_digest: Vec<u8>,
    pub reference: Option<String>,
    #[serde(skip)]
    pub webauthn_user_handle: Uuid,
    pub approved_at: Option<Timestamp>,
    pub expires_at: Timestamp,
    pub used_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
