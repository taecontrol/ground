pub mod agent;
pub(super) mod read;

use crate::models::{AttentionRevision, Note};
use laravel::db;
use laravel::model::create;
use laravel::time::{Timestamp, civil::Date};

pub(super) const PROPOSAL: usize = 2000;
pub(super) const REPLY: usize = 1000;

pub struct Answer {
    reply: String,
    proposal: Option<String>,
    text_version: i64,
    card_version: i64,
}

pub(super) enum Changed {
    Proposal,
    Text,
    Card,
}

fn valid(text: &str, limit: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= limit && !text.contains('\0')
}

impl Answer {
    pub fn new(
        reply: String,
        proposal: Option<String>,
        text_version: i64,
        card_version: i64,
    ) -> Result<Self, &'static str> {
        if !valid(&reply, REPLY) {
            return Err("reply");
        }
        if proposal.as_ref().is_some_and(|p| !valid(p, PROPOSAL)) {
            return Err("proposal");
        }
        Ok(Self {
            reply,
            proposal,
            text_version,
            card_version,
        })
    }

    pub(super) fn apply(self, note: &Note, open: AttentionRevision, base: Change) -> Result<Change, Changed> {
        if open.proposal != self.proposal {
            return Err(Changed::Proposal);
        }
        if i64::from(note.text_version) != self.text_version {
            return Err(Changed::Text);
        }
        if i64::from(note.card_version) != self.card_version {
            return Err(Changed::Card);
        }
        Ok(Change {
            action: "replied",
            reply: Some(self.reply),
            ..base
        })
    }
}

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
            let kind = if self.reply.is_some() {
                "replied"
            } else {
                "attention_changed"
            };
            let id = super::changes::attention(note, author_id, client, at, kind).await?;
            let saved = create!(AttentionRevision {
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
            .await?;
            super::webhooks::attention(note, kind, &saved).await?;
            Ok(saved)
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
    let finished = |id| states.iter().any(|state| Some(state.id) == id && state.is_finished());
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

#[derive(serde::Serialize)]
pub(super) struct Event {
    recipient: i64,
    recipient_name: String,
    revision: i32,
    action: String,
    active: bool,
    author: i64,
    by: super::notes::Writer,
    at: Timestamp,
    message: Option<String>,
    proposal: Option<String>,
    reply: Option<String>,
    reply_to_revision: Option<i32>,
    text_version: i32,
    card_version: i32,
}

pub(super) async fn history(note: &Note) -> laravel::Result<Vec<Event>> {
    let rows = AttentionRevision::query()
        .filter(AttentionRevision::note_id.eq(note.id))
        .order_by(AttentionRevision::id.asc())
        .get()
        .await?;
    let members = super::notes::members(rows.iter().flat_map(|row| [row.author_id, row.recipient_id])).await?;
    Ok(rows
        .into_iter()
        .map(|row| Event {
            recipient: row.recipient_id,
            recipient_name: members[&row.recipient_id].name.clone(),
            revision: row.revision,
            action: row.action,
            active: row.active,
            author: row.author_id,
            by: super::notes::writer(&members, row.author_id, row.client),
            at: row.created_at,
            message: row.message,
            proposal: row.proposal,
            reply: row.reply,
            reply_to_revision: row.reply_to_revision,
            text_version: row.text_version,
            card_version: row.card_version,
        })
        .collect())
}
