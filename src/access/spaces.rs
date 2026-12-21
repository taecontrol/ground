use std::collections::{HashMap, HashSet};
use std::marker::PhantomData;

use laravel::db::{self, col};
use laravel::str::Uuid;

use super::credentials::AgentPermit;
use super::{Admitted, Evidence, Permit, Refusal, Stamp, admit};
use crate::actions::attention::agent::Act;
use crate::models::{Access, Member, Person, Space};

#[derive(Clone, Copy, PartialEq)]
pub enum SpaceRule {
    Read,
    Write,
    Keep,
    Recover,
    Claim,
}

pub trait SpaceOperation: Sized + Send {
    type Output: Send;

    const RULE: SpaceRule;
    const CHANGES_SPACE: bool = false;

    fn space(&self) -> Uuid;

    fn perform(self, permit: SpacePermit<Self>) -> impl Future<Output = laravel::Result<Self::Output>> + Send;
}

#[derive(Clone)]
pub struct Reached {
    pub space: Space,
    pub people: Vec<i64>,
}

impl Reached {
    pub async fn readers(&self) -> laravel::Result<Vec<Member>> {
        let ids = super::agents::readers(self, None, false).await?;
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        Member::query()
            .filter(Member::id.is_in(ids.into_iter().collect::<Vec<_>>()))
            .get()
            .await
    }

    pub async fn readers_among(&self, ids: Vec<i64>) -> laravel::Result<HashSet<i64>> {
        if ids.is_empty() {
            return Ok(HashSet::new());
        }
        super::agents::readers(self, Some(&ids), false).await
    }

    pub async fn can_read(&self, member: i64, lock: bool) -> laravel::Result<bool> {
        Ok(super::agents::readers(self, Some(&[member]), lock)
            .await?
            .contains(&member))
    }
}

pub struct SpacePermit<O> {
    actor: Person,
    stamp: Stamp,
    reached: Reached,
    operation: PhantomData<O>,
}

impl<O> SpacePermit<O> {
    pub fn actor(&self) -> &Person {
        &self.actor
    }

    pub fn stamp(&self) -> Stamp {
        self.stamp
    }

    pub fn space(&self) -> &Space {
        &self.reached.space
    }

    pub fn reached(&self) -> &Reached {
        &self.reached
    }

    pub fn people(&self) -> &[i64] {
        &self.reached.people
    }

    pub fn may(&self, rule: SpaceRule) -> bool {
        admits(rule, &self.actor, &self.reached).is_ok()
    }

    pub async fn readers_among(&self, ids: Vec<i64>) -> laravel::Result<HashSet<i64>> {
        self.reached.readers_among(ids).await
    }

    pub fn into_space(self) -> Space {
        self.reached.space
    }

    pub fn readable_spaces(&self) -> db::Builder {
        readable_by(self.actor.member_id)
    }
}

pub struct Reach {
    actor: Person,
    spaces: Vec<Reached>,
}

impl Reach {
    pub fn under(&self, rule: SpaceRule) -> impl Iterator<Item = &Reached> {
        self.spaces
            .iter()
            .filter(move |reached| admits(rule, &self.actor, reached).is_ok())
    }

    pub fn members_only(&self) -> Option<usize> {
        self.actor.is_admin.then(|| {
            self.spaces
                .iter()
                .filter(|reached| !reached.space.is_open() && reached.space.deleted_at.is_none())
                .count()
        })
    }
}

impl<O> Permit<O> {
    pub fn readable_spaces(&self) -> db::Builder {
        readable_by(self.actor().member_id)
    }

    pub async fn writable_space(&self, space: &Space) -> laravel::Result<Option<Reached>> {
        let reached = with_members(space.clone()).await?;
        Ok(admits(SpaceRule::Write, self.actor(), &reached)
            .is_ok()
            .then_some(reached))
    }

    pub async fn joined_spaces(&self) -> laravel::Result<Vec<Space>> {
        let joined = active_entries()
            .filter(col("entry.member_id").eq(self.actor().member_id))
            .select(["entry.space_id"]);

        Space::query()
            .filter(Space::deleted_at.is_null() & Space::id.is_in(joined))
            .get()
            .await
    }

    pub async fn reach(&self) -> laravel::Result<Reach> {
        let mut lists = lists().await?;
        let spaces = Space::query()
            .get()
            .await?
            .into_iter()
            .map(|space| Reached {
                people: lists.remove(&space.id).unwrap_or_default(),
                space,
            })
            .collect();

        Ok(Reach {
            actor: self.actor().clone(),
            spaces,
        })
    }
}

pub async fn execute_in<O: SpaceOperation>(evidence: Evidence, operation: O) -> laravel::Result<O::Output> {
    db::transaction(async |_| {
        let Admitted { actor, stamp, .. } = admit(evidence, false).await?;
        if O::RULE == SpaceRule::Claim && !actor.is_admin {
            return Err(Refusal::AdminsOnly.into());
        }

        let reached = lock_space(operation.space(), O::CHANGES_SPACE).await?;
        admits(O::RULE, &actor, &reached)?;

        operation
            .perform(SpacePermit {
                actor,
                stamp,
                reached,
                operation: PhantomData,
            })
            .await
    })
    .await
}

pub(super) async fn lock_space(id: Uuid, changes_space: bool) -> laravel::Result<Reached> {
    let space = Space::query().filter(Space::id.eq(id));
    let space = if changes_space {
        space.lock_for_update()
    } else {
        space.shared_lock()
    };
    let space = space.first().await?.ok_or(Refusal::NotFound)?;
    with_members(space).await
}

async fn with_members(space: Space) -> laravel::Result<Reached> {
    let people = active_entries()
        .filter(col("entry.space_id").eq(space.id))
        .pluck("entry.member_id")
        .await?;

    Ok(Reached { space, people })
}

pub(super) fn admits(rule: SpaceRule, actor: &Person, reached: &Reached) -> Result<(), Refusal> {
    let space = &reached.space;
    let open = space.is_open();
    let deleted = space.deleted_at.is_some();
    let on_list = reached.people.contains(&actor.member_id);
    let reads = open || on_list;
    let keeps = if open { actor.is_admin } else { on_list };
    let unattended = !open && reached.people.is_empty();
    let visible = !deleted && reads;

    let admitted = match rule {
        SpaceRule::Read => visible,
        SpaceRule::Write if visible && !on_list => return Err(Refusal::NotOnList),
        SpaceRule::Write => visible,
        SpaceRule::Keep if visible && !keeps => return Err(Refusal::AdminsOnly),
        SpaceRule::Keep => visible,
        SpaceRule::Recover => deleted && (keeps || (actor.is_admin && unattended)),
        SpaceRule::Claim if !actor.is_admin => return Err(Refusal::AdminsOnly),
        SpaceRule::Claim => !deleted && unattended,
    };

    if admitted { Ok(()) } else { Err(Refusal::NotFound) }
}

pub(super) fn readable_by(person: i64) -> db::Builder {
    let on_list =
        active_entries().filter(col("entry.space_id").eq(col("readable.id")) & col("entry.member_id").eq(person));

    db::table("spaces as readable")
        .filter(col("readable.deleted_at").is_null() & (col("readable.visibility").eq("open") | db::exists(on_list)))
        .select(["readable.id"])
}

pub(super) fn active_entries() -> db::Builder {
    db::table("space_members as entry")
        .join("people as person", col("person.member_id").eq(col("entry.member_id")))
        .filter(col("person.removed_at").is_null())
}

async fn lists() -> laravel::Result<HashMap<Uuid, Vec<i64>>> {
    let entries: Vec<(Uuid, i64)> = active_entries()
        .select(["entry.space_id", "entry.member_id"])
        .get()
        .await?;

    let mut lists: HashMap<Uuid, Vec<i64>> = HashMap::new();
    for (space, person) in entries {
        lists.entry(space).or_default().push(person);
    }

    Ok(lists)
}

pub(crate) struct NoteStamp {
    pub author: i64,
    pub client: String,
    pub credential: Option<i64>,
    pub at: laravel::time::Timestamp,
}

impl NoteStamp {
    pub(crate) fn web(stamp: Stamp) -> Self {
        Self {
            author: stamp.author(),
            client: stamp.client().into(),
            credential: None,
            at: stamp.at(),
        }
    }
}

pub(crate) struct NoteAccess {
    reached: Reached,
    author: i64,
    client: String,
    credential: Option<i64>,
    writable: bool,
}

impl NoteAccess {
    pub(crate) fn writable(&self) -> bool {
        self.writable
    }

    pub(crate) fn into_write(self, note: crate::models::Note) -> Option<super::WritableNote> {
        if self.reached.space.id != note.space_id {
            return None;
        }
        Some(super::WritableNote {
            note,
            stamp: self.write_stamp()?,
            reached: self.reached,
        })
    }

    pub(crate) fn reached(&self) -> &Reached {
        &self.reached
    }

    pub(crate) fn author(&self) -> i64 {
        self.author
    }

    pub(crate) fn write_stamp(&self) -> Option<NoteStamp> {
        self.writable.then(|| self.stamp())
    }

    pub(crate) fn attention_stamp(&self, act: Act, recipient: i64) -> Option<NoteStamp> {
        let allowed = match act {
            Act::Process | Act::Snooze => recipient == self.author,
            Act::Reply => recipient == self.author && self.writable,
            Act::Request | Act::Update | Act::Withdraw => self.writable,
        };
        allowed.then(|| self.stamp())
    }

    fn stamp(&self) -> NoteStamp {
        NoteStamp {
            author: self.author,
            client: self.client.clone(),
            credential: self.credential,
            at: laravel::now().timestamp(),
        }
    }
}

pub(crate) struct WritableColumns {
    pub space: Space,
    pub stamp: NoteStamp,
}

impl AgentPermit {
    pub(crate) async fn for_columns(self, space: Uuid) -> laravel::Result<WritableColumns> {
        let access = self.in_space(space, true).await?;
        let stamp = access.write_stamp().ok_or(Refusal::NotOnList)?;
        Ok(WritableColumns {
            space: access.reached.space,
            stamp,
        })
    }

    pub(crate) async fn for_notes(self, space: Uuid) -> laravel::Result<NoteAccess> {
        self.in_space(space, false).await
    }

    async fn in_space(self, space: Uuid, changes_space: bool) -> laravel::Result<NoteAccess> {
        let visible = self.list_spaces().filter(col("s.id").eq(space));
        if !visible.exists().await? {
            return Err(Refusal::NotFound.into());
        }
        let reached = lock_space(space, changes_space).await?;
        self.for_notes_in(reached).await
    }

    pub(super) async fn for_notes_in(&self, reached: Reached) -> laravel::Result<NoteAccess> {
        let grant: Access = self
            .list_spaces()
            .filter(col("s.id").eq(reached.space.id))
            .value("g.access")
            .await?
            .ok_or(Refusal::NotFound)?;
        Ok(NoteAccess {
            writable: grant == Access::Write && reached.people.contains(&self.owner),
            reached,
            author: self.agent(),
            credential: Some(self.credential()),
            client: self.client.clone(),
        })
    }
}

impl SpacePermit<crate::actions::notes::CreateNote> {
    pub(crate) fn for_creation(self) -> NoteAccess {
        NoteAccess {
            writable: self.may(SpaceRule::Write),
            author: self.stamp.author(),
            client: self.stamp.client().into(),
            credential: None,
            reached: self.reached,
        }
    }
}
