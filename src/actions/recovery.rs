use laravel::db::{self, Json};
use laravel::model::{create, update};
use laravel::prelude::*;
use serde::Serialize;
use serde_json::json;
use webauthn_rs::prelude::Passkey as Credential;

use crate::actions::passkeys::PasskeyRefused;
use crate::actions::{pairing, sessions};
use crate::models::{Community, EnrolmentGrant, GrantKind, Passkey, Person, SecurityEvent, SecurityEventKind};
use crate::services::RecoveryAccount;
use crate::support::secrets;

pub const COOKIE: &str = "ground_recovery";
pub const GRANT_MINUTES: i64 = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Status {
    Waiting {
        reference: String,
    },
    Approved {
        reference: String,
        name: String,
        email: String,
    },
}

pub struct NewRequest {
    pub secret: String,
    pub reference: String,
}

pub enum Approval {
    Approved,
    PersonNotFound,
    RequestNotFound,
    NotSetUp,
}

pub enum Completion {
    Recovered { started_at: i64 },
    Gone,
}

pub async fn request() -> laravel::Result<NewRequest> {
    EnrolmentGrant::query()
        .filter(
            EnrolmentGrant::kind.eq(GrantKind::Recovery)
                & EnrolmentGrant::used_at.is_null()
                & EnrolmentGrant::expires_at.lt(laravel::now()),
        )
        .delete()
        .await?;

    loop {
        let secret = secrets::random();
        let reference = EnrolmentGrant::new_reference();

        let created = create!(EnrolmentGrant {
            kind: GrantKind::Recovery,
            secret_digest: secrets::digest(&secret),
            reference: &reference,
            expires_at: laravel::now() + GRANT_MINUTES.minutes(),
        })
        .await;

        match created {
            Ok(_) => return Ok(NewRequest { secret, reference }),
            Err(error) if db::is_unique_violation(&error) => continue,
            Err(error) => return Err(error),
        }
    }
}

pub async fn status(secret: Option<&str>) -> laravel::Result<Option<Status>> {
    let Some(grant) = live_grant(secret).await? else {
        return Ok(None);
    };
    let reference = grant.reference.unwrap_or_default();

    let Some(person_id) = grant.person_id else {
        return Ok(Some(Status::Waiting { reference }));
    };
    let Some(person) = Person::active(person_id).await? else {
        return Ok(None);
    };

    Ok(Some(Status::Approved {
        reference,
        name: person.name().to_owned(),
        email: person.email,
    }))
}

pub async fn approved_grant(secret: Option<&str>) -> laravel::Result<Option<(EnrolmentGrant, Person)>> {
    let Some(grant) = live_grant(secret).await? else {
        return Ok(None);
    };
    let Some(person_id) = grant.person_id else {
        return Ok(None);
    };
    let Some(person) = Person::active(person_id).await? else {
        return Ok(None);
    };

    Ok(Some((grant, person)))
}

pub async fn approve(email: &str, reference: &str) -> laravel::Result<Approval> {
    if !Community::exists().await? {
        return Ok(Approval::NotSetUp);
    }

    let email = email.trim();
    let normalized = EnrolmentGrant::normalize_reference(reference);

    db::transaction(async |_| {
        let Some(person) = Person::query()
            .filter(db::raw!("lower(email) = lower({email})") & Person::removed_at.is_null())
            .shared_lock()
            .first()
            .await?
        else {
            return Ok(Approval::PersonNotFound);
        };

        let approved = update!(EnrolmentGrant::query().filter(
            EnrolmentGrant::kind.eq(GrantKind::Recovery)
                & EnrolmentGrant::reference.eq(&normalized)
                & EnrolmentGrant::approved_at.is_null()
                & EnrolmentGrant::used_at.is_null()
                & EnrolmentGrant::expires_at.gt(laravel::now())
        ) {
            person_id: person.member_id,
            approved_at: laravel::now(),
        })
        .await?;

        Ok(if approved == 1 {
            Approval::Approved
        } else {
            Approval::RequestNotFound
        })
    })
    .await
}

pub async fn complete(
    secret: &str,
    session_id: &str,
    account: &RecoveryAccount,
    credential: &Credential,
) -> laravel::Result<Completion> {
    db::transaction(async |_| {
        let Some(mut person) = Person::query()
            .with(Person::member)
            .filter(Person::member_id.eq(account.person_id) & Person::removed_at.is_null())
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Completion::Gone);
        };

        let now = laravel::now().timestamp();
        let Some(mut grant) = EnrolmentGrant::query()
            .filter(
                EnrolmentGrant::id.eq(account.grant_id)
                    & EnrolmentGrant::kind.eq(GrantKind::Recovery)
                    & EnrolmentGrant::person_id.eq(person.member_id)
                    & EnrolmentGrant::secret_digest.eq(secrets::digest(secret))
                    & EnrolmentGrant::approved_at.is_not_null()
                    & EnrolmentGrant::used_at.is_null()
                    & EnrolmentGrant::expires_at.gt(now),
            )
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Completion::Gone);
        };

        let replaced: Vec<serde_json::Value> = Passkey::query()
            .filter(Passkey::person_id.eq(person.member_id))
            .order_by(Passkey::id.asc())
            .get()
            .await?
            .into_iter()
            .map(|passkey| json!({ "passkey": passkey.id, "name": passkey.name }))
            .collect();

        Passkey::query()
            .filter(Passkey::person_id.eq(person.member_id))
            .delete()
            .await?;

        let passkey = create!(Passkey {
            person_id: person.member_id,
            credential_id: credential.cred_id().to_vec(),
            credential: Json(credential.clone()),
        })
        .await
        .map_err(|error| {
            if db::is_unique_violation(&error) {
                PasskeyRefused.into()
            } else {
                error
            }
        })?;

        pairing::cancel_by_console(person.member_id, now).await?;

        EnrolmentGrant::query()
            .filter(
                EnrolmentGrant::kind.eq(GrantKind::Recovery)
                    & EnrolmentGrant::person_id.eq(person.member_id)
                    & EnrolmentGrant::id.ne(grant.id)
                    & EnrolmentGrant::used_at.is_null(),
            )
            .delete()
            .await?;

        update!(grant { used_at: now }).await?;

        sessions::end_others(&mut person, session_id, now).await?;

        SecurityEvent::by_console_about(
            person.member_id,
            SecurityEventKind::AccountRecovered,
            json!({ "passkey": passkey.id, "replaced": replaced }),
        )
        .await?;

        let started_at = sessions::admit(&person, sessions::Through::NewPasskey(passkey.id))
            .await?
            .or_abort(404)?;

        Ok(Completion::Recovered { started_at })
    })
    .await
}

pub async fn cancel(secret: &str, reference: &str) -> laravel::Result<bool> {
    let removed = EnrolmentGrant::query()
        .filter(
            EnrolmentGrant::kind.eq(GrantKind::Recovery)
                & EnrolmentGrant::secret_digest.eq(secrets::digest(secret))
                & EnrolmentGrant::reference.eq(reference)
                & EnrolmentGrant::used_at.is_null(),
        )
        .delete()
        .await?;

    Ok(removed == 1)
}

pub async fn cancel_for(person_id: i64) -> laravel::Result<()> {
    EnrolmentGrant::query()
        .filter(
            EnrolmentGrant::kind.eq(GrantKind::Recovery)
                & EnrolmentGrant::person_id.eq(person_id)
                & EnrolmentGrant::used_at.is_null(),
        )
        .delete()
        .await?;

    Ok(())
}

async fn live_grant(secret: Option<&str>) -> laravel::Result<Option<EnrolmentGrant>> {
    let Some(secret) = secret else {
        return Ok(None);
    };
    if !Community::exists().await? {
        return Ok(None);
    }

    EnrolmentGrant::query()
        .filter(
            EnrolmentGrant::kind.eq(GrantKind::Recovery)
                & EnrolmentGrant::secret_digest.eq(secrets::digest(secret))
                & EnrolmentGrant::used_at.is_null()
                & EnrolmentGrant::expires_at.gt(laravel::now()),
        )
        .first()
        .await
}
