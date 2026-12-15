use laravel::model::{BelongsTo, model};
use laravel::time::Timestamp;

use crate::models::{Client, Person};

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

    #[belongs_to(foreign_key = "created_by", owner_key = "member_id")]
    pub creator: BelongsTo<Person>,
}
