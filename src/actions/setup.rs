use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use laravel::db::{self, Json};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use rand::Rng;
use serde::Serialize;
use sha2::{Digest, Sha256};
use webauthn_rs::prelude::Passkey as Credential;

use crate::models::{
    Community, EnrolmentGrant, GrantKind, Member, MemberKind, Passkey, Person, SecurityActor, SecurityEvent,
    SecurityEventKind,
};
use crate::services::SetupAccount;

pub const COOKIE: &str = "ground_setup";
pub const GRANT_MINUTES: i64 = 60;

const REFERENCE_ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Status {
    Waiting { reference: String },
    Approved { reference: String },
}

pub struct NewRequest {
    pub secret: String,
    pub reference: String,
}

pub enum Approval {
    Approved,
    NotFound,
    AlreadySetUp,
}

pub async fn request() -> laravel::Result<NewRequest> {
    loop {
        let secret = random_secret();
        let reference = random_reference();

        let created = create!(EnrolmentGrant {
            kind: GrantKind::Setup,
            secret_digest: digest(&secret),
            reference: &reference,
            webauthn_user_handle: Uuid::new_v4(),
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

    Ok(Some(match grant.approved_at {
        Some(_) => Status::Approved { reference },
        None => Status::Waiting { reference },
    }))
}

pub async fn approved_grant(secret: Option<&str>) -> laravel::Result<Option<EnrolmentGrant>> {
    Ok(live_grant(secret).await?.filter(|grant| grant.approved_at.is_some()))
}

pub async fn approve(reference: &str) -> laravel::Result<Approval> {
    if Community::exists().await? {
        return Ok(Approval::AlreadySetUp);
    }

    let approved = update!(EnrolmentGrant::query().filter(
        EnrolmentGrant::kind.eq(GrantKind::Setup)
            & EnrolmentGrant::reference.eq(normalize_reference(reference))
            & EnrolmentGrant::approved_at.is_null()
            & EnrolmentGrant::used_at.is_null()
            & EnrolmentGrant::expires_at.gt(laravel::now())
    ) {
        approved_at: laravel::now(),
    })
    .await?;

    Ok(if approved == 1 {
        Approval::Approved
    } else {
        Approval::NotFound
    })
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
                    & EnrolmentGrant::secret_digest.eq(digest(secret))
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

        SecurityEvent::record(
            person.member_id,
            SecurityEventKind::AccountCreated,
            SecurityActor::Console,
        )
        .await?;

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
                & EnrolmentGrant::secret_digest.eq(digest(secret))
                & EnrolmentGrant::used_at.is_null()
                & EnrolmentGrant::expires_at.gt(laravel::now()),
        )
        .first()
        .await
}

fn digest(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

fn random_secret() -> String {
    let bytes: [u8; 32] = rand::rng().random();
    URL_SAFE_NO_PAD.encode(bytes)
}

fn random_reference() -> String {
    let mut rng = rand::rng();
    let mut pick = || REFERENCE_ALPHABET[rng.random_range(0..REFERENCE_ALPHABET.len())] as char;
    let first: String = (0..3).map(|_| pick()).collect();
    let second: String = (0..3).map(|_| pick()).collect();

    format!("{first}-{second}")
}

fn normalize_reference(reference: &str) -> String {
    let characters: String = reference
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|character| character.to_ascii_uppercase())
        .collect();

    match characters.len() {
        6 => format!("{}-{}", &characters[..3], &characters[3..]),
        _ => characters,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn references_read_the_same_however_the_operator_types_them() {
        assert_eq!(normalize_reference("k7q-4mx"), "K7Q-4MX");
        assert_eq!(normalize_reference(" K7Q4MX "), "K7Q-4MX");
        assert_eq!(normalize_reference("K7Q-4MX-1"), "K7Q4MX1");
    }

    #[test]
    fn references_avoid_characters_that_read_alike() {
        for _ in 0..200 {
            let reference = random_reference();
            assert_eq!(reference.len(), 7);
            assert!(!reference.contains(['0', 'O', '1', 'I', 'L']));
        }
    }
}
