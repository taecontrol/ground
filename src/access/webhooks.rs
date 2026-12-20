use super::{Permit, Reached, Refusal, agents, spaces};
use crate::models::{Agent, Space};
use laravel::{
    db::{self, col},
    str::Uuid,
};
use std::collections::HashSet;

impl<O> Permit<O> {
    pub(crate) async fn manage_webhook(&self, member: i64) -> laravel::Result<()> {
        let owner = self.actor().member_id;
        if owner != member
            && Agent::query()
                .filter(Agent::member_id.eq(member) & Agent::owner_id.eq(owner) & Agent::removed_at.is_null())
                .shared_lock()
                .first()
                .await?
                .is_none()
        {
            return Err(Refusal::NotFound.into());
        }
        Ok(())
    }
}

pub(crate) async fn eligible(space: Uuid, members: &[i64]) -> laravel::Result<HashSet<i64>> {
    let Some(space) = Space::query()
        .filter(Space::id.eq(space) & Space::deleted_at.is_null())
        .first()
        .await?
    else {
        return Ok(HashSet::new());
    };
    let people = spaces::active_entries()
        .filter(col("entry.space_id").eq(space.id))
        .pluck("entry.member_id")
        .await?;
    let mut readers = agents::readers(&Reached { space, people }, Some(members), false).await?;
    let agents = Agent::query()
        .filter(Agent::member_id.is_in(members.to_vec()))
        .get()
        .await?;
    if !agents.is_empty() {
        let connected = connected()
            .filter(col("agent_id").is_in(members.to_vec()))
            .pluck::<i64>("agent_id")
            .await?;
        for agent in agents {
            if !connected.contains(&agent.member_id) {
                readers.remove(&agent.member_id);
            }
        }
    }
    Ok(readers)
}

fn connected() -> db::Builder {
    let base = laravel::config();
    let base = base.app.url.trim_end_matches('/');
    db::table("credentials as c")
        .join("agents as a", col("a.member_id").eq(col("c.agent_id")))
        .filter(
            col("c.authorized_by").eq(col("a.owner_id"))
                & col("c.revoked_at").is_null()
                & (col("c.expires_at").is_null() | col("c.expires_at").gt(laravel::now().timestamp()))
                & col("c.resource").is_in(vec![format!("{base}/api"), format!("{base}/mcp")]),
        )
}

pub(crate) async fn has_connection(agent: i64) -> laravel::Result<bool> {
    connected().filter(col("c.agent_id").eq(agent)).exists().await
}
