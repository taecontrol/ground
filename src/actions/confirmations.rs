use laravel::model::create;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::json;
use webauthn_rs::prelude::AuthenticationResult;

use crate::access::{Operation, Permit, Refusal, Rule};
use crate::actions::passkeys;
use crate::models::{CeremonyPurpose, Passkey, Person, SecurityEvent, SecurityEventKind, WebauthnCeremony};
use crate::services::{self, KeyOwner};

pub const VALID_MINUTES: i64 = 5;

#[derive(Serialize, Deserialize)]
struct Given {
    person: i64,
    passkey: i64,
}

pub struct OwnCredentials;

impl Operation for OwnCredentials {
    type Output = KeyOwner;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<KeyOwner> {
        passkeys::owner(permit.actor()).await
    }
}

pub struct Confirm {
    pub result: AuthenticationResult,
}

impl Operation for Confirm {
    type Output = Uuid;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Uuid> {
        let actor = permit.actor().member_id;
        let Some(passkey) = Passkey::query()
            .filter(Passkey::credential_id.eq(self.result.cred_id().to_vec()) & Passkey::person_id.eq(actor))
            .lock_for_update()
            .first()
            .await?
        else {
            return Err(Refusal::Unconfirmed.into());
        };
        let confirming = passkey.id;
        passkeys::record_use(passkey, &self.result).await?;
        let stamp = permit.stamp();
        SecurityEvent::by_person_about(
            actor,
            SecurityEventKind::IdentityConfirmed,
            stamp.author(),
            stamp.client(),
            json!({ "passkey": confirming }),
        )
        .await?;

        give(actor, confirming, stamp.at()).await
    }
}

pub async fn give(person: i64, passkey: i64, at: Timestamp) -> laravel::Result<Uuid> {
    let confirmation = create!(WebauthnCeremony {
        id: Uuid::new_v4(),
        purpose: CeremonyPurpose::Confirmed,
        state: serde_json::to_value(Given { person, passkey })?,
        account: None::<serde_json::Value>,
        expires_at: at + VALID_MINUTES.minutes(),
    })
    .await?;

    Ok(confirmation.id)
}

pub fn held(session: &Session) -> Option<Uuid> {
    session.get(services::session_key(CeremonyPurpose::Confirmed))
}

pub fn hold(session: &Session, confirmation: Uuid) {
    session.put(services::session_key(CeremonyPurpose::Confirmed), confirmation);
}

pub async fn check(actor: &Person, confirmation: Option<Uuid>) -> laravel::Result<bool> {
    Ok(live(actor, confirmation).await?.is_some())
}

pub async fn spend(actor: &Person, confirmation: Option<Uuid>) -> laravel::Result<bool> {
    let Some(id) = live(actor, confirmation).await? else {
        return Ok(false);
    };
    let spent = WebauthnCeremony::query()
        .filter(WebauthnCeremony::id.eq(id) & WebauthnCeremony::purpose.eq(CeremonyPurpose::Confirmed))
        .delete()
        .await?;

    Ok(spent == 1)
}

async fn live(actor: &Person, confirmation: Option<Uuid>) -> laravel::Result<Option<Uuid>> {
    let Some(id) = confirmation else {
        return Ok(None);
    };
    let Some(ceremony) = WebauthnCeremony::query()
        .filter(
            WebauthnCeremony::id.eq(id)
                & WebauthnCeremony::purpose.eq(CeremonyPurpose::Confirmed)
                & WebauthnCeremony::expires_at.gt(laravel::now()),
        )
        .first()
        .await?
    else {
        return Ok(None);
    };
    let given: Given = serde_json::from_value(ceremony.state)?;
    if given.person != actor.member_id {
        return Ok(None);
    }
    let confirming = Passkey::query()
        .filter(Passkey::id.eq(given.passkey) & Passkey::person_id.eq(actor.member_id))
        .first()
        .await?;

    Ok(confirming.map(|_| id))
}
