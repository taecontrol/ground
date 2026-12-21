use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::Client;

#[model]
pub struct Attachment {
    pub id: Uuid,
    pub note_id: Uuid,
    pub name: String,
    pub size: i64,
    pub content_type: Option<String>,
    pub added_by: i64,
    pub added_client: String,
    #[serde(skip)]
    pub added_credential: Option<i64>,
    #[default]
    pub restorations: i32,
    pub removed_at: Option<Timestamp>,
    pub removed_by: Option<i64>,
    pub removed_client: Option<Client>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Attachment {
    pub const DISK: &str = "attachments";

    pub fn path(id: Uuid) -> String {
        id.to_string()
    }

    pub fn opens_in_the_browser(&self) -> bool {
        self.is_a_picture() || self.content_type.as_deref() == Some("application/pdf")
    }

    pub fn is_a_picture(&self) -> bool {
        matches!(
            self.content_type.as_deref(),
            Some("image/png" | "image/jpeg" | "image/gif" | "image/webp")
        )
    }
}
