use laravel::db::Json;
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date};

#[model]
pub struct Note {
    pub id: Uuid,
    pub number: i64,
    pub space_id: Uuid,
    pub created_by: i64,
    pub created_client: String,
    #[serde(skip)]
    pub created_credential: Option<i64>,
    pub title: String,
    pub body: String,
    pub tags: Json<Vec<String>>,
    pub text_version: i32,
    pub text_group: i32,
    pub text_by: i64,
    pub text_client: String,
    #[serde(skip)]
    pub text_credential: Option<i64>,
    pub text_at: Timestamp,
    pub text_opening: Option<Uuid>,
    #[default]
    pub card_version: i32,
    pub state: Option<i32>,
    pub assignee: Option<i64>,
    pub due: Option<Date>,
    pub external_reference: Option<String>,
    pub card_by: Option<i64>,
    pub card_client: Option<String>,
    #[serde(skip)]
    pub card_credential: Option<i64>,
    pub card_at: Option<Timestamp>,
    pub trashed_at: Option<Timestamp>,
    pub trashed_by: Option<i64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct NoteVersion {
    pub id: i64,
    pub note_id: Uuid,
    pub title: String,
    pub body: String,
    pub tags: Json<Vec<String>>,
    pub text_version: i32,
    pub text_group: i32,
    pub text_by: i64,
    pub text_client: String,
    #[serde(skip)]
    pub text_credential: Option<i64>,
    pub text_at: Timestamp,
    pub text_opening: Option<Uuid>,
    #[default]
    pub card_version: i32,
    pub state: Option<i32>,
    pub assignee: Option<i64>,
    pub due: Option<Date>,
    pub external_reference: Option<String>,
    pub card_by: Option<i64>,
    pub card_client: Option<String>,
    #[serde(skip)]
    pub card_credential: Option<i64>,
    pub card_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct Receipt {
    pub id: i64,
    pub key_digest: Vec<u8>,
    pub input_digest: Vec<u8>,
    pub note_id: Option<Uuid>,
    pub attachment_id: Option<Uuid>,
    pub text_version: i32,
    pub seen_text: i32,
    pub card_version: Option<i32>,
    pub wrote: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
