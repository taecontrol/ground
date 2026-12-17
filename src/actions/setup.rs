use laravel::db::{self, Json};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;
use webauthn_rs::prelude::Passkey as Credential;

use crate::models::{
    Community, EnrolmentGrant, GrantKind, Member, MemberKind, Passkey, Person, SecurityEvent, SecurityEventKind,
};
use crate::services::SetupAccount;
use crate::support::secrets;

pub const COOKIE: &str = "ground_setup";
pub const GRANT_MINUTES: i64 = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Status {
    Waiting { reference: String, expires_at: Timestamp },
    Approved { reference: String, expires_at: Timestamp },
}

pub struct NewRequest {
    pub secret: String,
    pub reference: String,
    pub expires_at: Timestamp,
}

pub enum Approval {
    Approved,
    AlreadyApproved,
    NotFound,
    AlreadySetUp,
}

pub async fn request() -> laravel::Result<NewRequest> {
    loop {
        let secret = secrets::random();
        let reference = EnrolmentGrant::new_reference();

        let created = db::transaction(async |_| {
            create!(EnrolmentGrant {
                kind: GrantKind::Setup,
                secret_digest: secrets::digest(&secret),
                reference: &reference,
                webauthn_user_handle: Some(Uuid::new_v4()),
                expires_at: laravel::now() + GRANT_MINUTES.minutes(),
            })
            .await
        })
        .await;

        match created {
            Ok(grant) => {
                return Ok(NewRequest {
                    secret,
                    reference,
                    expires_at: grant.expires_at,
                });
            }
            Err(error) if db::is_unique_violation(&error) => continue,
            Err(error) => return Err(error),
        }
    }
}

pub async fn replace(secret: &str, reference: &str) -> laravel::Result<Option<NewRequest>> {
    db::transaction(async |_| {
        let expired = update!(EnrolmentGrant::query().filter(
            EnrolmentGrant::kind.eq(GrantKind::Setup)
                & EnrolmentGrant::secret_digest.eq(secrets::digest(secret))
                & EnrolmentGrant::reference.eq(reference)
                & EnrolmentGrant::approved_at.is_null()
                & EnrolmentGrant::used_at.is_null()
                & EnrolmentGrant::expires_at.gt(laravel::now())
        ) {
            expires_at: laravel::now(),
        })
        .await?;
        if expired == 0 {
            return Ok(None);
        }

        Ok(Some(request().await?))
    })
    .await
}

pub async fn status(secret: Option<&str>) -> laravel::Result<Option<Status>> {
    let Some(grant) = live_grant(secret).await? else {
        return Ok(None);
    };
    let reference = grant.reference.unwrap_or_default();

    Ok(Some(match grant.approved_at {
        Some(_) => Status::Approved {
            reference,
            expires_at: grant.expires_at,
        },
        None => Status::Waiting {
            reference,
            expires_at: grant.expires_at,
        },
    }))
}

pub async fn approved_grant(secret: Option<&str>) -> laravel::Result<Option<EnrolmentGrant>> {
    Ok(live_grant(secret).await?.filter(|grant| grant.approved_at.is_some()))
}

pub async fn approve(reference: &str) -> laravel::Result<Approval> {
    if Community::exists().await? {
        return Ok(Approval::AlreadySetUp);
    }

    db::transaction(async |_| {
        let Some(mut grant) = EnrolmentGrant::query()
            .filter(
                EnrolmentGrant::kind.eq(GrantKind::Setup)
                    & EnrolmentGrant::reference.eq(EnrolmentGrant::normalize_reference(reference))
                    & EnrolmentGrant::used_at.is_null(),
            )
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Approval::NotFound);
        };
        let now = Timestamp::from(laravel::now());
        if grant.expires_at <= now {
            return Ok(Approval::NotFound);
        }
        if grant.approved_at.is_some() {
            return Ok(Approval::AlreadyApproved);
        }

        update!(grant { approved_at: now }).await?;
        Ok(Approval::Approved)
    })
    .await
}

pub async fn complete(
    secret: Option<&str>,
    account: &SetupAccount,
    credential: &Credential,
) -> laravel::Result<Option<Person>> {
    let Some(secret) = secret else {
        return Ok(None);
    };

    db::transaction(async |_| {
        let Some(mut grant) = EnrolmentGrant::query()
            .filter(
                EnrolmentGrant::id.eq(account.grant_id)
                    & EnrolmentGrant::kind.eq(GrantKind::Setup)
                    & EnrolmentGrant::secret_digest.eq(secrets::digest(secret))
                    & EnrolmentGrant::approved_at.is_not_null()
                    & EnrolmentGrant::used_at.is_null()
                    & EnrolmentGrant::expires_at.gt(laravel::now()),
            )
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(None);
        };

        let community = db::transaction(async |_| {
            create!(Community {
                name: &account.community
            })
            .await
        })
        .await;
        match community {
            Ok(_) => {}
            Err(error) if db::is_unique_violation(&error) => return Ok(None),
            Err(error) => return Err(error),
        }

        let person = create!(Person {
            member: Member {
                kind: MemberKind::Person,
                name: &account.name,
            },
            email: &account.email,
            webauthn_user_handle: account.user_handle,
            is_admin: true,
        })
        .await?;

        create!(Passkey {
            person_id: person.member_id,
            credential_id: credential.cred_id().to_vec(),
            credential: Json(credential.clone()),
        })
        .await?;

        update!(grant {
            used_at: laravel::now()
        })
        .await?;

        SecurityEvent::by_console(person.member_id, SecurityEventKind::AccountCreated).await?;

        Ok(Some(person))
    })
    .await
}

async fn live_grant(secret: Option<&str>) -> laravel::Result<Option<EnrolmentGrant>> {
    let Some(secret) = secret else {
        return Ok(None);
    };
    if Community::exists().await? {
        return Ok(None);
    }

    EnrolmentGrant::query()
        .filter(
            EnrolmentGrant::kind.eq(GrantKind::Setup)
                & EnrolmentGrant::secret_digest.eq(secrets::digest(secret))
                & EnrolmentGrant::used_at.is_null()
                & EnrolmentGrant::expires_at.gt(laravel::now()),
        )
        .first()
        .await
}
