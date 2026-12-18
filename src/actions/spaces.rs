pub mod states;

use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{Operation, Permit, Reached, Refusal, Rule, SpaceOperation, SpacePermit, SpaceRule, Stamp};
use crate::actions::{
    agents::{self, Loss},
    attachments,
    notes::cards,
    trash,
};
use crate::models::{
    Change, Member, Note, Person, Space, SpaceEvent, SpaceEventKind, SpaceMember, SpacePurge, Visibility,
};

#[derive(Serialize)]
pub struct Listed {
    pub id: Uuid,
    pub name: String,
    pub purpose: Option<String>,
    pub visibility: Visibility,
}

impl Listed {
    pub(super) fn of(space: &Space) -> Self {
        Self {
            id: space.id,
            name: space.name.clone(),
            purpose: space.purpose.clone(),
            visibility: space.visibility,
        }
    }

    fn order(&self) -> (String, String) {
        (
            self.name.to_lowercase(),
            self.purpose.as_deref().unwrap_or_default().to_lowercase(),
        )
    }
}

pub struct CreateSpace {
    pub name: String,
    pub purpose: Option<String>,
    pub visibility: Visibility,
}

impl Operation for CreateSpace {
    type Output = Uuid;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Uuid> {
        let stamp = permit.stamp();
        let space = create!(Space {
            name: self.name,
            purpose: self.purpose,
            visibility: self.visibility,
        })
        .await?;
        enlist(space.id, stamp.author()).await?;
        record(space.id, SpaceEventKind::Created, stamp, None, None).await?;

        Ok(space.id)
    }
}

pub struct OwnSpaces;

impl Operation for OwnSpaces {
    type Output = Vec<Listed>;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Vec<Listed>> {
        let reach = permit.reach().await?;
        let mut own: Vec<Listed> = reach
            .under(SpaceRule::Write)
            .map(|reached| Listed::of(&reached.space))
            .collect();
        own.sort_by_key(Listed::order);

        Ok(own)
    }
}

#[derive(Serialize)]
pub struct Found {
    #[serde(flatten)]
    pub space: Listed,
    pub people: usize,
    pub on_list: bool,
}

#[derive(Serialize)]
pub struct Unseen {
    pub members_only: usize,
    pub unattended: usize,
}

#[derive(Serialize)]
pub struct Browsing {
    pub is_admin: bool,
    pub spaces: Vec<Found>,
    pub has_deleted: bool,
    pub unseen: Option<Unseen>,
}

pub struct Browse;

impl Operation for Browse {
    type Output = Browsing;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Browsing> {
        let viewer = permit.actor().member_id;
        let reach = permit.reach().await?;
        let mut spaces: Vec<Found> = reach
            .under(SpaceRule::Read)
            .map(|reached| Found {
                space: Listed::of(&reached.space),
                people: reached.people.len(),
                on_list: reached.people.contains(&viewer),
            })
            .collect();
        spaces.sort_by_key(|found| found.space.order());

        Ok(Browsing {
            is_admin: permit.actor().is_admin,
            spaces,
            has_deleted: reach.under(SpaceRule::Recover).next().is_some(),
            unseen: reach.members_only().map(|members_only| Unseen {
                members_only,
                unattended: reach.under(SpaceRule::Claim).count(),
            }),
        })
    }
}

#[derive(Serialize)]
pub struct Trashed {
    #[serde(flatten)]
    pub space: Listed,
    pub deleted_at: Option<Timestamp>,
    pub deleted_by: Option<String>,
}

#[derive(Serialize)]
pub struct Trash {
    pub is_admin: bool,
    pub spaces: Vec<Trashed>,
}

pub struct DeletedSpaces;

impl Operation for DeletedSpaces {
    type Output = Trash;

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Trash> {
        let reach = permit.reach().await?;
        let deleted: Vec<&Reached> = reach.under(SpaceRule::Recover).collect();
        let names = names(deleted.iter().filter_map(|reached| reached.space.deleted_by).collect()).await?;

        let mut trashed: Vec<Trashed> = deleted
            .into_iter()
            .map(|reached| Trashed {
                space: Listed::of(&reached.space),
                deleted_at: reached.space.deleted_at,
                deleted_by: reached.space.deleted_by.and_then(|by| names.get(&by).cloned()),
            })
            .collect();
        trashed.sort_by_key(|space| std::cmp::Reverse(space.deleted_at));

        Ok(Trash {
            is_admin: permit.actor().is_admin,
            spaces: trashed,
        })
    }
}

#[derive(Serialize)]
pub struct Unattended {
    #[serde(flatten)]
    pub space: Listed,
    pub since: Option<Timestamp>,
}

#[derive(Serialize)]
pub struct Unclaimed {
    pub members_only: usize,
    pub spaces: Vec<Unattended>,
}

pub struct UnattendedSpaces;

impl Operation for UnattendedSpaces {
    type Output = Unclaimed;

    const RULE: Rule = Rule::Admins;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Unclaimed> {
        let reach = permit.reach().await?;
        let mut spaces = Vec::new();
        for reached in reach.under(SpaceRule::Claim) {
            spaces.push(Unattended {
                space: Listed::of(&reached.space),
                since: last_departure(reached.space.id).await?,
            });
        }
        spaces.sort_by_key(|space| space.space.order());

        Ok(Unclaimed {
            members_only: reach.members_only().unwrap_or_default(),
            spaces,
        })
    }
}

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Panel {
    People,
    Adding,
    History,
    Settings,
    Opening,
    Closing,
    Deleting,
    Leaving,
    Trash,
}

#[derive(Serialize)]
pub struct OnList {
    pub id: i64,
    pub name: String,
    pub is_you: bool,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum LineKind {
    Recorded(SpaceEventKind),
    Derived(&'static str),
}

#[derive(Serialize)]
pub struct HistoryLine {
    pub kind: LineKind,
    pub actor: Option<String>,
    pub subject: Option<String>,
    pub from: Option<serde_json::Value>,
    pub to: Option<serde_json::Value>,
    pub at: Timestamp,
}

#[derive(Serialize)]
pub struct Shown {
    pub assignees: Vec<cards::Assignee>,
    pub states: Vec<crate::models::State>,
    #[serde(flatten)]
    pub space: Listed,
    pub is_admin: bool,
    pub on_list: bool,
    pub can_keep: bool,
    pub people: Vec<OnList>,
    pub agents: Vec<agents::InSpace>,
    pub candidates: Option<Vec<OnList>>,
    pub history: Option<Vec<HistoryLine>>,
    pub trash_count: Option<u64>,
    pub trash: Option<Vec<trash::Trashed>>,
}

pub struct ShowSpace {
    pub space: Uuid,
    pub panel: Option<Panel>,
}

impl SpaceOperation for ShowSpace {
    type Output = Shown;

    const RULE: SpaceRule = SpaceRule::Read;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Shown> {
        let viewer = permit.actor().member_id;
        let on_list = permit.may(SpaceRule::Write);
        let listed = |people: Vec<Person>| {
            let mut people: Vec<OnList> = people
                .into_iter()
                .map(|person| OnList {
                    id: person.member_id,
                    name: person.name().to_owned(),
                    is_you: person.member_id == viewer,
                })
                .collect();
            people.sort_by_key(|person| person.name.to_lowercase());
            people
        };

        let active = Person::query()
            .with(Person::member)
            .filter(Person::removed_at.is_null());
        let people = listed(
            active
                .clone()
                .filter(Person::member_id.is_in(permit.people().to_vec()))
                .get()
                .await?,
        );
        let candidates = if on_list && self.panel == Some(Panel::Adding) {
            Some(listed(
                active
                    .filter(Person::member_id.is_not_in(permit.people().to_vec()))
                    .get()
                    .await?,
            ))
        } else {
            None
        };
        let history = if self.panel == Some(Panel::History) {
            Some(history(permit.space().id).await?)
        } else {
            None
        };

        let trash_count = if on_list {
            Some(trash::count(permit.space().id).await?)
        } else {
            None
        };
        let trash = if on_list && self.panel == Some(Panel::Trash) {
            Some(trash::list(permit.space().id).await?)
        } else {
            None
        };

        Ok(Shown {
            assignees: if on_list {
                cards::assignees(permit.reached()).await?
            } else {
                vec![]
            },
            states: permit.space().states.0.clone(),
            space: Listed::of(permit.space()),
            is_admin: permit.actor().is_admin,
            on_list,
            can_keep: permit.may(SpaceRule::Keep),
            people,
            agents: agents::in_space(self.space).await?,
            candidates,
            history,
            trash_count,
            trash,
        })
    }
}

pub struct ReorderColumns {
    pub space: Uuid,
    pub seen: Vec<i32>,
    pub order: Vec<i32>,
}

impl SpaceOperation for ReorderColumns {
    type Output = ();
    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();
        let current: Vec<_> = space.states.0.iter().map(|state| state.id).collect();
        if self.order == current {
            return Ok(());
        }
        if self.seen != current {
            return Err(laravel::abort(409));
        }
        if self.order.len() != current.len() {
            return Err(laravel::abort(422));
        }
        let mut available: HashMap<_, _> = space.states.0.iter().map(|state| (state.id, state)).collect();
        let states = self
            .order
            .iter()
            .map(|id| available.remove(id).cloned().ok_or_else(|| laravel::abort(422)))
            .collect::<Result<Vec<_>, _>>()?;

        let change = Change::Columns {
            from: current,
            to: self.order,
        };
        update!(space {
            states: db::Json(states)
        })
        .await?;
        record(space.id, SpaceEventKind::ColumnsReordered, stamp, None, Some(change)).await
    }
}

pub struct ChangeSpace {
    pub space: Uuid,
    pub name: String,
    pub purpose: Option<String>,
}

impl SpaceOperation for ChangeSpace {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();
        let id = space.id;

        if space.name != self.name {
            let change = Change::Text {
                from: Some(space.name.clone()),
                to: Some(self.name.clone()),
            };
            update!(space { name: self.name }).await?;
            record(id, SpaceEventKind::Renamed, stamp, None, Some(change)).await?;
        }
        if space.purpose != self.purpose {
            let change = Change::Text {
                from: space.purpose.clone(),
                to: self.purpose.clone(),
            };
            update!(space { purpose: self.purpose }).await?;
            record(id, SpaceEventKind::PurposeChanged, stamp, None, Some(change)).await?;
        }

        Ok(())
    }
}

pub struct SetGuide {
    pub space: Uuid,
    pub note: i64,
}

impl SpaceOperation for SetGuide {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();
        note_in(&space, self.note).await?;
        if space.guide_note == Some(self.note) {
            return Ok(());
        }

        let change = Change::Text {
            from: space.guide_note.map(|number| number.to_string()),
            to: Some(self.note.to_string()),
        };
        update!(space { guide_note: self.note }).await?;
        record(space.id, SpaceEventKind::GuideSet, stamp, None, Some(change)).await
    }
}

async fn note_in(space: &Space, number: i64) -> laravel::Result<()> {
    let found = Note::query()
        .filter(Note::number.eq(number) & Note::space_id.eq(space.id) & Note::trashed_at.is_null())
        .exists()
        .await?;
    if found { Ok(()) } else { Err(Refusal::NotFound.into()) }
}

pub struct ClearGuide {
    pub space: Uuid,
    pub note: i64,
}

impl SpaceOperation for ClearGuide {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();
        note_in(&space, self.note).await?;
        if space.guide_note != Some(self.note) {
            return Ok(());
        }

        let change = Change::Text {
            from: Some(self.note.to_string()),
            to: None,
        };
        update!(space {
            guide_note: None::<i64>
        })
        .await?;
        record(space.id, SpaceEventKind::GuideCleared, stamp, None, Some(change)).await
    }
}

pub struct OpenSpace {
    pub space: Uuid,
}

impl SpaceOperation for OpenSpace {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();
        if space.is_open() {
            return Ok(());
        }

        update!(space {
            visibility: Visibility::Open
        })
        .await?;
        record(space.id, SpaceEventKind::Opened, stamp, None, None).await
    }
}

#[derive(Serialize)]
pub struct Closed {
    pub still_visible: bool,
}

pub struct CloseSpace {
    pub space: Uuid,
}

impl SpaceOperation for CloseSpace {
    type Output = Closed;

    const RULE: SpaceRule = SpaceRule::Keep;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Closed> {
        let stamp = permit.stamp();
        let still_visible = permit.may(SpaceRule::Write);
        if permit.space().is_open() {
            agents::cut(
                self.space,
                Loss::Closing {
                    remaining: permit.people(),
                },
                stamp,
            )
            .await?;
        }
        let mut space = permit.into_space();
        if space.is_open() {
            update!(space {
                visibility: Visibility::MembersOnly
            })
            .await?;
            record(space.id, SpaceEventKind::Closed, stamp, None, None).await?;
        }

        Ok(Closed { still_visible })
    }
}

pub struct Join {
    pub space: Uuid,
}

impl SpaceOperation for Join {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Read;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        if permit.people().contains(&stamp.author()) {
            return Ok(());
        }

        enlist(self.space, stamp.author()).await?;
        record(self.space, SpaceEventKind::Joined, stamp, None, None).await
    }
}

pub struct AddPerson {
    pub space: Uuid,
    pub person: i64,
}

impl SpaceOperation for AddPerson {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        if permit.people().contains(&self.person) {
            return Ok(());
        }
        if Person::active(self.person).await?.is_none() {
            return Err(Refusal::NotFound.into());
        }

        enlist(self.space, self.person).await?;
        record(
            self.space,
            SpaceEventKind::Added,
            permit.stamp(),
            Some(self.person),
            None,
        )
        .await
    }
}

pub struct TakeOff {
    pub space: Uuid,
    pub person: Option<i64>,
}

impl SpaceOperation for TakeOff {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let person = self.person.unwrap_or(stamp.author());
        if !permit.people().contains(&person) {
            return Ok(());
        }
        if !permit.space().is_open() && permit.people().len() == 1 {
            return Err(Refusal::OnlyMember.into());
        }

        SpaceMember::query()
            .filter(SpaceMember::space_id.eq(self.space) & SpaceMember::member_id.eq(person))
            .delete()
            .await?;
        agents::cut(
            self.space,
            Loss::Departure {
                person,
                open: permit.space().is_open(),
            },
            stamp,
        )
        .await?;
        if person == stamp.author() {
            record(self.space, SpaceEventKind::Left, stamp, None, None).await
        } else {
            record(self.space, SpaceEventKind::Removed, stamp, Some(person), None).await
        }
    }
}

pub struct DeleteSpace {
    pub space: Uuid,
}

impl SpaceOperation for DeleteSpace {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Keep;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();

        update!(space {
            deleted_at: stamp.at(),
            deleted_by: stamp.author(),
        })
        .await?;
        record(space.id, SpaceEventKind::Deleted, stamp, None, None).await
    }
}

pub struct RestoreSpace {
    pub space: Uuid,
}

impl SpaceOperation for RestoreSpace {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Recover;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        let mut space = permit.into_space();

        update!(space {
            deleted_at: None,
            deleted_by: None,
        })
        .await?;
        record(space.id, SpaceEventKind::Restored, stamp, None, None).await
    }
}

pub struct PurgeSpace {
    pub space: Uuid,
}

impl SpaceOperation for PurgeSpace {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Recover;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        attachments::forget(db::table("notes").select(["id"]).filter(col("space_id").eq(self.space))).await?;
        permit.into_space().delete().await?;
        create!(SpacePurge {
            space_id: self.space,
            purged_by: stamp.author(),
            client: stamp.client(),
        })
        .await?;

        Ok(())
    }
}

pub struct FindDeleted {
    pub space: Uuid,
}

impl SpaceOperation for FindDeleted {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Recover;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, _permit: SpacePermit<Self>) -> laravel::Result<()> {
        Ok(())
    }
}

pub struct ClaimSpace {
    pub space: Uuid,
}

impl SpaceOperation for ClaimSpace {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Claim;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();

        enlist(self.space, stamp.author()).await?;
        record(self.space, SpaceEventKind::Claimed, stamp, None, None).await
    }
}

async fn enlist(space_id: Uuid, member_id: i64) -> laravel::Result<()> {
    create!(SpaceMember { space_id, member_id }).await?;

    Ok(())
}

async fn record(
    space: Uuid,
    kind: SpaceEventKind,
    stamp: Stamp,
    subject: Option<i64>,
    change: Option<Change>,
) -> laravel::Result<()> {
    SpaceEvent::record(space, kind, stamp.author(), stamp.client(), subject, change).await
}

async fn names(members: Vec<i64>) -> laravel::Result<HashMap<i64, String>> {
    if members.is_empty() {
        return Ok(HashMap::new());
    }

    Ok(Member::query()
        .filter(Member::id.is_in(members))
        .get()
        .await?
        .into_iter()
        .map(|member| (member.id, member.name))
        .collect())
}

async fn departures(space: Uuid) -> laravel::Result<Vec<(i64, Timestamp)>> {
    db::table("space_members as entry")
        .join("people as person", col("person.member_id").eq(col("entry.member_id")))
        .filter(col("entry.space_id").eq(space) & col("person.removed_at").is_not_null())
        .select(["entry.member_id", "person.removed_at"])
        .get()
        .await
}

async fn last_departure(space: Uuid) -> laravel::Result<Option<Timestamp>> {
    Ok(departures(space).await?.into_iter().map(|(_, at)| at).max())
}

async fn history(space: Uuid) -> laravel::Result<Vec<HistoryLine>> {
    let events = SpaceEvent::query()
        .filter(SpaceEvent::space_id.eq(space))
        .order_by(SpaceEvent::id.desc())
        .get()
        .await?;
    let departed = departures(space).await?;
    let retired: Vec<(i64, Timestamp)> = db::table("agent_grants as g")
        .join("agents as a", col("a.member_id").eq(col("g.agent_id")))
        .filter(col("g.space_id").eq(space) & col("a.removed_at").is_not_null())
        .select(["a.member_id", "a.removed_at"])
        .get()
        .await?;
    let names = names(
        events
            .iter()
            .flat_map(|event| [Some(event.actor_id), event.subject_id])
            .flatten()
            .chain(departed.iter().chain(&retired).map(|(person, _)| *person))
            .collect(),
    )
    .await?;
    let mut lines: Vec<HistoryLine> = events
        .iter()
        .map(|event| HistoryLine {
            kind: LineKind::Recorded(event.kind),
            actor: names.get(&event.actor_id).cloned(),
            subject: event.subject_id.and_then(|subject| names.get(&subject).cloned()),
            from: event.detail.as_ref().and_then(|d| d.get("from")).cloned(),
            to: event.detail.as_ref().and_then(|d| d.get("to")).cloned(),
            at: event.created_at,
        })
        .chain(retired.iter().map(|(agent, at)| HistoryLine {
            kind: LineKind::Derived("agent_departed"),
            actor: None,
            subject: names.get(agent).cloned(),
            from: None,
            to: None,
            at: *at,
        }))
        .chain(departed.iter().map(|(person, at)| HistoryLine {
            kind: LineKind::Derived("departed"),
            actor: None,
            subject: names.get(person).cloned(),
            from: None,
            to: None,
            at: *at,
        }))
        .collect();
    lines.sort_by_key(|line| std::cmp::Reverse(line.at));

    Ok(lines)
}
