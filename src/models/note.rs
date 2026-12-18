use laravel::db::Json;
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::Client;

#[model]
pub struct Note {
    pub id: Uuid,
    pub number: i64,
    pub space_id: Uuid,
    pub created_by: i64,
    pub created_client: Client,
    pub title: String,
    pub body: String,
    pub tags: Json<Vec<String>>,
    pub text_version: i32,
    pub text_group: i32,
    pub text_by: i64,
    pub text_client: Client,
    pub text_at: Timestamp,
    pub text_opening: Option<Uuid>,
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
    pub text_client: Client,
    pub text_at: Timestamp,
    pub text_opening: Option<Uuid>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct Receipt {
    pub id: i64,
    pub key_digest: Vec<u8>,
    pub input_digest: Vec<u8>,
    pub note_id: Option<Uuid>,
    pub text_version: i32,
    pub seen_text: i32,
    pub wrote: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
