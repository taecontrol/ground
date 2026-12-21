use crate::access::webhooks::{eligible, has_connection};
use crate::access::{Operation, Permit, Refusal, Rule, Stamp};
use crate::jobs::DeliverWebhook;
use crate::models::{AttentionRevision, MemberKind, Note, SpaceEvent, SpaceEventKind};
use crate::services::webhooks::{Destination, address};
use crate::support::secrets;
use laravel::prelude::*;
use laravel::{
    crypt,
    db::{self, col},
    queue,
    str::Uuid,
    task,
};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize)]
pub struct Listed {
    id: Uuid,
    domain: String,
}

#[derive(Serialize)]
pub struct Registered {
    #[serde(flatten)]
    hook: Listed,
    key: String,
}

pub struct Register {
    pub member: i64,
    pub url: String,
}

pub struct Remove {
    pub member: i64,
    pub id: Uuid,
}

fn current() -> db::Builder {
    db::table("webhooks").filter(col("removed_at").is_null())
}

pub(super) async fn listed(members: &[i64]) -> laravel::Result<HashMap<i64, Listed>> {
    let rows: Vec<(i64, Uuid, String)> = current()
        .filter(col("member_id").is_in(members.to_vec()))
        .select(["member_id", "id", "destination"])
        .get()
        .await?;
    let mut result = HashMap::new();
    for (member, id, encrypted) in rows {
        let destination: Destination = crypt::decrypt(&encrypted)?;
        let url = address(&destination.url).ok_or_else(|| laravel::abort(500))?;
        result.insert(
            member,
            Listed {
                id,
                domain: url.authority().to_owned(),
            },
        );
    }
    Ok(result)
}

impl Operation for Register {
    type Output = Registered;
    const RULE: Rule = Rule::Anyone;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Registered> {
        permit.manage_webhook(self.member).await?;
        let url = address(&self.url).ok_or_else(|| laravel::abort(422))?;
        let hook = Listed {
            id: Uuid::new_v4(),
            domain: url.authority().to_owned(),
        };
        let key = secrets::random();
        let encrypted = crypt::encrypt(Destination {
            url: url.into(),
            key: key.clone(),
        })?;
        serialize().await?;
        if current().filter(col("member_id").eq(self.member)).exists().await? {
            return Err(laravel::abort(409));
        }
        let stamp = permit.stamp();
        db::table("webhooks")
            .insert(db::values! {
                id:hook.id, member_id:self.member,destination:encrypted,
                created_by:stamp.author(),created_through:String::from(stamp.client()),created_at:stamp.at()
            })
            .await?;
        Ok(Registered { hook, key })
    }
}

impl Operation for Remove {
    type Output = ();
    const RULE: Rule = Rule::Anyone;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        permit.manage_webhook(self.member).await?;
        if !end(self.member, Some(self.id), permit.stamp()).await? {
            return Err(Refusal::NotFound.into());
        }
        Ok(())
    }
}

async fn end(member: i64, expected: Option<Uuid>, stamp: Stamp) -> laravel::Result<bool> {
    serialize().await?;
    let Some(id) = current()
        .filter(col("member_id").eq(member))
        .value::<Uuid>("id")
        .await?
    else {
        return Ok(false);
    };
    if expected.is_some_and(|expected| expected != id) {
        return Ok(false);
    }
    current()
        .filter(col("id").eq(id))
        .update(db::values! {
            removed_by:stamp.author(),removed_through:String::from(stamp.client()),removed_at:stamp.at()
        })
        .await?;
    db::table("webhook_deliveries")
        .filter(col("webhook_id").eq(id))
        .delete()
        .await?;
    Ok(true)
}

async fn serialize() -> laravel::Result<()> {
    db::table("change_counter")
        .lock_for_update()
        .value::<i64>("last")
        .await?;
    Ok(())
}

pub(super) async fn space_event(event: SpaceEvent) -> laravel::Result<()> {
    let kind = serde_json::to_value(event.kind)?;
    let kind = kind.as_str().ok_or_else(|| laravel::abort(500))?;
    let number = match event.kind {
        SpaceEventKind::GuideSet => Some("to"),
        SpaceEventKind::GuideCleared => Some("from"),
        _ => None,
    }
    .and_then(|field| event.detail.as_ref()?.get(field)?.as_str()?.parse().ok());
    serialize().await?;
    Box::pin(capture(event.space_id, &format!("space_{kind}"), number, None)).await
}

pub(super) async fn note(space: Uuid, kind: &str, number: i64) -> laravel::Result<()> {
    if kind == "note_trashed" {
        db::table("webhook_deliveries")
            .filter(
                col("space_id").eq(space)
                    & col("number").eq(number)
                    & col("attention_id").is_not_null()
                    & col("kind").eq("attention_changed"),
            )
            .delete()
            .await?;
    }
    if kind == "note_purged" {
        db::table("webhook_deliveries")
            .filter(col("space_id").eq(space) & col("number").eq(number))
            .delete()
            .await?;
    }
    Box::pin(capture(space, kind, Some(number), None)).await
}

pub(super) async fn attention(note: &Note, kind: &str, revision: &AttentionRevision) -> laravel::Result<()> {
    Box::pin(capture(note.space_id, kind, Some(note.number), Some(revision))).await
}

async fn capture(
    space: Uuid,
    kind: &str,
    number: Option<i64>,
    revision: Option<&AttentionRevision>,
) -> laravel::Result<()> {
    let hooks: Vec<(Uuid, i64, MemberKind)> = current()
        .join("members", col("members.id").eq(col("webhooks.member_id")))
        .select(["webhooks.id", "webhooks.member_id", "members.kind"])
        .get()
        .await?;
    if hooks.is_empty() {
        return Ok(());
    }
    let members = hooks.iter().map(|(_, member, _)| *member).collect::<Vec<_>>();
    let readers = eligible(space, &members).await?;
    let now = laravel::now().timestamp();
    let mut jobs = Vec::new();
    let mut cancel = Vec::new();
    let directed = match revision {
        Some(change) if hooks.iter().any(|(_, _, kind)| *kind == MemberKind::Agent) => {
            Directed::for_change(change).await?
        }
        _ => Directed::default(),
    };
    for (id, member, member_kind) in hooks {
        if !readers.contains(&member) {
            cancel.push(id);
            continue;
        }
        let attention_id = if member_kind == MemberKind::Agent {
            let Some(change) = revision else { continue };
            if member == change.recipient_id && directed.cancel_pending {
                db::table("webhook_deliveries")
                    .filter(col("webhook_id").eq(id) & col("number").eq(number) & col("kind").eq("attention_changed"))
                    .delete()
                    .await?;
            }
            if !directed.members.contains(&member) {
                continue;
            }
            Some(change.id)
        } else {
            None
        };
        let delivery = Uuid::new_v4();
        db::table("webhook_deliveries")
            .insert(db::values! {
                delivery:delivery,webhook_id:id,space_id:space,kind:kind,number:number,attention_id:attention_id,
                due_at:now,expires_at:now+24.hours()
            })
            .await?;
        jobs.push(DeliverWebhook { delivery });
    }
    if !cancel.is_empty() {
        db::table("webhook_deliveries")
            .filter(col("space_id").eq(space) & col("webhook_id").is_in(cancel))
            .delete()
            .await?;
    }
    if !jobs.is_empty() {
        db::after_commit(async move || {
            if !matches!(task::timeout(2.seconds(), queue::bulk(jobs)).await, Ok(Ok(_))) {
                tracing::warn!("Webhook dispatch incomplete, pending deliveries will be recovered");
            }
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[derive(Default)]
struct Directed {
    members: HashSet<i64>,
    cancel_pending: bool,
}

impl Directed {
    async fn for_change(change: &AttentionRevision) -> laravel::Result<Self> {
        let mut result = Self::default();
        if !change.active {
            result.cancel_pending = true;
            if let Some(revision) = change.reply_to_revision {
                result.members = contributors(change, 1..=revision).await?;
            }
        } else if change.snoozed_until.is_some_and(|date| date > laravel::time::today()) {
            result.cancel_pending = true;
        } else if matches!(change.action.as_str(), "withdrawn" | "unassigned") {
            result.cancel_pending = contributors(change, 1..=change.revision).await?.is_empty();
        } else if !contributors(change, change.revision..=change.revision)
            .await?
            .is_empty()
        {
            result.cancel_pending = true;
            result.members.insert(change.recipient_id);
        }
        Ok(result)
    }
}

async fn contributors(
    change: &AttentionRevision,
    revisions: std::ops::RangeInclusive<i32>,
) -> laravel::Result<HashSet<i64>> {
    let (start, through) = revisions.into_inner();
    let note = change.note_id;
    let recipient = change.recipient_id;
    let authors: Vec<i64> = db::query!(
        "SELECT DISTINCT r.author_id FROM attention_revisions r
         LEFT JOIN attention_revisions p ON p.note_id = r.note_id AND p.recipient_id = r.recipient_id
            AND p.revision = r.revision - 1
         WHERE r.note_id = {note} AND r.recipient_id = {recipient} AND r.revision BETWEEN {start} AND {through}
            AND r.author_id <> {recipient}
            AND (r.action IN ('requested','assigned') OR (r.action = 'updated'
                AND (r.message, r.proposal) IS DISTINCT FROM (p.message, p.proposal)))
            AND NOT EXISTS (
                SELECT 1 FROM attention_revisions later
                WHERE later.note_id = r.note_id AND later.recipient_id = r.recipient_id
                  AND later.revision > r.revision AND later.revision <= {through}
                  AND NOT (CASE WHEN r.action = 'assigned' THEN later.assigned ELSE later.explicit END)
            )"
    )
    .select_as()
    .await?;
    Ok(authors.into_iter().collect())
}

pub(crate) async fn disconnected(agent: i64) -> laravel::Result<()> {
    serialize().await?;
    if !has_connection(agent).await? {
        cancel(agent).await?;
    }
    Ok(())
}

async fn cancel(member: i64) -> laravel::Result<()> {
    let hooks = current().filter(col("member_id").eq(member)).select(["id"]);
    db::table("webhook_deliveries")
        .filter(col("webhook_id").is_in(hooks))
        .delete()
        .await?;
    Ok(())
}

pub(super) async fn agent_access(agent: i64, departure: Option<Stamp>) -> laravel::Result<()> {
    let kind = if let Some(stamp) = departure {
        end(agent, None, stamp).await?;
        "agent_departed"
    } else {
        serialize().await?;
        cancel(agent).await?;
        "space_agent_access"
    };
    let spaces: Vec<Uuid> = db::table("agent_grants")
        .filter(col("agent_id").eq(agent))
        .pluck("space_id")
        .await?;
    for space in spaces {
        Box::pin(capture(space, kind, None, None)).await?;
    }
    Ok(())
}

pub(super) async fn departed(person: i64, stamp: Stamp) -> laravel::Result<()> {
    end(person, None, stamp).await?;
    let spaces: Vec<Uuid> = db::table("space_members")
        .filter(col("member_id").eq(person))
        .pluck("space_id")
        .await?;
    for space in spaces {
        Box::pin(capture(space, "departed", None, None)).await?;
    }
    Ok(())
}
