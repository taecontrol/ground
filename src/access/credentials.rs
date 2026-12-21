use super::{Operation, Permit, Refusal, Rule, Stamp};
use crate::models::{Agent, Credential, OAuthDecision, Person};
use crate::support::secrets;
use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::{crypt, str::Uuid, time::Timestamp};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub enum Admission {
    Invalid,
    Suspended,
    Granted(AgentPermit),
}

pub struct AgentPermit {
    pub(super) owner: i64,
    agent: i64,
    credential: i64,
    resource: String,
    expires: Option<Timestamp>,
    pub(super) client: String,
}

pub(crate) const MAX_TICKET_QUERY: usize = 6144;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) enum Transfer {
    Download {
        number: i64,
        file: Uuid,
        #[serde(skip_serializing_if = "Option::is_none")]
        revision: Option<i32>,
    },
    Upload {
        number: i64,
        name: String,
        sha256: String,
        key: Uuid,
    },
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TransferTicket {
    credential: i64,
    resource: String,
    expires: Timestamp,
    transfer: Transfer,
}

impl TransferTicket {
    pub fn open(raw: &str) -> Option<Self> {
        let ticket: Self = crypt::decrypt(raw).ok()?;
        let config = laravel::config();
        let base = config.app.url.trim_end_matches('/');
        let destination = ticket.resource.strip_prefix(base)?;
        (matches!(destination, "/api" | "/mcp") && ticket.expires > laravel::now().timestamp()).then_some(ticket)
    }

    pub(crate) fn transfer(&self) -> &Transfer {
        &self.transfer
    }

    pub(crate) async fn redeem(&self) -> laravel::Result<Option<AgentPermit>> {
        let Some(hint) = Credential::query()
            .filter(Credential::id.eq(self.credential))
            .first()
            .await?
        else {
            return Ok(None);
        };
        let Admission::Granted(mut permit) = verify(hint, &self.resource).await? else {
            return Ok(None);
        };
        permit.expires = Some(permit.expires.map_or(self.expires, |end| end.min(self.expires)));
        Ok((!permit.expired()).then_some(permit))
    }
}

impl AgentPermit {
    pub(crate) fn expired(&self) -> bool {
        self.expires.is_some_and(|end| end <= laravel::now().timestamp())
    }

    pub(crate) fn ticket(&self, transfer: Transfer) -> TransferTicket {
        let lifetime = match transfer {
            Transfer::Download { .. } => 5.minutes(),
            Transfer::Upload { .. } => 15.minutes(),
        };
        let until = laravel::now().timestamp() + lifetime;
        TransferTicket {
            credential: self.credential,
            resource: self.resource.clone(),
            expires: self.expires.map_or(until, |end| end.min(until)),
            transfer,
        }
    }

    pub(crate) fn transfer_url(&self, transfer: Transfer) -> laravel::Result<String> {
        let path = match transfer {
            Transfer::Download { .. } => "downloads",
            Transfer::Upload { .. } => "uploads",
        };
        let ticket = crypt::encrypt(self.ticket(transfer))?;
        let config = laravel::config();
        let base = config.app.url.trim_end_matches('/');
        let query = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("ticket", &ticket)
            .finish();
        Ok(format!("{base}/{path}?{query}"))
    }

    pub(crate) fn list_spaces(&self) -> db::Builder {
        db::table("spaces as s")
            .join("agent_grants as g", col("g.space_id").eq(col("s.id")))
            .filter(col("g.agent_id").eq(self.agent) & col("s.id").is_in(super::spaces::readable_by(self.owner)))
    }

    pub fn agent(&self) -> i64 {
        self.agent
    }
    pub fn credential(&self) -> i64 {
        self.credential
    }
}

pub(crate) async fn live_agent(owner: i64, id: i64) -> laravel::Result<Option<Agent>> {
    if Person::query()
        .filter(Person::member_id.eq(owner) & Person::removed_at.is_null())
        .shared_lock()
        .first()
        .await?
        .is_none()
    {
        return Ok(None);
    }
    Agent::query()
        .filter(Agent::member_id.eq(id) & Agent::owner_id.eq(owner) & Agent::removed_at.is_null())
        .shared_lock()
        .first()
        .await
}

pub async fn admit(token: &str, resource: &str) -> laravel::Result<Admission> {
    let Some(hint) = Credential::query()
        .filter(Credential::token_digest.eq(secrets::digest(token)))
        .first()
        .await?
    else {
        return Ok(Admission::Invalid);
    };
    verify(hint, resource).await
}

async fn verify(hint: Credential, resource: &str) -> laravel::Result<Admission> {
    let Some(agent) = live_agent(hint.authorized_by, hint.agent_id).await? else {
        return Ok(Admission::Invalid);
    };
    let Some(credential) = Credential::query()
        .filter(
            Credential::id.eq(hint.id)
                & Credential::token_digest.eq(hint.token_digest)
                & Credential::resource.eq(resource)
                & Credential::revoked_at.is_null()
                & Credential::agent_id.eq(agent.member_id)
                & Credential::authorized_by.eq(agent.owner_id),
        )
        .shared_lock()
        .first()
        .await?
    else {
        return Ok(Admission::Invalid);
    };
    let permit = AgentPermit {
        owner: agent.owner_id,
        agent: agent.member_id,
        credential: credential.id,
        client: credential.name,
        resource: credential.resource,
        expires: credential.expires_at,
    };
    Ok(if permit.expired() {
        Admission::Invalid
    } else if agent.paused || agent.blocked {
        Admission::Suspended
    } else {
        Admission::Granted(permit)
    })
}

pub struct Issued {
    pub id: i64,
    pub token: String,
    pub expires_in: Option<i64>,
}

pub(crate) async fn issue(agent: &Agent, decision: &OAuthDecision, callback: String) -> laravel::Result<Issued> {
    let now = laravel::now().timestamp();
    crate::actions::webhooks::disconnected(agent.member_id).await?;
    let token = secrets::random();
    let expires_at = (!decision.permanent).then(|| decision.created_at + (90 * 24).hours());

    let credential = create!(Credential {
        token_digest: secrets::digest(&token),
        agent_id: agent.member_id,
        authorized_by: agent.owner_id,
        resource: decision.resource.clone(),
        client_id: decision.client_id.clone(),
        callback,
        name: decision.name.clone(),
        expires_at,
    })
    .await?;
    Ok(Issued {
        id: credential.id,
        token,
        expires_in: expires_at.map(|end| end.as_second() - now.as_second()),
    })
}

pub(crate) async fn replay(id: i64, now: laravel::time::Timestamp) -> laravel::Result<()> {
    update!(Credential::query().filter(Credential::id.eq(id)&Credential::revoked_at.is_null()){
        revoked_at:now,revoked_through:"code_reuse"
    })
    .await?;
    after_revocation(id).await
}

async fn after_revocation(id: i64) -> laravel::Result<()> {
    if let Some(agent) = db::table("credentials")
        .filter(col("id").eq(id))
        .value("agent_id")
        .await?
    {
        crate::actions::webhooks::disconnected(agent).await?;
    }
    Ok(())
}

pub struct Revoke {
    pub id: i64,
}

impl Operation for Revoke {
    type Output = ();
    const RULE: Rule = Rule::Anyone;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let mut filter = Credential::id.eq(self.id) & Credential::revoked_at.is_null();
        if !permit.actor().is_admin {
            filter &= Credential::authorized_by.eq(permit.actor().member_id)
        }
        if update!(Credential::query().filter(filter){
            revoked_at:permit.stamp().at(),revoked_by:permit.stamp().author(),revoked_through:"web"
        })
        .await?
            == 0
        {
            return Err(Refusal::NotFound.into());
        }
        after_revocation(self.id).await
    }
}

pub(crate) async fn end(agent: i64, stamp: Stamp) -> laravel::Result<()> {
    update!(OAuthDecision::query().filter(OAuthDecision::agent_id.eq(agent)&OAuthDecision::credential_id.is_null()&OAuthDecision::invalidated_at.is_null()){
        invalidated_at:stamp.at()
    }).await?;
    update!(Credential::query().filter(Credential::agent_id.eq(agent)&Credential::revoked_at.is_null()){
        revoked_at:stamp.at(),revoked_by:stamp.author(),revoked_through:"removal"
    })
    .await?;
    Ok(())
}

#[derive(Serialize)]
pub(crate) struct Connection {
    id: i64,
    name: String,
    callback: String,
    destination: &'static str,
    created_at: laravel::time::Timestamp,
    expires_at: Option<laravel::time::Timestamp>,
}

pub(crate) async fn listed(
    permit: &Permit<crate::actions::membership::Directory>,
) -> laravel::Result<HashMap<i64, Vec<Connection>>> {
    let mut query = Credential::query().filter(Credential::revoked_at.is_null());
    if !permit.actor().is_admin {
        query = query.filter(Credential::authorized_by.eq(permit.stamp().author()))
    }
    let mut by_agent = HashMap::<i64, Vec<Connection>>::new();
    for c in query.order_by(Credential::id.desc()).get().await? {
        if c.expires_at.is_some_and(|end| end <= permit.stamp().at()) {
            continue;
        }
        by_agent.entry(c.agent_id).or_default().push(Connection {
            id: c.id,
            name: c.name,
            callback: c.callback,
            destination: if c.resource.ends_with("/mcp") { "MCP" } else { "HTTP" },
            created_at: c.created_at,
            expires_at: c.expires_at,
        });
    }
    Ok(by_agent)
}
