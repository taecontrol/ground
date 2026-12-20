use laravel::model::{create, update};
use laravel::str::Uuid;
use serde::Serialize;

use crate::access::{Operation, Permit, Rule, SpaceOperation, SpacePermit, SpaceRule, Stamp};
use crate::models::{Access, Agent, AgentEvent, AgentGrant, Change, Member, MemberKind, SpaceEvent, SpaceEventKind};

pub struct CreateAgent {
    pub name: String,
}

impl Operation for CreateAgent {
    type Output = i64;
    const RULE: Rule = Rule::Anyone;
    const CHANGES_MEMBERSHIP: bool = true;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<i64> {
        create(self.name, permit.stamp()).await
    }
}

pub(super) async fn create(name: String, stamp: Stamp) -> laravel::Result<i64> {
    let agent = create!(Agent {
        member: Member {
            kind: MemberKind::Agent,
            name: name.clone()
        },
        owner_id: stamp.author(),
    })
    .await?;
    record(&agent, name, stamp).await?;
    Ok(agent.member_id)
}

pub enum Edit {
    Rename(String),
    Pause(bool),
    Block(bool),
    Remove,
}
pub struct ChangeAgent {
    pub id: i64,
    pub edit: Edit,
}

impl Operation for ChangeAgent {
    type Output = ();
    const RULE: Rule = Rule::Anyone;
    const CHANGES_MEMBERSHIP: bool = true;
    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let mut agent = permit.target(&self).await?;
        let mut name = agent.member.name.clone();
        let suspended = agent.paused || agent.blocked;
        match self.edit {
            Edit::Rename(next) if name != next => {
                name = next;
                update!(Member::query().filter(Member::id.eq(agent.member_id)){ name:name.clone() }).await?;
            }
            Edit::Pause(paused) if paused != agent.paused => {
                update!(agent { paused }).await?;
            }
            Edit::Block(blocked) if blocked != agent.blocked => {
                update!(agent { blocked }).await?;
            }
            Edit::Remove => return remove(agent, permit.stamp()).await,
            _ => return Ok(()),
        }
        if suspended != (agent.paused || agent.blocked) {
            super::webhooks::agent_access(agent.member_id, None).await?;
        }
        record(&agent, name, permit.stamp()).await
    }
}

async fn record(agent: &Agent, name: String, stamp: Stamp) -> laravel::Result<()> {
    create!(AgentEvent {
        agent_id: agent.member_id,
        actor_id: stamp.author(),
        client: stamp.client(),
        name,
        paused: agent.paused,
        blocked: agent.blocked,
        removed: agent.removed_at.is_some()
    })
    .await?;
    Ok(())
}

async fn remove(mut agent: Agent, stamp: Stamp) -> laravel::Result<()> {
    let name = agent.member.name.clone();
    update!(agent { removed_at: stamp.at() }).await?;
    crate::access::credentials::end(agent.member_id, stamp).await?;
    super::webhooks::agent_access(agent.member_id, Some(stamp)).await?;
    record(&agent, name, stamp).await
}

pub(super) async fn end_owned(owner: i64, stamp: Stamp) -> laravel::Result<()> {
    for agent in Agent::query()
        .with(Agent::member)
        .filter(Agent::owner_id.eq(owner) & Agent::removed_at.is_null())
        .lock_for_update()
        .get()
        .await?
    {
        remove(agent, stamp).await?;
    }
    Ok(())
}

pub struct SetGrant {
    pub space: Uuid,
    pub agent: i64,
    pub access: Option<Access>,
}

impl SpaceOperation for SetGrant {
    type Output = ();
    const RULE: SpaceRule = SpaceRule::Read;
    const CHANGES_SPACE: bool = true;
    fn space(&self) -> Uuid {
        self.space
    }
    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        permit.authorize_grant(&self).await?;
        let prior = AgentGrant::query()
            .filter(AgentGrant::space_id.eq(self.space) & AgentGrant::agent_id.eq(self.agent))
            .first()
            .await?;
        save(self.space, self.agent, prior, self.access, permit.stamp()).await
    }
}

async fn save(
    space_id: Uuid,
    agent_id: i64,
    prior: Option<AgentGrant>,
    next: Option<Access>,
    stamp: Stamp,
) -> laravel::Result<()> {
    let old = prior.as_ref().map(|grant| grant.access);
    if old == next {
        return Ok(());
    }
    match (prior, next) {
        (None, Some(access)) => {
            create!(AgentGrant {
                space_id,
                agent_id,
                access
            })
            .await?;
        }
        (Some(mut grant), Some(access)) => {
            update!(grant { access }).await?;
        }
        (Some(grant), None) => {
            AgentGrant::query().filter(AgentGrant::id.eq(grant.id)).delete().await?;
        }
        (None, None) => return Ok(()),
    }
    let event = SpaceEvent::record(
        space_id,
        SpaceEventKind::AgentAccess,
        stamp.author(),
        stamp.client(),
        Some(agent_id),
        Some(Change::Grant { from: old, to: next }),
    )
    .await?;
    super::webhooks::space_event(event).await
}

pub(super) enum Loss<'a> {
    Departure { person: i64, open: bool },
    Closing { remaining: &'a [i64] },
}

pub(super) async fn cut(space: Uuid, loss: Loss<'_>, stamp: Stamp) -> laravel::Result<()> {
    let agents = Agent::query().filter(Agent::removed_at.is_null());
    let (agents, next) = match loss {
        Loss::Closing { remaining } => (agents.filter(Agent::owner_id.is_not_in(remaining.to_vec())), None),
        Loss::Departure { person, open } => (agents.filter(Agent::owner_id.eq(person)), open.then_some(Access::Read)),
    };
    let ids = agents.select_column(Agent::member_id);
    let grants = AgentGrant::query()
        .filter(AgentGrant::space_id.eq(space) & AgentGrant::agent_id.is_in(ids))
        .get()
        .await?;
    for grant in grants {
        save(space, grant.agent_id, Some(grant), next, stamp).await?;
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Listed {
    webhook: Option<super::webhooks::Listed>,
    id: i64,
    owner_id: i64,
    name: String,
    paused: bool,
    blocked: bool,
    grants: Option<Vec<Grant>>,
    connections: Option<Vec<crate::access::credentials::Connection>>,
}

#[derive(Serialize)]
struct Grant {
    space_id: Uuid,
    access: Access,
}

#[derive(Serialize)]
pub struct Available {
    #[serde(flatten)]
    space: super::spaces::Listed,
    on_list: bool,
}

pub(super) async fn directory(
    permit: &Permit<super::membership::Directory>,
) -> laravel::Result<(Vec<Listed>, Vec<Available>)> {
    let viewer = permit.actor().member_id;
    let agents = Agent::query()
        .with(Agent::member)
        .filter(Agent::removed_at.is_null())
        .order_by(Agent::member_id.asc())
        .get()
        .await?;
    let owned = agents
        .iter()
        .filter(|a| a.owner_id == viewer)
        .map(|a| a.member_id)
        .collect::<Vec<_>>();
    let mut hooks = super::webhooks::listed(&owned).await?;
    let grants = AgentGrant::query()
        .filter(AgentGrant::agent_id.is_in(owned))
        .get()
        .await?;
    let reach = permit.reach().await?;
    let mut spaces = reach
        .under(SpaceRule::Read)
        .filter_map(|r| {
            let on_list = r.people.contains(&viewer);
            (on_list || grants.iter().any(|g| g.space_id == r.space.id)).then(|| Available {
                space: super::spaces::Listed::of(&r.space),
                on_list,
            })
        })
        .collect::<Vec<_>>();
    spaces.sort_by_key(|s| s.space.name.to_lowercase());
    let mut connections = crate::access::credentials::listed(permit).await?;
    let listed = agents
        .into_iter()
        .map(|a| Listed {
            webhook: hooks.remove(&a.member_id),
            id: a.member_id,
            owner_id: a.owner_id,
            name: a.member.name.clone(),
            paused: a.paused,
            blocked: a.blocked,
            connections: (viewer == a.owner_id || permit.actor().is_admin)
                .then(|| connections.remove(&a.member_id).unwrap_or_default()),
            grants: (viewer == a.owner_id).then(|| {
                grants
                    .iter()
                    .filter(|g| g.agent_id == a.member_id && spaces.iter().any(|s| s.space.id == g.space_id))
                    .map(|g| Grant {
                        space_id: g.space_id,
                        access: g.access,
                    })
                    .collect()
            }),
        })
        .collect();
    Ok((listed, spaces))
}

#[derive(Serialize)]
pub struct InSpace {
    id: i64,
    name: String,
    owner: String,
    paused: bool,
    blocked: bool,
    access: Access,
}

pub(super) async fn in_space(space: Uuid) -> laravel::Result<Vec<InSpace>> {
    use laravel::db::{self, col};
    let rows: Vec<(i64, String, String, bool, bool, Access)> = db::table("agent_grants as g")
        .join("agents as a", col("g.agent_id").eq(col("a.member_id")))
        .join("members as m", col("m.id").eq(col("a.member_id")))
        .join("members as owner", col("owner.id").eq(col("a.owner_id")))
        .filter(col("g.space_id").eq(space) & col("a.removed_at").is_null())
        .select(["m.id", "m.name", "owner.name", "a.paused", "a.blocked", "g.access"])
        .order_by(col("m.name").asc())
        .get()
        .await?;
    Ok(rows
        .into_iter()
        .map(|(id, name, owner, paused, blocked, access)| InSpace {
            id,
            name,
            owner,
            paused,
            blocked,
            access,
        })
        .collect())
}
