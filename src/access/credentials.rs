use super::{Operation, Permit, Refusal, Rule, Stamp};
use crate::models::{Agent, Credential, OAuthDecision, Person};
use crate::support::secrets;
use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::prelude::*;
use serde::Serialize;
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
    pub(super) client: String,
}

impl AgentPermit {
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
    let digest = secrets::digest(token);
    let Some(hint) = Credential::query()
        .filter(Credential::token_digest.eq(digest.clone()))
        .first()
        .await?
    else {
        return Ok(Admission::Invalid);
    };
    let Some(agent) = live_agent(hint.authorized_by, hint.agent_id).await? else {
        return Ok(Admission::Invalid);
    };
    let Some(credential) = Credential::query()
        .filter(
            Credential::id.eq(hint.id)
                & Credential::token_digest.eq(digest)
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
    if credential
        .expires_at
        .is_some_and(|end| end <= laravel::now().timestamp())
    {
        return Ok(Admission::Invalid);
    }
    if agent.paused || agent.blocked {
        return Ok(Admission::Suspended);
    }
    Ok(Admission::Granted(AgentPermit {
        owner: agent.owner_id,
        agent: agent.member_id,
        credential: credential.id,
        client: credential.name,
    }))
}

pub struct Issued {
    pub id: i64,
    pub token: String,
    pub expires_in: Option<i64>,
}

pub(crate) async fn issue(agent: &Agent, decision: &OAuthDecision, callback: String) -> laravel::Result<Issued> {
    let now = laravel::now().timestamp();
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
        Ok(())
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
