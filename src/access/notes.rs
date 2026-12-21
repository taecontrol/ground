use std::marker::PhantomData;

use laravel::db::{self, col};
use laravel::str::Uuid;

use super::credentials::AgentPermit;
use super::spaces::{admits, lock_space, readable_by};
use super::{Admitted, Evidence, Refusal, Stamp, admit};
use crate::access::{Reached, SpaceRule};
use crate::models::{Note, Person, Space};

pub trait NoteOperation: Sized + Send {
    type Output: Send;

    const RULE: SpaceRule;
    const LOCK_FOR_UPDATE: bool = !matches!(Self::RULE, SpaceRule::Read);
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
        readable_by(self.actor.member_id)
    }

    pub fn reached(&self) -> &Reached {
        &self.reached
    }

    pub fn into_note(self) -> Note {
        self.note
    }
}

pub async fn execute_on_note<O: NoteOperation>(evidence: Evidence, operation: O) -> laravel::Result<O::Output> {
    db::transaction(async |_| {
        let Admitted { actor, .. } = admit(evidence, false).await?;
        let number = operation.number();

        let reached = note_space(number, O::CHANGES_SPACE, None).await?;
        admits(SpaceRule::Read, &actor, &reached)?;
        let note = locked_note(number, reached.space.id, O::LOCK_FOR_UPDATE)
            .await?
            .ok_or(Refusal::NotFound)?;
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

async fn note_space(number: i64, changes_space: bool, readable: Option<db::Builder>) -> laravel::Result<Reached> {
    let space: Uuid = db::table("notes")
        .filter(col("number").eq(number))
        .filter(readable.map(|spaces| col("space_id").is_in(spaces)))
        .value("space_id")
        .await?
        .ok_or(Refusal::NotFound)?;
    lock_space(space, changes_space).await
}

async fn locked_note(number: i64, space: Uuid, for_update: bool) -> laravel::Result<Option<Note>> {
    let note = Note::query().filter(Note::number.eq(number) & Note::space_id.eq(space));
    if for_update {
        note.lock_for_update().first().await
    } else {
        note.shared_lock().first().await
    }
}

impl NotePermit<crate::actions::notes::SaveNote> {
    pub(crate) fn into_edit(self) -> (Note, super::NoteStamp) {
        (self.note, super::NoteStamp::web(self.stamp))
    }
}

pub(crate) struct WritableNote {
    pub note: Note,
    pub reached: Reached,
    pub stamp: super::NoteStamp,
}

impl NotePermit<crate::actions::notes::cards::UpdateCard> {
    pub(crate) fn into_card_edit(self) -> WritableNote {
        WritableNote {
            note: self.note,
            reached: self.reached,
            stamp: super::NoteStamp::web(self.stamp),
        }
    }
}

impl super::SpacePermit<crate::actions::spaces::states::SaveState> {
    pub(crate) async fn cards_in(&self, state: i32) -> laravel::Result<impl Iterator<Item = WritableNote>> {
        let notes = Note::query()
            .filter(Note::space_id.eq(self.space().id) & Note::state.eq(state))
            .order_by(Note::id.asc())
            .limit(50)
            .lock_for_update()
            .get()
            .await?;
        Ok(notes.into_iter().map(|note| WritableNote {
            note,
            reached: self.reached().clone(),
            stamp: super::NoteStamp::web(Stamp::by(self.actor(), laravel::now().timestamp())),
        }))
    }
}

impl AgentPermit {
    pub(crate) fn readable_spaces(&self) -> db::Builder {
        self.list_spaces().select(["s.id"])
    }

    pub(crate) async fn search_spaces(&self, requested: Option<Uuid>) -> laravel::Result<Vec<Space>> {
        let locked: Vec<Uuid> = db::table("spaces")
            .filter(col("id").is_in(self.readable_spaces()))
            .filter(col("id").eq_if_some(requested))
            .order_by(col("id").asc())
            .shared_lock()
            .pluck("id")
            .await?;
        Space::query()
            .filter(Space::id.is_in(locked) & Space::id.is_in(self.readable_spaces()))
            .get()
            .await
    }

    pub(crate) async fn for_edit(&self, number: i64) -> laravel::Result<(Note, super::NoteAccess)> {
        let reached = note_space(number, false, Some(self.readable_spaces())).await?;
        let access = self.for_notes_in(reached).await?;
        let note = locked_note(number, access.reached().space.id, true)
            .await?
            .filter(|note| note.trashed_at.is_none())
            .ok_or(Refusal::NotFound)?;
        Ok((note, access))
    }

    pub(crate) async fn read_note(&self, number: i64) -> laravel::Result<Option<(Space, Note)>> {
        let space = match note_space(number, false, Some(self.readable_spaces())).await {
            Ok(reached) => reached.space,
            Err(e) if matches!(e.downcast_ref::<Refusal>(), Some(Refusal::NotFound)) => return Ok(None),
            Err(e) => return Err(e),
        };
        if !self.list_spaces().filter(col("s.id").eq(space.id)).exists().await? {
            return Ok(None);
        }
        Ok(locked_note(number, space.id, false)
            .await?
            .filter(|note| note.trashed_at.is_none())
            .map(|note| (space, note)))
    }
}
