use crate::models::{AttentionRevision, Note};
use laravel::db;
use laravel::model::create;
use laravel::time::{Timestamp, civil::Date};

#[derive(Default)]
pub struct Change {
    pub recipient_id: i64,
    pub previous: i32,
    pub action: &'static str,
    pub assigned: bool,
    pub explicit: bool,
    pub message: Option<String>,
    pub conversation_url: Option<String>,
    pub proposal: Option<String>,
    pub snoozed_until: Option<Date>,
    pub reply: Option<String>,
}

impl Change {
    pub async fn record(
        self,
        note: &Note,
        stamp: (i64, &str, Option<i64>, Timestamp),
    ) -> laravel::Result<AttentionRevision> {
        let (author_id, client, credential_id, at) = stamp;
        db::transaction(async |_| {
            let id = super::changes::attention(note, author_id, client, at, self.reply.is_some()).await?;
            create!(AttentionRevision {
                id,
                note_id: note.id,
                recipient_id: self.recipient_id,
                revision: self.previous + 1,
                action: self.action,
                active: self.assigned || self.explicit,
                assigned: self.assigned,
                explicit: self.explicit,
                message: self.message,
                conversation_url: self.conversation_url,
                proposal: self.proposal,
                snoozed_until: self.snoozed_until,
                reply_to_revision: self.reply.as_ref().map(|_| self.previous),
                reply: self.reply,
                text_version: note.text_version,
                card_version: note.card_version,
                author_id,
                client,
                credential_id,
                created_at: at,
            })
            .await
        })
        .await
    }
}
