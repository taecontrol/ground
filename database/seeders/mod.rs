use laravel::db::seeder;
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::{
    Client, Community, Invite, Member, MemberKind, Person, Space, SpaceEvent, SpaceEventKind, SpaceMember, Visibility,
};
use crate::support::secrets;

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    if !Community::exists().await? {
        create!(Community { name: "Acme" }).await?;
    }
    let admin = match Person::query()
        .filter(Person::is_admin.eq(true) & Person::removed_at.is_null())
        .first()
        .await?
    {
        Some(admin) => admin,
        None => person("Ana Morales", "ana@acme.example", true).await?,
    };

    let ana = admin.member_id;
    let bruno = person("Bruno Paz", "bruno.paz@acme.example", true).await?;
    let marta = person("Marta Ruiz", "marta@acme.example", false).await?.member_id;
    let chidi = person("Chidi Okafor", "chidi.okafor@acme.example", false)
        .await?
        .member_id;
    let maria = person(
        "María Fernanda Hernández-Villanueva",
        "maria.fernanda.hernandez-villanueva@operations.acme.example",
        false,
    )
    .await?
    .member_id;
    let li = person("Li Wei", "li@acme.example", false).await?.member_id;

    let removed = person("Diego Salas", "diego@acme.example", false).await?;
    let diego = removed.member_id;
    end(removed, admin.member_id, 9).await?;
    let left = person("Elena Costa", "elena@acme.example", false).await?;
    let elena = left.member_id;
    end(left, elena, 2).await?;

    let open = Visibility::Open;
    let members_only = Visibility::MembersOnly;
    space(
        "Operations",
        Some("Suppliers, packaging, and deliveries."),
        open,
        &[marta, chidi, maria, li],
        None,
    )
    .await?;
    space(
        "Billing",
        Some("How Acme bills and collects."),
        open,
        &[ana, bruno.member_id],
        None,
    )
    .await?;
    space("Tech", None, open, &[bruno.member_id, li, chidi], None).await?;
    space(
        "Marketing",
        Some("Campaigns and the website."),
        open,
        &[marta, ana],
        None,
    )
    .await?;
    space(
        "Marketing",
        Some("Launch plan for the spring campaign."),
        members_only,
        &[marta, maria],
        None,
    )
    .await?;
    space(
        "Customer Support and Returns for Latin America",
        Some("Returns, refunds, and what customers ask."),
        open,
        &[marta, chidi, maria],
        None,
    )
    .await?;
    space("Hiring", None, members_only, &[marta], None).await?;
    space(
        "Partners",
        Some("Terms with each partner."),
        members_only,
        &[ana, bruno.member_id],
        None,
    )
    .await?;
    space("Supplier audit", None, members_only, &[diego], None).await?;
    space(
        "Pricing review",
        Some("What we charge next year."),
        members_only,
        &[elena],
        None,
    )
    .await?;
    space(
        "Office move",
        None,
        open,
        &[bruno.member_id],
        Some((bruno.member_id, 3)),
    )
    .await?;
    space("Trip planning", None, members_only, &[marta, maria], Some((maria, 1))).await?;

    for (creator, days_ago) in [(admin.member_id, 1), (bruno.member_id, 4)] {
        let created = laravel::now() - (days_ago * 24).hours();
        create!(Invite {
            token_digest: secrets::digest(&secrets::random()),
            created_by: creator,
            created_through: Client::Web,
            expires_at: created + (7 * 24).hours(),
        })
        .await?;
    }

    Ok(())
}

async fn space(
    name: &str,
    purpose: Option<&str>,
    visibility: Visibility,
    people: &[i64],
    deleted: Option<(i64, i64)>,
) -> laravel::Result<()> {
    let creator = people[0];
    let started = Timestamp::from(laravel::now() - (40 * 24).hours());
    let ended = deleted.map(|(by, days_ago)| (by, Timestamp::from(laravel::now() - (days_ago * 24).hours())));
    let space = create!(Space {
        name,
        purpose,
        visibility,
        deleted_at: ended.map(|(_, at)| at),
        deleted_by: ended.map(|(by, _)| by),
        created_at: started,
    })
    .await?;
    happened(space.id, SpaceEventKind::Created, creator, None, started).await?;
    for person in people {
        create!(SpaceMember {
            space_id: space.id,
            member_id: *person,
            created_at: started,
        })
        .await?;
        if *person != creator {
            happened(space.id, SpaceEventKind::Added, creator, Some(*person), started).await?;
        }
    }
    if let Some((by, at)) = ended {
        happened(space.id, SpaceEventKind::Deleted, by, None, at).await?;
    }

    Ok(())
}

async fn happened(
    space_id: Uuid,
    kind: SpaceEventKind,
    actor_id: i64,
    subject_id: Option<i64>,
    created_at: Timestamp,
) -> laravel::Result<()> {
    create!(SpaceEvent {
        space_id,
        kind,
        actor_id,
        client: Client::Web,
        subject_id,
        created_at,
    })
    .await?;

    Ok(())
}

async fn person(name: &str, email: &str, is_admin: bool) -> laravel::Result<Person> {
    create!(Person {
        member: Member {
            kind: MemberKind::Person,
            name,
        },
        email,
        webauthn_user_handle: Uuid::new_v4(),
        is_admin,
    })
    .await
}

async fn end(mut person: Person, by: i64, days_ago: i64) -> laravel::Result<()> {
    laravel::model::update!(person {
        removed_at: laravel::now() - (days_ago * 24).hours(),
        removed_by: by,
        removed_through: Client::Web,
    })
    .await?;

    Ok(())
}
