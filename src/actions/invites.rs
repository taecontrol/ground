use laravel::db;
use laravel::errors::Status;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::Timestamp;
use webauthn_rs::prelude::Passkey as Credential;

use crate::access::{Operation, Permit, Refusal, Rule};
use crate::models::{Client, Invite, Member, MemberKind, Passkey, Person, SecurityEvent, SecurityEventKind};
use crate::services::JoinAccount;
use crate::support::secrets;

pub const TOKEN_HEADER: &str = "x-ground-invite";
pub const VALID_DAYS: i64 = 7;

pub struct NewInvite {
    pub token: String,
    pub expires_at: Timestamp,
}

pub struct CreateInvite;

impl Operation for CreateInvite {
    type Output = NewInvite;

    const RULE: Rule = Rule::Admins;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<NewInvite> {
        let stamp = permit.stamp();
        let token = secrets::random();
        let invite = create!(Invite {
            token_digest: secrets::digest(&token),
            created_by: stamp.author(),
            created_through: stamp.client(),
            expires_at: stamp.at() + (VALID_DAYS * 24).hours(),
        })
        .await?;

        Ok(NewInvite {
            token,
            expires_at: invite.expires_at,
        })
    }
}

pub struct RevokeInvite {
    pub invite: i64,
}

impl Operation for RevokeInvite {
    type Output = ();

    const RULE: Rule = Rule::Admins;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let Some(mut invite) = Invite::query()
            .filter(Invite::id.eq(self.invite) & Invite::used_at.is_null() & Invite::revoked_at.is_null())
            .lock_for_update()
            .first()
            .await?
        else {
            return Err(Refusal::NotFound.into());
        };
        if invite.expires_at <= stamp.at() {
            return Err(Refusal::NotFound.into());
        }

        update!(invite {
            revoked_at: stamp.at(),
            revoked_by: stamp.author(),
            revoked_through: stamp.client(),
        })
        .await?;

        Ok(())
    }
}

#[derive(Debug, thiserror::Error, Status)]
#[error("A person in this community already uses this email.")]
#[status(409)]
pub struct EmailTaken;

pub enum Redemption {
    Joined(Box<Person>),
    Gone,
    EmailTaken,
    PasskeyRefused,
}

pub async fn pending(token: Option<&str>) -> laravel::Result<Option<Invite>> {
    let Some(token) = token else {
        return Ok(None);
    };

    Invite::query()
        .filter(
            Invite::token_digest.eq(secrets::digest(token))
                & Invite::used_at.is_null()
                & Invite::revoked_at.is_null()
                & Invite::expires_at.gt(laravel::now()),
        )
        .first()
        .await
}

pub async fn email_is_taken(email: &str) -> laravel::Result<bool> {
    let person = Person::query()
        .filter(db::raw!("lower(email) = lower({email})") & Person::removed_at.is_null())
        .first()
        .await?;

    Ok(person.is_some())
}

pub async fn redeem(token: &str, account: &JoinAccount, credential: &Credential) -> laravel::Result<Redemption> {
    db::transaction(async |_| {
        let Some(mut invite) = Invite::query()
            .filter(
                Invite::id.eq(account.invite_id)
                    & Invite::token_digest.eq(secrets::digest(token))
                    & Invite::used_at.is_null()
                    & Invite::revoked_at.is_null(),
            )
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Redemption::Gone);
        };
        let now = laravel::now().timestamp();
        if invite.expires_at <= now {
            return Ok(Redemption::Gone);
        }

        let mut refused = None;
        let enrolled = db::transaction(async |_| {
            let person = create!(Person {
                member: Member {
                    kind: MemberKind::Person,
                    name: &account.name,
                },
                email: &account.email,
                webauthn_user_handle: account.user_handle,
            })
            .await
            .inspect_err(|error| {
                if db::is_unique_violation(error) {
                    refused = Some(Redemption::EmailTaken);
                }
            })?;

            create!(Passkey {
                person_id: person.member_id,
                credential_id: credential.cred_id().to_vec(),
                credential: db::Json(credential.clone()),
            })
            .await
            .inspect_err(|error| {
                if db::is_unique_violation(error) {
                    refused = Some(Redemption::PasskeyRefused);
                }
            })?;

            Ok(person)
        })
        .await;
        let person = match enrolled {
            Ok(person) => person,
            Err(error) => return refused.ok_or(error),
        };

        update!(invite {
            used_at: now,
            used_by: person.member_id,
        })
        .await?;
        SecurityEvent::by_person(
            person.member_id,
            SecurityEventKind::AccountCreated,
            person.member_id,
            Client::Web,
        )
        .await?;

        Ok(Redemption::Joined(Box::new(person)))
    })
    .await
}
