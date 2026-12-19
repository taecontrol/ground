use crate::access::credentials::{self, Issued};
use crate::models::OAuthDecision;
use crate::support::secrets;
use laravel::db;
use laravel::model::update;

pub struct Exchange {
    pub code: String,
    pub client_id: String,
    pub resource: String,
    pub redirect_uri: String,
    pub challenge: String,
}

pub async fn exchange(input: Exchange) -> laravel::Result<Option<Issued>> {
    db::transaction(async |_| {
        let digest = secrets::digest(&input.code);
        let Some(hint) = OAuthDecision::query()
            .filter(OAuthDecision::code_digest.eq(digest))
            .first()
            .await?
        else {
            return Ok(None);
        };
        let Some(id) = hint.agent_id else { return Ok(None) };
        let Some(agent) = credentials::live_agent(hint.owner_id, id).await? else {
            return Ok(None);
        };
        let mut decision = OAuthDecision::query()
            .filter(OAuthDecision::id.eq(hint.id))
            .lock_for_update()
            .sole()
            .await?;
        if decision.client_id != input.client_id
            || decision.redirect_uri != input.redirect_uri
            || decision.resource != input.resource
            || decision.challenge != input.challenge
            || decision.invalidated_at.is_some()
        {
            return Ok(None);
        }
        let now = laravel::now().timestamp();
        if let Some(issued) = decision.credential_id {
            credentials::replay(issued, now).await?;
            return Ok(None);
        }
        if decision.expires_at <= now || agent.paused || agent.blocked {
            update!(decision { invalidated_at: now }).await?;
            return Ok(None);
        }
        let Some(callback) = super::oauth_clients::callback(&decision.redirect_uri) else {
            return Ok(None);
        };
        let issued = credentials::issue(&agent, &decision, callback.origin().ascii_serialization()).await?;
        update!(decision {
            credential_id: issued.id
        })
        .await?;
        Ok(Some(issued))
    })
    .await
}
