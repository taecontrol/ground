use laravel::db::Json;
use laravel::model::{BelongsTo, create, model};
use laravel::time::Timestamp;
use serde_json::{Value, json};

use webauthn_rs::prelude::Passkey as Credential;

use crate::models::Person;

#[model]
pub struct Passkey {
    pub id: i64,
    pub person_id: i64,
    pub credential_id: Vec<u8>,
    #[serde(skip)]
    pub credential: Json<Credential>,
    pub name: Option<String>,
    pub last_used_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to(owner_key = "member_id")]
    pub person: BelongsTo<Person>,
}

impl Passkey {
    pub async fn register(person_id: i64, credential: &Credential, name: Option<&str>) -> laravel::Result<Self> {
        create!(Passkey {
            person_id,
            credential_id: credential.cred_id().to_vec(),
            credential: Json(credential.clone()),
            name,
        })
        .await
    }

    pub fn removal_detail(&self) -> Value {
        json!({
            "passkey": self.id,
            "name": self.name,
            "created_at": self.created_at,
            "last_used_at": self.last_used_at,
        })
    }
}
