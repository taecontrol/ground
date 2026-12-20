use std::collections::{HashMap, HashSet};

use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{Operation, Permit, Rule};
use crate::models::{Member, PairingLink, Passkey, SecurityActor, SecurityEvent, SecurityEventKind};

const HISTORY_LIMIT: u64 = 20;

pub struct Security {
    pub webhook: Option<super::webhooks::Listed>,
    pub passkeys: Vec<ListedPasskey>,
    pub link: Option<PendingPairing>,
    pub history: Vec<ListedSecurityEvent>,
}

#[derive(Serialize)]
pub struct ListedPasskey {
    pub id: i64,
    pub name: Option<String>,
    pub created_at: Timestamp,
    pub last_used_at: Option<Timestamp>,
}

#[derive(Serialize)]
pub struct PendingPairing {
    pub id: i64,
    pub name: String,
    pub expires_at: Timestamp,
}

#[derive(Serialize)]
pub struct ListedSecurityEvent {
    pub id: i64,
    pub kind: SecurityEventKind,
    pub actor: SecurityActor,
    pub actor_name: Option<String>,
    pub subject: Option<String>,
    pub created_at: Timestamp,
}

pub struct OwnSecurity;

impl Operation for OwnSecurity {
    type Output = Security;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Security> {
        let actor = permit.actor().member_id;
        let passkeys = Passkey::query()
            .filter(Passkey::person_id.eq(actor))
            .order_by(Passkey::id.asc())
            .get()
            .await?;
        let link = PairingLink::query()
            .filter(PairingLink::person_id.eq(actor) & PairingLink::expires_at.gt(permit.stamp().at()))
            .first()
            .await?;

        Ok(Security {
            webhook: super::webhooks::listed(&[actor]).await?.remove(&actor),
            history: history(actor).await?,
            passkeys: passkeys
                .into_iter()
                .map(|passkey| ListedPasskey {
                    id: passkey.id,
                    name: passkey.name,
                    created_at: passkey.created_at,
                    last_used_at: passkey.last_used_at,
                })
                .collect(),
            link: link.map(|link| PendingPairing {
                id: link.id,
                name: link.name,
                expires_at: link.expires_at,
            }),
        })
    }
}

async fn history(viewer: i64) -> laravel::Result<Vec<ListedSecurityEvent>> {
    let events = SecurityEvent::query()
        .filter(SecurityEvent::person_id.eq(viewer))
        .order_by(SecurityEvent::id.desc())
        .limit(HISTORY_LIMIT)
        .get()
        .await?;

    let others: Vec<i64> = events
        .iter()
        .filter_map(|event| event.actor_id.filter(|id| *id != viewer))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();

    let names: HashMap<i64, String> = if others.is_empty() {
        HashMap::new()
    } else {
        Member::query()
            .filter(Member::id.is_in(others))
            .get()
            .await?
            .into_iter()
            .map(|member| (member.id, member.name))
            .collect()
    };

    Ok(events
        .into_iter()
        .map(|event| {
            let actor_name = event
                .actor_id
                .filter(|id| *id != viewer)
                .and_then(|id| names.get(&id).cloned());
            let subject = subject_of(event.kind, event.detail.as_ref());

            ListedSecurityEvent {
                id: event.id,
                kind: event.kind,
                actor: event.actor,
                actor_name,
                subject,
                created_at: event.created_at,
            }
        })
        .collect())
}

fn subject_of(kind: SecurityEventKind, detail: Option<&serde_json::Value>) -> Option<String> {
    let detail = detail?;
    let key = match kind {
        SecurityEventKind::PasskeyAdded
        | SecurityEventKind::PasskeyRemoved
        | SecurityEventKind::PairingLinkCreated
        | SecurityEventKind::PairingLinkCancelled => "name",
        SecurityEventKind::PasskeyRenamed => "to",
        _ => return None,
    };

    detail
        .get(key)
        .and_then(serde_json::Value::as_str)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}
