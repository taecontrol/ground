use laravel::db::seeder;
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::Uuid;

use crate::models::{Client, Community, Invite, Member, MemberKind, Person};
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

    let bruno = person("Bruno Paz", "bruno.paz@acme.example", true).await?;
    person("Marta Ruiz", "marta@acme.example", false).await?;
    person("Chidi Okafor", "chidi.okafor@acme.example", false).await?;
    person(
        "María Fernanda Hernández-Villanueva",
        "maria.fernanda.hernandez-villanueva@operations.acme.example",
        false,
    )
    .await?;
    person("Li Wei", "li@acme.example", false).await?;

    let removed = person("Diego Salas", "diego@acme.example", false).await?;
    end(removed, admin.member_id, 9).await?;
    let left = person("Elena Costa", "elena@acme.example", false).await?;
    let herself = left.member_id;
    end(left, herself, 2).await?;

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
