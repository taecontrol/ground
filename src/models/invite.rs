use laravel::db::Condition;
use laravel::model::model;
use laravel::time::Timestamp;

use crate::models::Client;

#[model]
pub struct Invite {
    pub id: i64,
    #[serde(skip)]
    pub token_digest: Vec<u8>,
    pub created_by: i64,
    pub created_through: Client,
    pub expires_at: Timestamp,
    pub used_at: Option<Timestamp>,
    pub used_by: Option<i64>,
    pub revoked_at: Option<Timestamp>,
    pub revoked_by: Option<i64>,
    pub revoked_through: Option<Client>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Invite {
    pub fn unused_and_unrevoked() -> Condition {
        Self::used_at.is_null() & Self::revoked_at.is_null()
    }

    pub fn pending_at(at: Timestamp) -> Condition {
        Self::unused_and_unrevoked() & Self::expires_at.gt(at)
    }
}
