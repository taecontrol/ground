pub mod states;

use std::collections::{HashMap, HashSet};

use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::access::{Operation, Permit, Reach, Reached, Refusal, Rule, SpaceOperation, SpacePermit, SpaceRule, Stamp};
use crate::actions::{
    agents::{self, Loss},
    attachments, notes, trash,
};
use crate::models::{
    Agent, AgentGrant, Change, Member, MemberKind, Note, Person, Space, SpaceEvent, SpaceEventKind, SpaceMember,
    SpacePurge, SpaceView, SpaceViewChoice, Visibility,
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
        let mut own: Vec<Listed> = permit.joined_spaces().await?.iter().map(Listed::of).collect();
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
        Ok(browse(permit.actor(), &permit.reach().await?))
    }
}

fn browse(actor: &Person, reach: &Reach) -> Browsing {
    let mut spaces: Vec<Found> = reach
        .under(SpaceRule::Read)
        .map(|reached| Found {
            space: Listed::of(&reached.space),
            people: reached.people.len(),
            on_list: reached.people.contains(&actor.member_id),
        })
        .collect();
    spaces.sort_by_key(|found| found.space.order());

    Browsing {
        is_admin: actor.is_admin,
        spaces,
        has_deleted: reach.under(SpaceRule::Recover).next().is_some(),
        unseen: reach.members_only().map(|members_only| Unseen {
            members_only,
            unattended: reach.under(SpaceRule::Claim).count(),
        }),
    }
}

#[derive(Serialize)]
pub struct Trashed {
    #[serde(flatten)]
    pub space: Listed,
    pub deleted_at: Option<Timestamp>,
    pub deleted_by: Option<String>,
}

pub struct DeletedSpaces;

impl Operation for DeletedSpaces {
    type Output = (Browsing, Vec<Trashed>);

    const RULE: Rule = Rule::Anyone;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Self::Output> {
        let reach = permit.reach().await?;
        let deleted: Vec<&Reached> = reach.under(SpaceRule::Recover).collect();
        let members = notes::members(deleted.iter().filter_map(|reached| reached.space.deleted_by)).await?;

        let mut trashed: Vec<Trashed> = deleted
            .into_iter()
            .map(|reached| Trashed {
                space: Listed::of(&reached.space),
                deleted_at: reached.space.deleted_at,
                deleted_by: reached
                    .space
                    .deleted_by
                    .and_then(|by| members.get(&by).map(|member| member.name.clone())),
            })
            .collect();
        trashed.sort_by_key(|space| std::cmp::Reverse(space.deleted_at));

        Ok((browse(permit.actor(), &reach), trashed))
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
    type Output = (Browsing, Unclaimed);

    const RULE: Rule = Rule::Admins;

    async fn perform(self, permit: Permit<Self>) -> laravel::Result<Self::Output> {
        let reach = permit.reach().await?;
        let unattended: Vec<_> = reach.under(SpaceRule::Claim).collect();
        let ids: Vec<_> = unattended.iter().map(|reached| reached.space.id).collect();
        let latest: HashMap<_, _> = departures()
            .filter(col("entry.space_id").is_in(ids))
            .select(("entry.space_id", col("person.removed_at").max()))
            .group_by(["entry.space_id"])
            .get::<(Uuid, Timestamp)>()
            .await?
            .into_iter()
            .collect();
        let mut spaces: Vec<_> = unattended
            .into_iter()
            .map(|reached| Unattended {
                space: Listed::of(&reached.space),
                since: latest.get(&reached.space.id).copied(),
            })
            .collect();
        spaces.sort_by_key(|space| space.space.order());

        let unclaimed = Unclaimed {
            members_only: reach.members_only().unwrap_or_default(),
            spaces,
        };
        Ok((browse(permit.actor(), &reach), unclaimed))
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
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Candidate {
    Person(OnList),
    Agent {
        id: i64,
        name: String,
        paused: bool,
        blocked: bool,
    },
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
    pub actor_kind: Option<MemberKind>,
    pub subject: Option<String>,
    pub from: Option<serde_json::Value>,
    pub to: Option<serde_json::Value>,
    pub at: Timestamp,
}

#[derive(Serialize)]
pub struct Shown {
    pub initial_view: SpaceView,
    pub assignees: Vec<notes::cards::Assignee>,
    pub states: Vec<crate::models::State>,
    #[serde(flatten)]
    pub space: Listed,
    pub is_admin: bool,
    pub on_list: bool,
    pub can_keep: bool,
    pub people: Vec<OnList>,
    pub agents: Vec<agents::InSpace>,
    pub candidates: Option<Vec<Candidate>>,
    pub history: Option<Vec<HistoryLine>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state_counts: Option<HashMap<i32, states::CardCounts>>,
    pub trash_count: Option<u64>,
    pub trash: Option<Vec<trash::Trashed>>,
}

pub struct ShowSpace {
    pub space: Uuid,
    pub panel: Option<Panel>,
}

impl SpaceOperation for ShowSpace {
    type Output = (Shown, Vec<notes::Row>);

    const RULE: SpaceRule = SpaceRule::Read;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<Self::Output> {
        let on_list = permit.may(SpaceRule::Write);
        let can_keep = permit.may(SpaceRule::Keep);
        let (shown, notes, _) = show_in(
            permit.actor(),
            permit.stamp(),
            permit.reached(),
            self.panel,
            on_list,
            can_keep,
        )
        .await?;

        Ok((shown, notes))
    }
}

pub(super) async fn show_in(
    actor: &Person,
    stamp: Stamp,
    reached: &Reached,
    panel: Option<Panel>,
    on_list: bool,
    can_keep: bool,
) -> laravel::Result<(Shown, Vec<notes::Row>, HashMap<i64, Member>)> {
    let space_id = reached.space.id;
    let viewer = actor.member_id;
    let (assignees, mut known, precomputed_readers) = if on_list {
        let readers = reached.readers().await?;
        let assignees = notes::cards::assignees_from(&readers);
        let ids: HashSet<i64> = readers.iter().map(|member| member.id).collect();
        let known: HashMap<i64, Member> = readers.into_iter().map(|member| (member.id, member)).collect();
        (assignees, known, Some(ids))
    } else {
        (vec![], HashMap::new(), None)
    };
    let notes = notes::list(reached, stamp, &mut known, precomputed_readers.as_ref()).await?;
    let adding = on_list && panel == Some(Panel::Adding);
    let mut people: Vec<_> = if !adding && on_list {
        reached
            .people
            .iter()
            .filter_map(|id| known.get(id))
            .map(|member| OnList {
                id: member.id,
                name: member.name.clone(),
                is_you: member.id == viewer,
            })
            .collect()
    } else if !adding && reached.people.is_empty() {
        Vec::new()
    } else {
        let active = db::table("people as person")
            .join("members as member", col("member.id").eq(col("person.member_id")))
            .filter(col("person.removed_at").is_null());
        let active = if adding {
            active
        } else {
            active.filter(col("person.member_id").is_in(reached.people.clone()))
        };
        active
            .select(["member.id", "member.name"])
            .get::<(i64, String)>()
            .await?
            .into_iter()
            .map(|(id, name)| OnList {
                id,
                name,
                is_you: id == viewer,
            })
            .collect()
    };
    people.sort_by_key(|person| person.name.to_lowercase());
    let candidates = if adding {
        let listed: HashSet<_> = reached.people.iter().copied().collect();
        let others = people
            .extract_if(.., |person| !listed.contains(&person.id))
            .map(Candidate::Person);
        let grants = AgentGrant::query().filter(AgentGrant::space_id.eq(space_id));
        let agents = Agent::query()
            .with(Agent::member)
            .filter(Agent::owner_id.eq(viewer) & Agent::removed_at.is_null())
            .filter(Agent::member_id.is_not_in(grants.select_column(AgentGrant::agent_id)))
            .get()
            .await?;
        Some(
            others
                .chain(agents.into_iter().map(|agent| Candidate::Agent {
                    id: agent.member_id,
                    name: agent.member.name.clone(),
                    paused: agent.paused,
                    blocked: agent.blocked,
                }))
                .collect(),
        )
    } else {
        None
    };
    let history = if panel == Some(Panel::History) {
        Some(history(space_id).await?)
    } else {
        None
    };

    let trash = if on_list && panel == Some(Panel::Trash) {
        Some(trash::list(space_id).await?)
    } else {
        None
    };

    let trash_count = match &trash {
        Some(entries) => Some(entries.len() as u64),
        None if on_list => Some(trash::count(space_id).await?),
        None => None,
    };

    let shown = Shown {
        initial_view: initial_view(space_id, viewer).await?,
        assignees,
        states: reached.space.states.0.clone(),
        state_counts: if on_list && panel == Some(Panel::Settings) {
            Some(states::counts(space_id).await?)
        } else {
            None
        },
        space: Listed::of(&reached.space),
        is_admin: actor.is_admin,
        on_list,
        can_keep,
        people,
        agents: agents::in_space(space_id).await?,
        candidates,
        history,
        trash_count,
        trash,
    };

    Ok((shown, notes, known))
}

async fn initial_view(space: Uuid, person: i64) -> laravel::Result<SpaceView> {
    let latest = SpaceViewChoice::query()
        .filter(SpaceViewChoice::space_id.eq(space) & SpaceViewChoice::person_id.eq(person))
        .order_by(SpaceViewChoice::id.desc())
        .first()
        .await?;
    Ok(latest.map_or(SpaceView::Notes, |choice| choice.view))
}

pub struct ChooseInitialView {
    pub space: Uuid,
    pub view: SpaceView,
}

impl SpaceOperation for ChooseInitialView {
    type Output = ();

    const RULE: SpaceRule = SpaceRule::Read;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<()> {
        let stamp = permit.stamp();
        if initial_view(self.space, stamp.author()).await? != self.view {
            create!(SpaceViewChoice {
                space_id: self.space,
                person_id: stamp.author(),
                view: self.view,
                client: stamp.client(),
            })
            .await?;
        }
        Ok(())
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
    let event = SpaceEvent::record(space, kind, stamp.author(), stamp.client(), subject, change).await?;
    super::webhooks::space_event(event).await
}

fn departures() -> db::Builder {
    db::table("space_members as entry")
        .join("people as person", col("person.member_id").eq(col("entry.member_id")))
        .filter(col("person.removed_at").is_not_null())
}

async fn history(space: Uuid) -> laravel::Result<Vec<HistoryLine>> {
    let mut events = SpaceEvent::query()
        .filter(SpaceEvent::space_id.eq(space))
        .order_by(SpaceEvent::id.desc())
        .get()
        .await?;
    for event in &mut events {
        if matches!(event.kind, SpaceEventKind::StateAdded | SpaceEventKind::StateEdited)
            && let Some(detail) = &mut event.detail
        {
            for key in ["from", "to"] {
                let value = &mut detail[key];
                if value.get("finished").is_some() {
                    let state: crate::models::State = serde_json::from_value(value.take())?;
                    *value = serde_json::to_value(state)?;
                }
            }
        }
    }
    let departed: Vec<(i64, Timestamp)> = departures()
        .filter(col("entry.space_id").eq(space))
        .select(["entry.member_id", "person.removed_at"])
        .get()
        .await?;
    let retired: Vec<(i64, Timestamp)> = db::table("agent_grants as g")
        .join("agents as a", col("a.member_id").eq(col("g.agent_id")))
        .filter(col("g.space_id").eq(space) & col("a.removed_at").is_not_null())
        .select(["a.member_id", "a.removed_at"])
        .get()
        .await?;
    let members = notes::members(
        events
            .iter()
            .flat_map(|event| [Some(event.actor_id), event.subject_id])
            .flatten()
            .chain(departed.iter().chain(&retired).map(|(person, _)| *person))
            .collect::<Vec<_>>(),
    )
    .await?;
    let name = |id: &i64| members.get(id).map(|member| member.name.clone());
    let mut lines: Vec<HistoryLine> = events
        .iter()
        .map(|event| HistoryLine {
            kind: LineKind::Recorded(event.kind),
            actor: name(&event.actor_id),
            actor_kind: members.get(&event.actor_id).map(|member| member.kind),
            subject: event.subject_id.as_ref().and_then(name),
            from: event.detail.as_ref().and_then(|d| d.get("from")).cloned(),
            to: event.detail.as_ref().and_then(|d| d.get("to")).cloned(),
            at: event.created_at,
        })
        .chain(retired.iter().map(|(agent, at)| HistoryLine {
            kind: LineKind::Derived("agent_departed"),
            actor: None,
            actor_kind: None,
            subject: name(agent),
            from: None,
            to: None,
            at: *at,
        }))
        .chain(departed.iter().map(|(person, at)| HistoryLine {
            kind: LineKind::Derived("departed"),
            actor: None,
            actor_kind: None,
            subject: name(person),
            from: None,
            to: None,
            at: *at,
        }))
        .collect();
    lines.sort_by_key(|line| std::cmp::Reverse(line.at));

    Ok(lines)
}
