use crate::access::webhooks::{eligible, has_connection};
use crate::access::{Operation, Permit, Refusal, Rule, Stamp};
use crate::jobs::DeliverWebhook;
use crate::models::{MemberKind, SpaceEvent, SpaceEventKind};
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
use std::collections::HashMap;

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
    Box::pin(capture(event.space_id, &format!("space_{kind}"), number)).await
}

pub(super) async fn note(space: Uuid, kind: &str, number: i64) -> laravel::Result<()> {
    if kind == "note_purged" {
        db::table("webhook_deliveries")
            .filter(col("space_id").eq(space) & col("number").eq(number))
            .delete()
            .await?;
    }
    Box::pin(capture(space, kind, Some(number))).await
}

async fn capture(space: Uuid, kind: &str, number: Option<i64>) -> laravel::Result<()> {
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
    let attention = matches!(kind, "attention_changed" | "replied");
    let mut deliveries = Vec::new();
    let mut cancel = Vec::new();
    for (id, member, member_kind) in hooks {
        if !readers.contains(&member) {
            cancel.push(id);
        } else if member_kind == MemberKind::Person || attention {
            let delivery = Uuid::new_v4();
            db::table("webhook_deliveries")
                .insert(db::values! {
                    delivery:delivery,webhook_id:id,space_id:space,kind:kind,number:number,
                    due_at:now,expires_at:now+24.hours()
                })
                .await?;
            deliveries.push(delivery);
        }
    }
    if !cancel.is_empty() {
        db::table("webhook_deliveries")
            .filter(col("space_id").eq(space) & col("webhook_id").is_in(cancel))
            .delete()
            .await?;
    }
    if !deliveries.is_empty() {
        db::after_commit(async move || {
            let dispatch = async {
                let ready = if attention {
                    db::table("webhook_deliveries")
                        .filter(col("delivery").is_in(deliveries) & col("due_at").le(laravel::now().timestamp()))
                        .pluck::<Uuid>("delivery")
                        .await?
                } else {
                    deliveries
                };
                if !ready.is_empty() {
                    queue::bulk(ready.into_iter().map(|delivery| DeliverWebhook { delivery })).await?;
                }
                Ok::<(), laravel::Error>(())
            };
            if !matches!(task::timeout(2.seconds(), dispatch).await, Ok(Ok(_))) {
                tracing::warn!("Webhook dispatch incomplete, pending deliveries will be recovered");
            }
            Ok(())
        })
        .await?;
    }
    Ok(())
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
        Box::pin(capture(space, kind, None)).await?;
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
        Box::pin(capture(space, "departed", None)).await?;
    }
    Ok(())
}
