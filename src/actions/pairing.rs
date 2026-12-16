use laravel::db;
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde_json::json;
use webauthn_rs::prelude::Passkey as Credential;

use crate::access::{Confirmation, Operation, Permit, Refusal, Rule, Stamp};
use crate::actions::passkeys;
use crate::models::{PairingLink, Person, SecurityEvent, SecurityEventKind};
use crate::services::Pairing;
use crate::support::secrets;

pub const TOKEN_HEADER: &str = "x-ground-pairing";
pub const VALID_MINUTES: i64 = 15;

pub struct NewPairingLink {
    pub id: i64,
    pub token: String,
    pub expires_at: Timestamp,
}

pub struct CreatePairingLink {
    pub name: String,
}

impl Operation for CreatePairingLink {
    type Output = NewPairingLink;

    const RULE: Rule = Rule::Anyone;
    const CHANGES_SIGN_IN: bool = true;
    const CONFIRMATION: Confirmation = Confirmation::Spent;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<NewPairingLink> {
        let stamp = permit.stamp();
        cancel(stamp.author(), stamp).await?;

        let token = secrets::random();
        let link = create!(PairingLink {
            token_digest: secrets::digest(&token),
            person_id: stamp.author(),
            name: &self.name,
            expires_at: stamp.at() + VALID_MINUTES.minutes(),
        })
        .await?;
        SecurityEvent::by_person_about(
            stamp.author(),
            SecurityEventKind::PairingLinkCreated,
            stamp.author(),
            stamp.client(),
            json!({ "pairing_link": link.id, "name": link.name }),
        )
        .await?;

        Ok(NewPairingLink {
            id: link.id,
            token,
            expires_at: link.expires_at,
        })
    }
}

pub struct CancelPairingLink {
    pub link: i64,
}

impl Operation for CancelPairingLink {
    type Output = ();

    const RULE: Rule = Rule::Anyone;
    const CHANGES_SIGN_IN: bool = true;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let own = PairingLink::query()
            .filter(PairingLink::id.eq(self.link) & PairingLink::person_id.eq(stamp.author()))
            .first()
            .await?;
        if own.is_none() {
            return Err(Refusal::NotFound.into());
        }

        cancel(stamp.author(), stamp).await
    }
}

pub async fn cancel(person: i64, stamp: Stamp) -> laravel::Result<()> {
    let Some(detail) = delete_pending(person, stamp.at()).await? else {
        return Ok(());
    };

    SecurityEvent::by_person_about(
        person,
        SecurityEventKind::PairingLinkCancelled,
        stamp.author(),
        stamp.client(),
        detail,
    )
    .await
}

pub async fn cancel_by_console(person: i64, at: Timestamp) -> laravel::Result<()> {
    let Some(detail) = delete_pending(person, at).await? else {
        return Ok(());
    };

    SecurityEvent::by_console_about(person, SecurityEventKind::PairingLinkCancelled, detail).await
}

async fn delete_pending(person: i64, at: Timestamp) -> laravel::Result<Option<serde_json::Value>> {
    let Some(link) = PairingLink::query()
        .filter(PairingLink::person_id.eq(person))
        .lock_for_update()
        .first()
        .await?
    else {
        return Ok(None);
    };
    let detail = json!({ "pairing_link": link.id, "name": link.name });
    let pending = link.expires_at > at;
    link.delete().await?;

    Ok(pending.then_some(detail))
}

pub struct Opened {
    pub link: PairingLink,
    pub owner: Person,
}

pub async fn pending(token: Option<&str>) -> laravel::Result<Option<Opened>> {
    let Some(token) = token else {
        return Ok(None);
    };
    let Some(link) = PairingLink::query()
        .filter(PairingLink::token_digest.eq(secrets::digest(token)) & PairingLink::expires_at.gt(laravel::now()))
        .first()
        .await?
    else {
        return Ok(None);
    };

    Ok(Person::active(link.person_id)
        .await?
        .map(|owner| Opened { link, owner }))
}

pub enum Redemption {
    Paired { person: Box<Person>, passkey: i64 },
    Gone,
}

pub async fn redeem(token: &str, pairing: &Pairing, credential: &Credential) -> laravel::Result<Redemption> {
    db::transaction(async |_| {
        let opened = PairingLink::id.eq(pairing.link_id) & PairingLink::token_digest.eq(secrets::digest(token));
        let Some(link) = PairingLink::query().filter(opened.clone()).first().await? else {
            return Ok(Redemption::Gone);
        };
        let Some(person) = Person::query()
            .with(Person::member)
            .filter(Person::member_id.eq(link.person_id) & Person::removed_at.is_null())
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Redemption::Gone);
        };
        let at = laravel::now().timestamp();
        let Some(link) = PairingLink::query()
            .filter(opened & PairingLink::person_id.eq(person.member_id) & PairingLink::expires_at.gt(at))
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Redemption::Gone);
        };

        let passkey = passkeys::enrol(credential, &link.name, "pairing_link", Stamp::by(&person, at)).await?;
        link.delete().await?;

        Ok(Redemption::Paired {
            person: Box::new(person),
            passkey: passkey.id,
        })
    })
    .await
}
