use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::model::update;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{Operation, Permit, Refusal, Rule, Stamp};
use crate::actions::{pairing, recovery};
use crate::models::{Invite, Person, SecurityEvent, SecurityEventKind};

#[derive(Serialize)]
pub struct Standing {
    pub is_admin: bool,
    pub only_admin: bool,
    pub alone: bool,
}

pub struct OwnStanding;

impl Operation for OwnStanding {
    type Output = Standing;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Standing> {
        let (people, admins): (i64, i64) = db::table("people")
            .filter(Person::removed_at.is_null())
            .select((col("*").count(), db::raw!("count(*) filter (where is_admin)")))
            .sole()
            .await?;
        let is_admin = permit.actor().is_admin;

        Ok(Standing {
            is_admin,
            only_admin: is_admin && admins == 1,
            alone: people == 1,
        })
    }
}

#[derive(Serialize)]
pub struct Listing {
    pub is_admin: bool,
    pub only_admin: bool,
    pub alone: bool,
    pub people: Vec<Listed>,
    pub agents: Vec<super::agents::Listed>,
    pub spaces: Vec<super::agents::Available>,
    pub links: Option<Vec<PendingLink>>,
    pub former: Option<Vec<Former>>,
}

#[derive(Serialize)]
pub struct Listed {
    pub id: i64,
    pub name: String,
    pub is_admin: bool,
    pub is_you: bool,
    pub email: Option<String>,
}

#[derive(Serialize)]
pub struct PendingLink {
    pub id: i64,
    pub created_by: String,
    pub created_at: Timestamp,
    pub expires_at: Timestamp,
}

#[derive(Serialize)]
pub struct Former {
    pub id: i64,
    pub name: String,
    pub ended_at: Timestamp,
    pub removed_by: Option<String>,
}

pub struct Directory;

impl Operation for Directory {
    type Output = Listing;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Listing> {
        let viewer = permit.actor();
        let everyone = Person::query().with(Person::member);
        let everyone = if viewer.is_admin {
            everyone.get().await?
        } else {
            everyone.filter(Person::removed_at.is_null()).get().await?
        };
        let names: HashMap<i64, &str> = everyone
            .iter()
            .map(|person| (person.member_id, person.name()))
            .collect();

        let mut people: Vec<Listed> = everyone
            .iter()
            .filter(|person| person.removed_at.is_none())
            .map(|person| Listed {
                id: person.member_id,
                name: person.name().to_owned(),
                is_admin: person.is_admin,
                is_you: person.member_id == viewer.member_id,
                email: viewer.is_admin.then(|| person.email.clone()),
            })
            .collect();
        people.sort_by_key(|person| person.name.to_lowercase());
        let admins = people.iter().filter(|person| person.is_admin).count();

        let mut former: Vec<Former> = everyone
            .iter()
            .filter_map(|person| {
                let ended_at = person.removed_at?;
                let removed_by = person.removed_by.filter(|by| *by != person.member_id);

                Some(Former {
                    id: person.member_id,
                    name: person.name().to_owned(),
                    ended_at,
                    removed_by: removed_by.and_then(|by| names.get(&by).map(|name| (*name).to_owned())),
                })
            })
            .collect();
        former.sort_by_key(|person| std::cmp::Reverse(person.ended_at));

        let links = if viewer.is_admin {
            let pending = Invite::query()
                .filter(
                    Invite::used_at.is_null()
                        & Invite::revoked_at.is_null()
                        & Invite::expires_at.gt(permit.stamp().at()),
                )
                .order_by(Invite::id.desc())
                .get()
                .await?;

            Some(
                pending
                    .into_iter()
                    .map(|invite| PendingLink {
                        id: invite.id,
                        created_by: names.get(&invite.created_by).copied().unwrap_or_default().to_owned(),
                        created_at: invite.created_at,
                        expires_at: invite.expires_at,
                    })
                    .collect(),
            )
        } else {
            None
        };

        let (agents, spaces) = super::agents::directory(&permit).await?;
        Ok(Listing {
            agents,
            spaces,
            is_admin: viewer.is_admin,
            only_admin: viewer.is_admin && admins == 1,
            alone: people.len() == 1 && former.is_empty(),
            people,
            links,
            former: viewer.is_admin.then_some(former),
        })
    }
}

pub struct GrantAdmin {
    pub person: i64,
}

impl Operation for GrantAdmin {
    type Output = ();

    const RULE: Rule = Rule::Admins;
    const CHANGES_MEMBERSHIP: bool = true;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut person = locked(self.person).await?;
        if person.is_admin {
            return Ok(());
        }

        update!(person { is_admin: true }).await?;
        SecurityEvent::by_person(
            person.member_id,
            SecurityEventKind::AdminGranted,
            stamp.author(),
            stamp.client(),
        )
        .await
    }
}

pub struct RevokeAdmin {
    pub person: i64,
}

impl Operation for RevokeAdmin {
    type Output = ();

    const RULE: Rule = Rule::Admins;
    const CHANGES_MEMBERSHIP: bool = true;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut person = locked(self.person).await?;
        if !person.is_admin {
            return Ok(());
        }
        keep_an_admin().await?;

        update!(person { is_admin: false }).await?;
        SecurityEvent::by_person(
            person.member_id,
            SecurityEventKind::AdminRevoked,
            stamp.author(),
            stamp.client(),
        )
        .await
    }
}

pub struct RemovePerson {
    pub person: i64,
}

impl Operation for RemovePerson {
    type Output = ();

    const RULE: Rule = Rule::Admins;
    const CHANGES_MEMBERSHIP: bool = true;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        if self.person == permit.actor().member_id {
            return Err(Refusal::NotFound.into());
        }

        end(locked(self.person).await?, permit.stamp()).await
    }
}

pub struct Leave {
    pub person: i64,
}

impl Operation for Leave {
    type Output = ();

    const RULE: Rule = Rule::Anyone;
    const CHANGES_MEMBERSHIP: bool = true;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<()> {
        if self.person != permit.actor().member_id {
            return Err(Refusal::NotFound.into());
        }

        end(permit.actor().clone(), permit.stamp()).await
    }
}

async fn locked(person: i64) -> laravel::Result<Person> {
    Person::query()
        .filter(Person::member_id.eq(person) & Person::removed_at.is_null())
        .lock_for_update()
        .first()
        .await?
        .ok_or_else(|| Refusal::NotFound.into())
}

async fn keep_an_admin() -> laravel::Result<()> {
    let admins = Person::query()
        .filter(Person::is_admin.eq(true) & Person::removed_at.is_null())
        .count()
        .await?;
    if admins <= 1 {
        return Err(Refusal::OnlyAdmin.into());
    }

    Ok(())
}

async fn end(mut person: Person, stamp: Stamp) -> laravel::Result<()> {
    if person.is_admin {
        keep_an_admin().await?;
    }

    update!(person {
        removed_at: stamp.at(),
        removed_by: stamp.author(),
        removed_through: stamp.client(),
    })
    .await?;
    db::table("sessions")
        .filter(col("user_id").eq(person.member_id))
        .delete()
        .await?;
    update!(Invite::query().filter(
        Invite::created_by.eq(person.member_id) & Invite::used_at.is_null() & Invite::revoked_at.is_null()
    ) {
        revoked_at: stamp.at(),
        revoked_by: stamp.author(),
        revoked_through: stamp.client(),
    })
    .await?;
    super::agents::end_owned(person.member_id, stamp).await?;
    pairing::cancel(person.member_id, stamp).await?;
    recovery::cancel_for(person.member_id).await?;

    Ok(())
}
