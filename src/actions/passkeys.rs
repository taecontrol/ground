use laravel::db::{self, Json};
use laravel::errors::Status;
use laravel::model::{create, update};
use laravel::time::Timestamp;
use serde::Serialize;
use serde_json::json;
use webauthn_rs::prelude::{AuthenticationResult, Passkey as Credential};

use crate::access::{Confirmation, Operation, Permit, Refusal, Rule, Stamp};
use crate::actions::pairing;
use crate::models::{PairingLink, Passkey, Person, SecurityEvent, SecurityEventKind};
use crate::services::{Addition, KeyOwner};

pub const NAME_LIMIT: usize = 60;

#[derive(Debug, thiserror::Error, Status)]
#[error("The passkey was not created.")]
#[status(422)]
pub struct PasskeyRefused;

#[derive(Serialize)]
pub struct Keyring {
    pub passkeys: Vec<ListedPasskey>,
    pub link: Option<PendingPairing>,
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

pub struct OwnKeyring;

impl Operation for OwnKeyring {
    type Output = Keyring;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Keyring> {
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

        Ok(Keyring {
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

pub struct RenamePasskey {
    pub passkey: i64,
    pub name: String,
}

impl Operation for RenamePasskey {
    type Output = ();

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let Some(mut passkey) = Passkey::query()
            .filter(Passkey::id.eq(self.passkey) & Passkey::person_id.eq(stamp.author()))
            .lock_for_update()
            .first()
            .await?
        else {
            return Err(Refusal::NotFound.into());
        };
        let earlier = passkey.name.clone();
        if earlier.as_deref() == Some(self.name.as_str()) {
            return Ok(());
        }

        update!(passkey { name: &self.name }).await?;
        SecurityEvent::by_person_about(
            stamp.author(),
            SecurityEventKind::PasskeyRenamed,
            stamp.author(),
            stamp.client(),
            json!({ "passkey": passkey.id, "from": earlier, "to": self.name }),
        )
        .await
    }
}

pub struct RemovePasskey {
    pub passkey: i64,
}

impl Operation for RemovePasskey {
    type Output = ();

    const RULE: Rule = Rule::Anyone;
    const CHANGES_SIGN_IN: bool = true;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut actor = permit.actor().clone();
        let own = Passkey::query()
            .filter(Passkey::person_id.eq(actor.member_id))
            .lock_for_update()
            .get()
            .await?;
        let is_the_only_one = own.len() == 1;
        let Some(removed) = own.into_iter().find(|passkey| passkey.id == self.passkey) else {
            return Err(Refusal::NotFound.into());
        };
        if is_the_only_one {
            return Err(Refusal::OnlyPasskey.into());
        }

        let detail = json!({
            "passkey": removed.id,
            "name": removed.name,
            "created_at": removed.created_at,
            "last_used_at": removed.last_used_at,
        });
        removed.delete().await?;
        update!(actor {
            sessions_ended_at: stamp.at(),
            kept_session: permit.session(),
        })
        .await?;
        pairing::cancel(actor.member_id, stamp).await?;
        SecurityEvent::by_person_about(
            actor.member_id,
            SecurityEventKind::PasskeyRemoved,
            stamp.author(),
            stamp.client(),
            detail,
        )
        .await
    }
}

pub struct BeginAddition {
    pub name: String,
}

impl Operation for BeginAddition {
    type Output = (KeyOwner, Addition);

    const RULE: Rule = Rule::Anyone;
    const CONFIRMATION: Confirmation = Confirmation::Checked;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<(KeyOwner, Addition)> {
        let addition = Addition {
            person_id: permit.actor().member_id,
            name: self.name,
        };

        Ok((owner(permit.actor()).await?, addition))
    }
}

pub struct AddPasskey {
    pub credential: Credential,
    pub addition: Addition,
}

impl Operation for AddPasskey {
    type Output = ();

    const RULE: Rule = Rule::Anyone;
    const CHANGES_SIGN_IN: bool = true;
    const CONFIRMATION: Confirmation = Confirmation::Spent;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        if self.addition.person_id != permit.actor().member_id {
            return Err(Refusal::NotFound.into());
        }

        enrol(&self.credential, &self.addition.name, "account", permit.stamp()).await?;

        Ok(())
    }
}

pub async fn enrol(credential: &Credential, name: &str, through: &str, stamp: Stamp) -> laravel::Result<Passkey> {
    let passkey = create!(Passkey {
        person_id: stamp.author(),
        credential_id: credential.cred_id().to_vec(),
        credential: Json(credential.clone()),
        name: Some(name),
    })
    .await
    .map_err(|error| {
        if db::is_unique_violation(&error) {
            PasskeyRefused.into()
        } else {
            error
        }
    })?;
    SecurityEvent::by_person_about(
        stamp.author(),
        SecurityEventKind::PasskeyAdded,
        stamp.author(),
        stamp.client(),
        json!({ "passkey": passkey.id, "name": name, "through": through }),
    )
    .await?;

    Ok(passkey)
}

pub async fn owner(person: &Person) -> laravel::Result<KeyOwner> {
    let passkeys = Passkey::query()
        .filter(Passkey::person_id.eq(person.member_id))
        .get()
        .await?;

    Ok(KeyOwner {
        user_handle: person.webauthn_user_handle,
        email: person.email.clone(),
        name: person.name().to_owned(),
        credentials: passkeys.into_iter().map(|passkey| passkey.credential.0).collect(),
    })
}

pub async fn record_use(mut passkey: Passkey, result: &AuthenticationResult) -> laravel::Result<serde_json::Value> {
    let earlier = passkey.last_used_at;
    let mut credential = passkey.credential.0.clone();
    credential.update_credential(result);
    update!(passkey {
        credential: Json(credential),
        last_used_at: laravel::now(),
    })
    .await?;

    Ok(json!({ "passkey": passkey.id, "used_before": earlier }))
}
