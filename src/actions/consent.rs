use crate::access::{Operation, Permit, Refusal, Rule};
use crate::models::{Access, Agent, AgentGrant, OAuthDecision, Space};
use crate::services::oauth_clients::callback;
use crate::support::secrets;
use laravel::crypt;
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct Authorization {
    pub client_id: String,
    pub name: String,
    pub redirect_uri: String,
    pub challenge: String,
    pub resource: String,
    pub state: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Ticket {
    id: Uuid,
    owner: i64,
    session: Vec<u8>,
    expires: Timestamp,
    request: Authorization,
}

#[derive(Serialize)]
pub struct Choice {
    id: i64,
    name: String,
    spaces: Vec<Grant>,
}

#[derive(Serialize)]
struct Grant {
    name: String,
    access: Access,
}

impl Operation for Authorization {
    type Output = (String, Vec<Choice>);
    const RULE: Rule = Rule::Anyone;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Self::Output> {
        let owner = permit.actor().member_id;
        let agents = Agent::query()
            .with(Agent::member)
            .filter(
                Agent::owner_id.eq(owner)
                    & Agent::removed_at.is_null()
                    & Agent::paused.eq(false)
                    & Agent::blocked.eq(false),
            )
            .order_by(Agent::member_id.asc())
            .get()
            .await?;
        let ids = agents.iter().map(|a| a.member_id).collect::<Vec<_>>();
        let grants = AgentGrant::query()
            .filter(AgentGrant::agent_id.is_in(ids))
            .get()
            .await?;
        let spaces = Space::query()
            .filter(
                Space::id.is_in(permit.readable_spaces())
                    & Space::id.is_in(grants.iter().map(|g| g.space_id).collect::<Vec<_>>()),
            )
            .order_by(Space::name.asc())
            .get()
            .await?;
        let choices = agents
            .into_iter()
            .map(|a| Choice {
                id: a.member_id,
                name: a.member.name.clone(),
                spaces: spaces
                    .iter()
                    .filter_map(|s| {
                        grants
                            .iter()
                            .find(|g| g.agent_id == a.member_id && g.space_id == s.id)
                            .map(|g| Grant {
                                name: s.name.clone(),
                                access: g.access,
                            })
                    })
                    .collect(),
            })
            .collect();
        let ticket = crypt::encrypt(Ticket {
            id: Uuid::new_v4(),
            owner,
            session: secrets::digest(permit.session()),
            expires: permit.stamp().at() + 10.minutes(),
            request: self,
        })?;
        Ok((ticket, choices))
    }
}

pub enum Selection {
    Cancel,
    Existing(i64),
    New(String),
}
pub struct Decide {
    pub ticket: String,
    pub selection: Selection,
    pub permanent: bool,
}

impl Operation for Decide {
    type Output = String;
    const RULE: Rule = Rule::Anyone;
    const CHANGES_MEMBERSHIP: bool = true;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<String> {
        let ticket: Ticket = crypt::decrypt(&self.ticket).map_err(|_| Refusal::NotFound)?;
        let now = permit.stamp().at();
        if ticket.owner != permit.actor().member_id
            || ticket.session != secrets::digest(permit.session())
            || ticket.expires <= now
            || OAuthDecision::query()
                .filter(OAuthDecision::ticket.eq(ticket.id))
                .exists()
                .await?
        {
            return Err(Refusal::NotFound.into());
        }
        let request = ticket.request;
        let mut redirect = callback(&request.redirect_uri).ok_or(Refusal::NotFound)?;
        let agent_id = match self.selection {
            Selection::Cancel => None,
            Selection::New(name) => Some(super::agents::create(name, permit.stamp()).await?),
            Selection::Existing(id) => {
                let agent = Agent::query()
                    .filter(Agent::member_id.eq(id) & Agent::owner_id.eq(ticket.owner) & Agent::removed_at.is_null())
                    .shared_lock()
                    .first()
                    .await?
                    .ok_or(Refusal::NotFound)?;
                if agent.paused || agent.blocked {
                    return Err(laravel::abort(409));
                }
                Some(id)
            }
        };
        let code = agent_id.map(|_| secrets::random());
        create!(OAuthDecision {
            ticket: ticket.id,
            owner_id: ticket.owner,
            agent_id,
            client_id: request.client_id,
            name: request.name,
            redirect_uri: request.redirect_uri,
            challenge: request.challenge,
            resource: request.resource,
            permanent: self.permanent,
            code_digest: code.as_deref().map(secrets::digest),
            expires_at: now + 2.minutes()
        })
        .await?;
        if let Some(code) = code {
            redirect.query_pairs_mut().append_pair("code", &code);
        } else {
            redirect.query_pairs_mut().append_pair("error", "access_denied");
        }
        if let Some(state) = request.state {
            redirect.query_pairs_mut().append_pair("state", &state);
        }
        redirect
            .query_pairs_mut()
            .append_pair("iss", laravel::config().app.url.trim_end_matches('/'));
        Ok(redirect.to_string())
    }
}
