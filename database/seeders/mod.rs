use laravel::db::seeder;
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;

use laravel::db::{self, Json, col};

use crate::actions::{citations, search};
use crate::models::{
    Client, Community, Invite, Member, MemberKind, Note, NoteVersion, Person, Space, SpaceEvent, SpaceEventKind,
    SpaceMember, Visibility,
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
    let operations = space(
        "Operations",
        Some("Suppliers, packaging, and deliveries."),
        open,
        &[marta, chidi, maria, li],
        None,
    )
    .await?;
    let billing = space(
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
    let partners = space(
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

    let notes: &[SampleNote] = &[
        (
            operations,
            marta,
            240,
            None,
            "Supplier contacts",
            SUPPLIERS,
            &["suppliers", "contacts"],
        ),
        (
            operations,
            chidi,
            200,
            Some((marta, 30)),
            "Packaging checklist",
            PACKAGING,
            &["warehouse", "checklist"],
        ),
        (
            operations,
            maria,
            170,
            None,
            "Delivery windows for the north route",
            DELIVERIES,
            &["deliveries", "north route", "carriers"],
        ),
        (
            operations,
            li,
            120,
            Some((marta, 4)),
            "Returns: what to check first",
            RETURNS,
            &["returns"],
        ),
        (
            operations,
            marta,
            90,
            None,
            "Weekly stock count",
            STOCK,
            &["warehouse", "weekly"],
        ),
        (
            operations,
            chidi,
            60,
            None,
            "Carrier rates for next year",
            CARRIERS,
            &["carriers", "costs"],
        ),
        (operations, li, 26, None, "Warehouse access", ACCESS, &[]),
        (billing, ana, 48, None, "Invoice reminders", REMINDERS, &["invoices"]),
        (
            billing,
            bruno.member_id,
            20,
            Some((ana, 2)),
            "Payment terms by customer size",
            TERMS,
            &["customers", "payment terms"],
        ),
        (partners, ana, 16, None, "Partner margins", MARGINS, &["partners"]),
        (
            billing,
            bruno.member_id,
            12,
            None,
            "Refund policy for annual plans",
            REFUNDS,
            &["refunds", "policy"],
        ),
    ];
    for (number, &sample) in (1..).zip(notes) {
        note(number, sample).await?;
    }
    db::table("note_counter")
        .filter(col("id").eq(1))
        .increment("last", notes.len() as i64)
        .await?;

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
) -> laravel::Result<Uuid> {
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

    Ok(space.id)
}

type SampleNote<'a> = (Uuid, i64, i64, Option<(i64, i64)>, &'a str, &'a str, &'a [&'a str]);

async fn note(
    number: i64,
    (space_id, by, hours_ago, edited, title, body, tags): SampleNote<'_>,
) -> laravel::Result<()> {
    let tags: Vec<String> = tags.iter().map(|tag| (*tag).to_owned()).collect();
    let created = Timestamp::from(laravel::now() - hours_ago.hours());
    let first = body.split("\n\n").next().unwrap_or_default();
    let (text_by, text_at, text_version, earlier) = match edited {
        Some((editor, edited_ago)) => (
            editor,
            Timestamp::from(laravel::now() - edited_ago.hours()),
            2,
            Some(first),
        ),
        None => (by, created, 1, None),
    };
    let note = create!(Note {
        number,
        space_id,
        created_by: by,
        created_client: String::from(Client::Web),
        title,
        body,
        tags: Json(tags.clone()),
        text_version,
        text_group: text_version,
        text_by,
        text_client: String::from(Client::Web),
        text_at,
        created_at: created,
    })
    .await?;
    citations::record(&note).await?;
    search::index(&note).await?;
    if let Some(earlier) = earlier {
        create!(NoteVersion {
            note_id: note.id,
            title,
            body: earlier,
            tags: Json(tags),
            text_version: 1,
            text_group: 1,
            text_by: by,
            text_client: String::from(Client::Web),
            text_at: created,
        })
        .await?;
    }

    Ok(())
}

const SUPPLIERS: &str = "Who to call for each supply, and the backup when they can't deliver.

| Supply | Supplier | Contact | Backup |
| --- | --- | --- | --- |
| Boxes | Lumen Paper Co. | orders@lumenpaper.example | Brightbox |
| Tape and labels | Brightbox | sales@brightbox.example | Lumen Paper Co. |
| Pallets | Ridgeway Timber | +1 555 0142 | none yet |

Lumen closes for two weeks in August. Order boxes in July.";

const PACKAGING: &str = "Before a box leaves the warehouse:

- [x] Weigh it and print the label from the order
- [x] Use the small box for anything under 2 kg
- [ ] Add the returns slip to every order outside the city
- [ ] Photograph fragile items before sealing";

const DELIVERIES: &str = "## Weekdays

The north route leaves at 7:30 and is back by 15:00. Customers can choose a morning or an afternoon window.

## Saturdays

Only the morning window. Ask Chidi before promising a Saturday delivery in December.";

const RETURNS: &str = "Check these in order, and stop at the first one that applies:

1. Did the item arrive damaged? Refund without asking for it back.
2. Is it within 30 days? Send a returns label.
3. Is it a custom order? Offer a repair instead.

Write the reason in the order so Billing can see it. Refunds follow #11.";

const STOCK: &str = "Every Friday before noon. Count boxes, tape, and labels, and write the totals in the stock sheet.

If any supply is below two weeks of use, order it the same day.";

const CARRIERS: &str = "| Carrier | Up to 2 kg | Up to 10 kg | Notes |
| --- | --- | --- | --- |
| Swift Parcel | 4.90 | 8.70 | Picks up daily |
| Cargo Lane | 5.20 | 7.95 | Cheaper over 5 kg |

We renew both contracts in February.";

const ACCESS: &str =
    "The warehouse opens at 7:00. The code for the side door changes on the first Monday of each month; ask Li for it.";

const REMINDERS: &str =
    "Send the first reminder 3 days after the due date, and the second after 10 days. After that, call.";

const TERMS: &str = "Small customers pay on order. Customers with more than 20 orders a month can pay in 30 days.

Ask Ana before offering 60 days.";

const MARGINS: &str = "Partners keep 20% of the first year. Their customers pay on the terms in #9.";

const REFUNDS: &str = "Annual plans are refunded in full within 30 days of the charge. After that, we refund the unused months, rounded down.

The reminders in #8 stop as soon as a refund starts. Partner plans follow #10 instead.

Shipped with PR #4 on Monday. The webhook keeps the field `#7` as it was.";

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
        client: String::from(Client::Web),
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
