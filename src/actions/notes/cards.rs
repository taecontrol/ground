use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::{Timestamp, civil::Date};
use serde::{Deserialize, Serialize};

use super::{Writer, archive, digest, members, receipt, writer};
use crate::access::{NoteOperation, NotePermit, Reached, SpaceRule};
use crate::models::{Client, Member, MemberKind, Note, Receipt};

#[derive(Serialize)]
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

pub async fn assignees(permit: &Reached) -> laravel::Result<Vec<Assignee>> {
    let mut people = permit
        .readers()
        .await?
        .into_iter()
        .map(Assignee::from)
        .collect::<Vec<_>>();
    people.sort_by_key(|person| person.name.to_lowercase());
    Ok(people)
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
    if state.is_some_and(|id| !reached.space.states.0.iter().any(|s| s.id == id))
        || due.is_some_and(|day| day.year() < 1)
    {
        return Err(laravel::abort(422));
    }
    if let Some(id) = assignment
        && !reached.can_read(id, true).await?
    {
        return Err(laravel::abort(422));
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
    version: i32,
    value: Option<Values>,
}

impl Card {
    fn new(
        version: i32,
        state: Option<i32>,
        assignee: Option<i64>,
        due: Option<Date>,
        external_reference: Option<String>,
        members: &HashMap<i64, Member>,
    ) -> Self {
        let value = state.zip(assignee).map(|(state, id)| Values {
            state,
            assignee: Assignee {
                id,
                name: members[&id].name.clone(),
                kind: members[&id].kind,
            },
            due,
            external_reference,
        });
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

pub async fn history(note: &Note, from: i32) -> laravel::Result<Vec<Revision>> {
    if note.card_version == 0 {
        return Ok(vec![]);
    }
    let mut rows = db::table("note_versions")
        .filter(
            col("note_id").eq(note.id)
                & col("card_version").ge(from.max(1))
                & col("card_version").lt(note.card_version),
        )
        .select([
            "card_version",
            "state",
            "assignee",
            "due",
            "card_by",
            "card_client",
            "card_at",
            "external_reference",
        ])
        .distinct()
        .order_by(col("card_version").asc())
        .get::<(
            i32,
            Option<i32>,
            Option<i64>,
            Option<Date>,
            i64,
            Client,
            Timestamp,
            Option<String>,
        )>()
        .await?;
    rows.push((
        note.card_version,
        note.state,
        note.assignee,
        note.due,
        note.card_by.ok_or_else(|| laravel::abort(500))?,
        note.card_client.ok_or_else(|| laravel::abort(500))?,
        note.card_at.ok_or_else(|| laravel::abort(500))?,
        note.external_reference.clone(),
    ));
    let members = members(rows.iter().flat_map(|row| row.2.into_iter().chain([row.4]))).await?;
    Ok(rows
        .into_iter()
        .map(
            |(version, state, assignee, due, by, client, at, external_reference)| Revision {
                card: Card::new(version, state, assignee, due, external_reference, &members),
                by: writer(&members, by, client),
                at,
            },
        )
        .collect())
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

impl Change {
    fn conflicts(&self, before: Option<&Values>, after: Option<&Values>) -> bool {
        let (Some(before), Some(after)) = (before, after) else {
            return true;
        };
        match self {
            Self::Create { .. } | Self::Remove => true,
            Self::Reference { .. } => before.external_reference != after.external_reference,
            Self::State { .. } => before.state != after.state,
            Self::Assignee { .. } => before.assignee.id != after.assignee.id,
            Self::Date { .. } | Self::ClearDate => before.due != after.due,
        }
    }
}

fn reference(value: Option<String>) -> laravel::Result<Option<String>> {
    let Some(text) = value else {
        return Ok(None);
    };
    let text = text.trim();
    if text.len() > 2048
        || text
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
    {
        return Err(laravel::abort(422));
    }
    Ok((!text.is_empty()).then(|| text.to_owned()))
}

pub struct UpdateCard {
    pub number: i64,
    pub request: Uuid,
    pub seen_card: i32,
    pub change: Change,
}

#[derive(Serialize)]
pub struct Answer {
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
        let input_digest = digest(&(self.seen_card, &self.change));
        if let Some(receipt) = receipt(&key_digest, &input_digest).await? {
            let version = receipt.card_version.ok_or_else(|| laravel::abort(500))?;
            let current = history(note, version)
                .await?
                .into_iter()
                .next()
                .ok_or_else(|| laravel::abort(500))?
                .card;
            return Ok(Answer {
                states,
                current,
                superseded: note.card_version > version,
                conflict: None,
            });
        }

        if self.seen_card > note.card_version {
            return Err(laravel::abort(422));
        }
        if self.seen_card < note.card_version {
            let mut versions = history(note, self.seen_card).await?;
            let clash = (0..versions.len()).rev().find(|&i| {
                if versions[i].card.version <= self.seen_card {
                    return false;
                }
                let before = i.checked_sub(1).and_then(|j| versions[j].card.value.as_ref());
                self.change.conflicts(before, versions[i].card.value.as_ref())
            });
            if let Some(i) = clash {
                let current = Card::of(note, &members(note.assignee).await?);
                return Ok(Answer {
                    states,
                    current,
                    superseded: false,
                    conflict: Some(versions.swap_remove(i)),
                });
            }
        }

        if note.state.is_none() != matches!(self.change, Change::Create { .. }) {
            return Err(laravel::abort(422));
        }
        let assignment = match self.change {
            Change::Create { assignee, .. } | Change::Assignee { assignee } => Some(assignee),
            _ => None,
        };
        let mut external_reference = note.external_reference.clone();
        let (state, assignee, due) = match self.change {
            Change::Create {
                state,
                assignee,
                due,
                external_reference: value,
            } => {
                external_reference = reference(value)?;
                (Some(state), Some(assignee), due)
            }
            Change::Reference {
                external_reference: value,
            } => {
                external_reference = reference(value)?;
                (note.state, note.assignee, note.due)
            }
            Change::State { state } => (Some(state), note.assignee, note.due),
            Change::Assignee { assignee } => (note.state, Some(assignee), note.due),
            Change::Date { due } => (note.state, note.assignee, Some(due)),
            Change::ClearDate => (note.state, note.assignee, None),
            Change::Remove => {
                external_reference = None;
                (None, None, None)
            }
        };
        validate(permit.reached(), state, due, assignment).await?;
        let wrote = external_reference != note.external_reference
            || (state, assignee, due) != (note.state, note.assignee, note.due);
        let mut note = permit.into_note();
        if wrote {
            archive(&note).await?;
            update!(note {
                card_version: note.card_version + 1,
                state,
                assignee,
                due,
                external_reference,
                card_by: stamp.author(),
                card_client: stamp.client(),
                card_at: stamp.at(),
            })
            .await?;
        }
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
            states,
            current,
            superseded: false,
            conflict: None,
        })
    }
}
