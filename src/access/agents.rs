use super::spaces::admits;
use super::{Permit, Reached, Refusal, SpacePermit, SpaceRule};
use crate::actions::agents::{ChangeAgent, Edit, SetGrant};
use crate::models::{Access, Agent, AgentGrant, Person};
use std::collections::{HashMap, HashSet};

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

fn effective(reached: &Reached, owner: &Person, agent: &Agent, access: Access) -> Option<Access> {
    if agent.paused
        || agent.blocked
        || agent.removed_at.is_some()
        || owner.removed_at.is_some()
        || owner.member_id != agent.owner_id
    {
        return None;
    }
    admits(SpaceRule::Read, owner, reached).ok()?;
    Some(
        if access == Access::Write && admits(SpaceRule::Write, owner, reached).is_ok() {
            Access::Write
        } else {
            Access::Read
        },
    )
}

pub(super) async fn readers(reached: &Reached, ids: Option<&[i64]>, lock: bool) -> laravel::Result<HashSet<i64>> {
    let grants = AgentGrant::query().filter(AgentGrant::space_id.eq(reached.space.id));
    let grants = match ids {
        Some(ids) => grants.filter(AgentGrant::agent_id.is_in(ids.to_vec())),
        None => grants,
    };
    let entries: HashMap<_, _> = grants
        .get()
        .await?
        .into_iter()
        .map(|g| (g.agent_id, g.access))
        .collect();
    let agents = Agent::query().filter(Agent::member_id.is_in(entries.keys().copied().collect::<Vec<_>>()));
    let mut candidates = agents.clone().get().await?;
    let people = Person::query().filter(Person::removed_at.is_null());
    let people = match ids {
        Some(ids) => people.filter(
            Person::member_id.is_in(
                ids.iter()
                    .copied()
                    .chain(candidates.iter().map(|a| a.owner_id))
                    .collect::<Vec<_>>(),
            ),
        ),
        None if !reached.space.is_open() => people.filter(Person::member_id.is_in(reached.people.clone())),
        None => people,
    };
    let people = if lock { people.shared_lock() } else { people };
    let owners: HashMap<_, _> = people
        .get()
        .await?
        .into_iter()
        .filter(|p| admits(SpaceRule::Read, p, reached).is_ok())
        .map(|p| (p.member_id, p))
        .collect();
    if lock && !candidates.is_empty() {
        candidates = agents.shared_lock().get().await?;
    }
    let mut readers: HashSet<_> = owners.keys().copied().collect();
    for agent in candidates {
        if let Some(owner) = owners.get(&agent.owner_id)
            && effective(reached, owner, &agent, entries[&agent.member_id]).is_some()
        {
            readers.insert(agent.member_id);
        }
    }
    if let Some(ids) = ids {
        return Ok(ids.iter().copied().filter(|id| readers.contains(id)).collect());
    }
    Ok(readers)
}
