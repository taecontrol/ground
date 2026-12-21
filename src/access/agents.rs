use std::collections::HashSet;

use super::spaces::admits;
use super::{Permit, Reached, Refusal, SpacePermit, SpaceRule};
use crate::actions::agents::{ChangeAgent, Edit, SetGrant};
use crate::models::{Agent, AgentGrant, Person};

impl Permit<ChangeAgent> {
    pub async fn target(&self, change: &ChangeAgent) -> laravel::Result<Agent> {
        let agent = Agent::query()
            .with(Agent::member)
            .filter(Agent::member_id.eq(change.id) & Agent::removed_at.is_null())
            .lock_for_update()
            .first()
            .await?
            .ok_or(Refusal::NotFound)?;
        let owner = agent.owner_id == self.actor().member_id;
        match change.edit {
            Edit::Block(_) if !self.actor().is_admin => Err(Refusal::AdminsOnly.into()),
            Edit::Block(_) => Ok(agent),
            Edit::Remove if self.actor().is_admin => Ok(agent),
            _ if !owner => Err(Refusal::OwnerOnly.into()),
            _ => Ok(agent),
        }
    }
}

impl SpacePermit<SetGrant> {
    pub async fn authorize_grant(&self, grant: &SetGrant) -> laravel::Result<()> {
        let agent = Agent::query()
            .filter(Agent::member_id.eq(grant.agent) & Agent::removed_at.is_null())
            .shared_lock()
            .first()
            .await?
            .ok_or(Refusal::NotFound)?;
        let owner = agent.owner_id == self.actor().member_id;
        if grant.access.is_some() && !owner {
            return Err(Refusal::OwnerOnly.into());
        }
        if !(self.may(SpaceRule::Write) || owner && grant.access.is_none()) {
            return Err(Refusal::NotOnList.into());
        }
        Ok(())
    }
}

pub(super) async fn readers(reached: &Reached, ids: Option<&[i64]>, lock: bool) -> laravel::Result<HashSet<i64>> {
    if ids.is_some_and(|ids| ids.is_empty()) || (ids.is_none() && !reached.space.is_open() && reached.people.is_empty())
    {
        return Ok(HashSet::new());
    }
    let grants = AgentGrant::query().filter(AgentGrant::space_id.eq(reached.space.id));
    let grants = match ids {
        Some(ids) => grants.filter(AgentGrant::agent_id.is_in(ids.to_vec())),
        None => grants,
    };
    let agents = Agent::query().filter(Agent::member_id.is_in(grants.select_column(AgentGrant::agent_id)));
    let people = Person::query().filter(Person::removed_at.is_null());
    let people = match ids {
        Some(ids) => people.filter(
            Person::member_id.is_in(ids.to_vec())
                | Person::member_id.is_in(agents.clone().select_column(Agent::owner_id)),
        ),
        None if !reached.space.is_open() => people.filter(Person::member_id.is_in(reached.people.clone())),
        None => people,
    };
    let people = if lock { people.shared_lock() } else { people };
    let owners: HashSet<_> = people
        .get()
        .await?
        .into_iter()
        .filter(|p| admits(SpaceRule::Read, p, reached).is_ok())
        .map(|p| p.member_id)
        .collect();
    let agents = if lock { agents.shared_lock() } else { agents };
    let mut readers = agents
        .get()
        .await?
        .into_iter()
        .filter(|agent| {
            !agent.paused && !agent.blocked && agent.removed_at.is_none() && owners.contains(&agent.owner_id)
        })
        .map(|agent| agent.member_id)
        .collect::<HashSet<_>>();
    readers.extend(owners);
    if let Some(ids) = ids {
        return Ok(ids.iter().copied().filter(|id| readers.contains(id)).collect());
    }
    Ok(readers)
}
