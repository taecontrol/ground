use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct Credential {
    pub id: i64,
    #[serde(skip)]
    pub token_digest: Vec<u8>,
    pub agent_id: i64,
    pub authorized_by: i64,
    pub client_id: String,
    pub name: String,
    pub callback: String,
    pub resource: String,
    pub expires_at: Option<Timestamp>,
    pub revoked_at: Option<Timestamp>,
    pub revoked_by: Option<i64>,
    pub revoked_through: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model(table = "oauth_clients")]
pub struct OAuthClient {
    pub id: i64,
    pub identifier: String,
    pub name: String,
    pub redirects: laravel::db::Json<Vec<String>>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model(table = "oauth_decisions")]
pub struct OAuthDecision {
    pub id: i64,
    pub ticket: Uuid,
    pub owner_id: i64,
    pub agent_id: Option<i64>,
    pub client_id: String,
    pub name: String,
    pub redirect_uri: String,
    pub resource: String,
    pub challenge: String,
    pub permanent: bool,
    #[serde(skip)]
    pub code_digest: Option<Vec<u8>>,
    pub expires_at: Timestamp,
    pub invalidated_at: Option<Timestamp>,
    pub credential_id: Option<i64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
