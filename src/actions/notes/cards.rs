use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date};
use serde::{Deserialize, Serialize};

use super::{Writer, archive, board, digest, members, receipt, writer};
use crate::access::{NoteOperation, NotePermit, Reached, SpaceRule, WritableNote};
use crate::models::{Member, MemberKind, Note, Receipt};

pub(in crate::actions) mod agent;

#[derive(Debug, thiserror::Error, laravel::errors::Status)]
#[error("Invalid card field: {0}")]
#[status(422)]
pub(in crate::actions) struct InvalidCard(pub(in crate::actions) &'static str);

#[derive(Clone, Serialize)]
pub struct Assignee {
    pub id: i64,
    name: String,
    kind: MemberKind,
}

impl From<Member> for Assignee {
    fn from(member: Member) -> Self {
        Self {
            id: member.id,
            name: member.name,
            kind: member.kind,
        }
    }
}

pub fn assignees_from(readers: &[Member]) -> Vec<Assignee> {
    let mut people = readers.iter().cloned().map(Assignee::from).collect::<Vec<_>>();
    people.sort_by_key(|person| (person.name.to_lowercase(), person.id));
    people
}

pub async fn assignees(permit: &Reached) -> laravel::Result<Vec<Assignee>> {
    Ok(assignees_from(&permit.readers().await?))
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct InitialCard {
    pub state: i32,
    pub assignee: i64,
    pub due: Option<Date>,
}

pub(super) async fn validate(
    reached: &Reached,
    state: Option<i32>,
    due: Option<Date>,
    assignment: Option<i64>,
) -> laravel::Result<()> {
    if state.is_some_and(|id| !reached.space.states.0.iter().any(|s| s.id == id)) {
        return Err(InvalidCard("state").into());
    }
    if due.is_some_and(|day| day.year() < 1) {
        return Err(InvalidCard("due").into());
    }
    if let Some(id) = assignment
        && !reached.can_read(id, true).await?
    {
        return Err(InvalidCard("assignee").into());
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Values {
    state: i32,
    assignee: Assignee,
    due: Option<Date>,
    external_reference: Option<String>,
}

#[derive(Serialize)]
pub struct Card {
    pub(crate) version: i32,
    pub(crate) value: Option<Values>,
}

impl Values {
    pub(in crate::actions) fn new(
        state: i32,
        assignee: &Member,
        due: Option<Date>,
        external_reference: Option<String>,
    ) -> Self {
        Self {
            state,
            assignee: Assignee {
                id: assignee.id,
                name: assignee.name.clone(),
                kind: assignee.kind,
            },
            due,
            external_reference,
        }
    }
}

impl Card {
    pub(super) fn new(
        version: i32,
        state: Option<i32>,
        assignee: Option<i64>,
        due: Option<Date>,
        external_reference: Option<String>,
        members: &HashMap<i64, Member>,
    ) -> Self {
        let value = state
            .zip(assignee)
            .map(|(state, id)| Values::new(state, &members[&id], due, external_reference));
        Self { version, value }
    }

    pub fn of(note: &Note, members: &HashMap<i64, Member>) -> Self {
        Self::new(
            note.card_version,
            note.state,
            note.assignee,
            note.due,
            note.external_reference.clone(),
            members,
        )
    }
}

#[derive(Serialize)]
pub struct Revision {
    #[serde(flatten)]
    card: Card,
    by: Writer,
    at: Timestamp,
}

#[derive(db::FromRow)]
struct Recorded {
    card_version: i32,
    state: Option<i32>,
    assignee: Option<i64>,
    due: Option<Date>,
    external_reference: Option<String>,
    card_by: i64,
    card_client: String,
    card_at: Timestamp,
}

impl Recorded {
    fn archived(note: &Note) -> db::Builder {
        db::table("note_versions").filter(col("note_id").eq(note.id)).select([
            "card_version",
            "state",
            "assignee",
            "due",
            "external_reference",
            "card_by",
            "card_client",
            "card_at",
        ])
    }

    async fn since(note: &Note, from: i32) -> laravel::Result<Vec<Self>> {
        let mut rows = Self::archived(note)
            .filter(col("card_version").ge(from.max(1)) & col("card_version").lt(note.card_version))
            .distinct()
            .order_by(col("card_version").asc())
            .get::<Self>()
            .await?;
        rows.push(Self {
            card_version: note.card_version,
            state: note.state,
            assignee: note.assignee,
            due: note.due,
            external_reference: note.external_reference.clone(),
            card_by: note.card_by.ok_or_else(|| laravel::abort(500))?,
            card_client: note.card_client.clone().ok_or_else(|| laravel::abort(500))?,
            card_at: note.card_at.ok_or_else(|| laravel::abort(500))?,
        });
        Ok(rows)
    }

    fn participants(&self) -> impl Iterator<Item = i64> {
        self.assignee.into_iter().chain([self.card_by])
    }

    fn card(self, members: &HashMap<i64, Member>) -> Card {
        Card::new(
            self.card_version,
            self.state,
            self.assignee,
            self.due,
            self.external_reference,
            members,
        )
    }

    fn revision(self, members: &HashMap<i64, Member>) -> Revision {
        Revision {
            by: writer(members, self.card_by, &self.card_client),
            at: self.card_at,
            card: self.card(members),
        }
    }
}

pub(super) async fn history(note: &Note) -> laravel::Result<Vec<Revision>> {
    if note.card_version == 0 {
        return Ok(vec![]);
    }
    let rows = Recorded::since(note, 1).await?;
    let members = members(rows.iter().flat_map(Recorded::participants)).await?;
    Ok(rows.into_iter().map(|row| row.revision(&members)).collect())
}

async fn replay(note: &Note, version: i32) -> laravel::Result<Card> {
    if version == note.card_version {
        return Ok(Card::of(note, &members(note.assignee).await?));
    }
    let row = Recorded::archived(note)
        .filter(col("card_version").eq(version))
        .first::<Recorded>()
        .await?
        .ok_or_else(|| laravel::abort(500))?;
    let members = members(row.assignee).await?;
    Ok(row.card(&members))
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Change {
    Create {
        state: i32,
        assignee: i64,
        due: Option<Date>,
        external_reference: Option<String>,
    },
    Reference {
        #[serde(deserialize_with = "Option::deserialize")]
        external_reference: Option<String>,
    },
    State {
        state: i32,
    },
    Assignee {
        assignee: i64,
    },
    Date {
        due: Date,
    },
    ClearDate,
    Remove,
}

#[derive(Clone, Copy, Default, PartialEq)]
struct Fields<'a> {
    state: Option<i32>,
    assignee: Option<i64>,
    due: Option<Date>,
    external_reference: Option<&'a str>,
}

impl Change {
    fn apply<'a>(&'a self, current: Fields<'a>) -> laravel::Result<Fields<'a>> {
        Ok(match self {
            Self::Create {
                state,
                assignee,
                due,
                external_reference,
            } => Fields {
                state: Some(*state),
                assignee: Some(*assignee),
                due: *due,
                external_reference: reference(external_reference.as_deref())?,
            },
            Self::Reference { external_reference } => Fields {
                external_reference: reference(external_reference.as_deref())?,
                ..current
            },
            Self::State { state } => Fields {
                state: Some(*state),
                ..current
            },
            Self::Assignee { assignee } => Fields {
                assignee: Some(*assignee),
                ..current
            },
            Self::Date { due } => Fields {
                due: Some(*due),
                ..current
            },
            Self::ClearDate => Fields { due: None, ..current },
            Self::Remove => Fields::default(),
        })
    }

    async fn conflict(&self, note: &Note, seen: i32) -> laravel::Result<Option<Recorded>> {
        let mut rows = Recorded::since(note, seen).await?;
        while let Some(after) = rows.pop() {
            if after.card_version <= seen {
                break;
            }
            if rows.last().is_none_or(|before| self.conflicts(before, &after)) {
                return Ok(Some(after));
            }
        }
        Ok(None)
    }

    fn conflicts(&self, before: &Recorded, after: &Recorded) -> bool {
        if before.state.is_none() || after.state.is_none() {
            return true;
        }
        match self {
            Self::Create { .. } | Self::Remove => true,
            Self::Reference { .. } => before.external_reference != after.external_reference,
            Self::State { .. } => before.state != after.state,
            Self::Assignee { .. } => before.assignee != after.assignee,
            Self::Date { .. } | Self::ClearDate => before.due != after.due,
        }
    }
}

pub(in crate::actions) fn reference(value: Option<&str>) -> laravel::Result<Option<&str>> {
    let Some(text) = value else {
        return Ok(None);
    };
    let text = text.trim();
    if text.len() > 2048
        || text
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
    {
        return Err(InvalidCard("external_reference").into());
    }
    Ok((!text.is_empty()).then_some(text))
}

pub struct UpdateCard {
    pub number: i64,
    pub request: Uuid,
    pub seen_card: i32,
    pub change: Change,
    pub placement: Option<board::Placement>,
}

#[derive(Serialize)]
pub struct Answer {
    #[serde(skip_serializing_if = "Option::is_none")]
    order: Option<Vec<board::Slot>>,
    states: Vec<crate::models::State>,
    current: Card,
    superseded: bool,
    pub conflict: Option<Revision>,
}

impl NoteOperation for UpdateCard {
    type Output = Answer;
    const RULE: SpaceRule = SpaceRule::Write;

    fn number(&self) -> i64 {
        self.number
    }

    async fn perform(self, permit: NotePermit<Self>) -> laravel::Result<Answer> {
        let states = permit.space().states.0.clone();
        let note = permit.note();
        let stamp = permit.stamp();
        let key_digest = digest(&("card", stamp.author(), note.id, self.request));
        let moving = matches!(self.change, Change::State { .. });
        let placement = self.placement.as_ref().map(|drop| {
            let token = digest(&("movement", &key_digest));
            (
                drop,
                Uuid::from_slice(&token[..16]).expect("a digest contains 16 bytes"),
            )
        });
        let input_digest = match &self.placement {
            Some(gap) if moving => digest(&(self.seen_card, &self.change, gap)),
            Some(_) => return Err(laravel::abort(422)),
            None => digest(&(self.seen_card, &self.change)),
        };
        if let Some(receipt) = receipt(&key_digest, &input_digest).await? {
            let version = receipt.card_version.ok_or_else(|| laravel::abort(500))?;
            let current = replay(note, version).await?;
            let order = match note.state {
                Some(state) if moving && version == note.card_version => Some(board::load(note.space_id, state).await?),
                _ => None,
            };
            let superseded = note.card_version > version
                || placement.is_some_and(|(drop, movement)| {
                    !drop.applied(
                        note.number,
                        order.as_deref().unwrap_or_default(),
                        receipt.wrote,
                        movement,
                    )
                });
            return Ok(Answer {
                order,
                states,
                current,
                superseded,
                conflict: None,
            });
        }

        if self.seen_card > note.card_version {
            return Err(laravel::abort(422));
        }
        if self.seen_card < note.card_version
            && let Some(conflict) = self.change.conflict(note, self.seen_card).await?
        {
            let members = members(conflict.participants().chain(note.assignee)).await?;
            return Ok(Answer {
                order: None,
                states,
                current: Card::of(note, &members),
                superseded: false,
                conflict: Some(conflict.revision(&members)),
            });
        }

        let mut target = permit.into_card_edit();
        let wrote = write(&mut target, self.change, placement).await?;
        let note = target.note;
        create!(Receipt {
            key_digest,
            input_digest,
            note_id: note.id,
            card_version: note.card_version,
            text_version: note.text_version,
            seen_text: note.text_version,
            wrote,
        })
        .await?;
        let current = Card::of(&note, &members(note.assignee).await?);
        Ok(Answer {
            order: match note.state {
                Some(state) if moving => Some(board::load(note.space_id, state).await?),
                _ => None,
            },
            states,
            current,
            superseded: false,
            conflict: None,
        })
    }
}

pub(in crate::actions) async fn move_all(
    permit: &crate::access::SpacePermit<crate::actions::spaces::states::SaveState>,
    from: i32,
    state: i32,
) -> laravel::Result<()> {
    loop {
        let mut cards = permit.cards_in(from).await?.peekable();
        if cards.peek().is_none() {
            return board::merge(
                permit.space().id,
                from,
                state,
                &crate::access::NoteStamp::web(permit.stamp()),
            )
            .await;
        }
        for mut card in cards {
            write_fields(&mut card, Change::State { state }).await?;
        }
    }
}

async fn write(
    target: &mut WritableNote,
    change: Change,
    placement: Option<(&board::Placement, Uuid)>,
) -> laravel::Result<bool> {
    let from = target.note.state;
    let edited = write_fields(target, change).await?;
    let note = &target.note;
    let moved = board::place(note, from, note.state, placement, &target.stamp).await?;
    if moved && !edited {
        crate::actions::webhooks::note(note.space_id, "card_reordered", note.number).await?;
    }
    Ok(edited || moved)
}

async fn write_fields(target: &mut WritableNote, change: Change) -> laravel::Result<bool> {
    let WritableNote { note, reached, stamp } = target;
    if note.state.is_none() != matches!(change, Change::Create { .. }) {
        return Err(InvalidCard("change").into());
    }
    let assignment = match change {
        Change::Create { assignee, .. } | Change::Assignee { assignee } => Some(assignee),
        _ => None,
    };
    let current = Fields {
        state: note.state,
        assignee: note.assignee,
        due: note.due,
        external_reference: note.external_reference.as_deref(),
    };
    let next = change.apply(current)?;
    validate(reached, next.state, next.due, assignment).await?;
    if next == current {
        return Ok(false);
    }
    let kind = match change {
        Change::Create { .. } => "card_created",
        Change::Remove => "card_removed",
        Change::State { .. } => "moved",
        Change::Assignee { .. } => "assignee_changed",
        Change::Date { .. } | Change::ClearDate => "due_changed",
        Change::Reference { .. } => "reference_changed",
    };
    let previous = current.state;
    let previous_assignee = current.assignee;
    let Fields {
        state,
        assignee,
        due,
        external_reference,
    } = next;
    let external_reference = external_reference.map(str::to_owned);

    archive(note).await?;
    update!(note {
        card_version: note.card_version + 1,
        state,
        assignee,
        due,
        external_reference,
        card_by: stamp.author,
        card_client: &stamp.client,
        card_credential: stamp.credential,
        card_at: stamp.at,
    })
    .await?;
    let requests =
        crate::actions::attention::for_card(note, previous, previous_assignee, &reached.space.states.0, stamp.author)
            .await?;
    crate::actions::changes::card(note, stamp, kind, previous).await?;
    for request in requests {
        request
            .record(note, (stamp.author, &stamp.client, stamp.credential, stamp.at))
            .await?;
    }
    Ok(true)
}

pub fn reference_in_use(error: &laravel::Error) -> bool {
    let Some(db::DatabaseError::Database(detail)) = error.downcast_ref::<db::DatabaseError>() else {
        return false;
    };
    detail.constraint.as_deref() == Some("notes_space_external_reference_unique")
}
