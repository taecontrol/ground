use laravel::db::{self, col};
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date};

#[model]
pub struct AttentionRevision {
    #[serde(skip)]
    pub id: i64,
    pub note_id: Uuid,
    pub recipient_id: i64,
    pub revision: i32,
    pub action: String,
    pub active: bool,
    pub assigned: bool,
    pub explicit: bool,
    pub message: Option<String>,
    pub conversation_url: Option<String>,
    pub proposal: Option<String>,
    pub snoozed_until: Option<Date>,
    pub reply: Option<String>,
    pub reply_to_revision: Option<i32>,
    pub text_version: i32,
    pub card_version: i32,
    pub author_id: i64,
    pub client: String,
    #[serde(skip)]
    pub credential_id: Option<i64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl AttentionRevision {
    pub async fn latest(note_id: Uuid, recipient_id: i64) -> laravel::Result<Option<Self>> {
        Self::query()
            .filter(Self::note_id.eq(note_id) & Self::recipient_id.eq(recipient_id))
            .order_by(Self::revision.desc())
            .first()
            .await
    }

    pub fn current() -> db::Builder {
        let later = db::table("attention_revisions as later").filter(
            col("later.note_id").eq(col("ar.note_id"))
                & col("later.recipient_id").eq(col("ar.recipient_id"))
                & col("later.revision").gt(col("ar.revision")),
        );
        db::table("attention_revisions as ar").filter(!db::exists(later))
    }
}
