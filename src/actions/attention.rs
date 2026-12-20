pub mod agent;
pub(super) mod read;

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
    pub(super) fn snooze(self, open: AttentionRevision, until: Date) -> Self {
        Self {
            action: "snoozed",
            assigned: open.assigned,
            explicit: open.explicit,
            message: open.message,
            conversation_url: open.conversation_url,
            proposal: open.proposal,
            snoozed_until: Some(until),
            ..self
        }
    }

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

pub(super) async fn for_card(
    note: &Note,
    previous_state: Option<i32>,
    previous_assignee: Option<i64>,
    states: &[crate::models::State],
    author: i64,
) -> laravel::Result<Vec<Change>> {
    let finished = |id| states.iter().any(|state| Some(state.id) == id && state.finished);
    if finished(note.state) && previous_state.is_some() && !finished(previous_state) {
        let open = AttentionRevision::current()
            .filter(db::col("ar.note_id").eq(note.id) & db::col("ar.active").eq(true))
            .select(["ar.recipient_id", "ar.revision"])
            .get::<(i64, i32)>()
            .await?;
        return Ok(open
            .into_iter()
            .map(|(recipient_id, previous)| Change {
                recipient_id,
                previous,
                action: "completed",
                ..Change::default()
            })
            .collect());
    }
    let mut changes = Vec::new();
    if previous_assignee == note.assignee {
        return Ok(changes);
    }
    for (recipient, assigned) in [(previous_assignee, false), (note.assignee, true)] {
        let Some(recipient_id) = recipient else { continue };
        if assigned && (recipient_id == author || finished(note.state)) {
            continue;
        }
        let last = AttentionRevision::latest(note.id, recipient_id).await?;
        if !assigned && !last.as_ref().is_some_and(|r| r.assigned) {
            continue;
        }
        let mut change = Change {
            recipient_id,
            previous: last.as_ref().map_or(0, |r| r.revision),
            action: if assigned { "assigned" } else { "unassigned" },
            assigned,
            ..Change::default()
        };
        if let Some(old) = last.filter(|r| r.active && (assigned || r.explicit)) {
            change.explicit = old.explicit;
            change.message = old.message;
            change.conversation_url = old.conversation_url;
            change.proposal = old.proposal;
            change.snoozed_until = old.snoozed_until;
        }
        changes.push(change);
    }
    Ok(changes)
}
