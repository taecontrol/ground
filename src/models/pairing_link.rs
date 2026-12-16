use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct PairingLink {
    pub id: i64,
    #[serde(skip)]
    pub token_digest: Vec<u8>,
    pub person_id: i64,
    pub name: String,
    pub expires_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
