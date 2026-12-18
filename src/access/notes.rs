use std::marker::PhantomData;

use laravel::db::{self, col};
use laravel::str::Uuid;

use super::spaces::{admits, lists, readable_by};
use super::{Admitted, Evidence, Refusal, Stamp, admit};
use crate::access::{Reached, SpaceRule};
use crate::models::{Note, Person, Space};

pub trait NoteOperation: Sized + Send {
    type Output: Send;

    const RULE: SpaceRule;
    const REACHES_TRASH: bool = false;
    const CHANGES_SPACE: bool = false;

    fn number(&self) -> i64;

    fn perform(self, permit: NotePermit<Self>) -> impl Future<Output = laravel::Result<Self::Output>> + Send;
}

pub struct NotePermit<O> {
    actor: Person,
    stamp: Stamp,
    reached: Reached,
    note: Note,
    operation: PhantomData<O>,
}

impl<O> NotePermit<O> {
    pub fn actor(&self) -> &Person {
        &self.actor
    }

    pub fn stamp(&self) -> Stamp {
        self.stamp
    }

    pub fn space(&self) -> &Space {
        &self.reached.space
    }

    pub fn note(&self) -> &Note {
        &self.note
    }

    pub fn may(&self, rule: SpaceRule) -> bool {
        admits(rule, &self.actor, &self.reached).is_ok()
    }

    pub fn readable_spaces(&self) -> db::Builder {
        readable_by(&self.actor)
    }

    pub async fn readers(&self) -> laravel::Result<Vec<Person>> {
        let active = Person::query()
            .with(Person::member)
            .filter(Person::removed_at.is_null());
        let candidates = if self.space().is_open() {
            active
        } else {
            active.filter(Person::member_id.is_in(self.reached.people.clone()))
        };
        Ok(candidates
            .get()
            .await?
            .into_iter()
            .filter(|person| admits(SpaceRule::Read, person, &self.reached).is_ok())
            .collect())
    }

    pub async fn can_assign(&self, member: i64) -> laravel::Result<bool>
    where
        O: NoteOperation,
    {
        let active = Person::query().filter(Person::member_id.eq(member) & Person::removed_at.is_null());
        let candidate = if O::RULE == SpaceRule::Read {
            active
        } else {
            active.shared_lock()
        };
        let person = candidate.first().await?;
        Ok(person.is_some_and(|person| admits(SpaceRule::Read, &person, &self.reached).is_ok()))
    }

    pub fn into_note(self) -> Note {
        self.note
    }
}

pub async fn execute_on_note<O: NoteOperation>(evidence: Evidence, operation: O) -> laravel::Result<O::Output> {
    db::transaction(async |_| {
        let Admitted { actor, .. } = admit(evidence, false).await?;
        let number = operation.number();

        let space: Option<Uuid> = db::table("notes")
            .filter(col("number").eq(number))
            .value("space_id")
            .await?;
        let Some(space) = space else {
            return Err(Refusal::NotFound.into());
        };
        let found = Space::query().filter(Space::id.eq(space));
        let found = if O::CHANGES_SPACE {
            found.lock_for_update()
        } else {
            found.shared_lock()
        };
        let Some(found) = found.first().await? else {
            return Err(Refusal::NotFound.into());
        };
        let reached = Reached {
            people: lists(Some(space)).await?.remove(&space).unwrap_or_default(),
            space: found,
        };
        admits(SpaceRule::Read, &actor, &reached)?;

        let note = Note::query().filter(Note::number.eq(number) & Note::space_id.eq(space));
        let note = if O::RULE == SpaceRule::Read {
            note.shared_lock()
        } else {
            note.lock_for_update()
        };
        let Some(note) = note.first().await? else {
            return Err(Refusal::NotFound.into());
        };
        let reaches = O::REACHES_TRASH && admits(SpaceRule::Write, &actor, &reached).is_ok();
        if note.trashed_at.is_some() && !reaches {
            return Err(Refusal::NotFound.into());
        }
        admits(O::RULE, &actor, &reached)?;
        let stamp = Stamp::by(&actor, laravel::now().timestamp());

        operation
            .perform(NotePermit {
                actor,
                stamp,
                reached,
                note,
                operation: PhantomData,
            })
            .await
    })
    .await
}
