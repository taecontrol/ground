use laravel::db::{self, Json, col};
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::access::NoteStamp;
use crate::models::Note;

#[derive(Debug, thiserror::Error, laravel::errors::Status)]
#[error("The card or its destination has changed.")]
#[status(409)]
pub(super) struct StalePosition;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Placement {
    movement: Uuid,
    #[serde(deserialize_with = "Option::deserialize")]
    gap: Option<Gap>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Gap {
    #[serde(deserialize_with = "Option::deserialize")]
    previous: Option<i64>,
    #[serde(deserialize_with = "Option::deserialize")]
    next: Option<i64>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Slot {
    number: i64,
    movement: Uuid,
}

impl Placement {
    pub(super) fn applied(&self, number: i64, order: &[Slot], wrote: bool, movement: Uuid) -> bool {
        let expected = if wrote { movement } else { self.movement };
        order
            .iter()
            .any(|slot| slot.number == number && slot.movement == expected)
    }
}

impl Gap {
    fn index(&self, cards: &[Slot]) -> laravel::Result<usize> {
        let index = match self.previous {
            None => 0,
            Some(previous) => {
                cards
                    .iter()
                    .position(|slot| slot.number == previous)
                    .ok_or(StalePosition)?
                    + 1
            }
        };
        if cards.get(index).map(|slot| slot.number) != self.next {
            return Err(StalePosition.into());
        }
        Ok(index)
    }
}

fn current(space: Uuid, state: i32) -> db::Builder {
    db::table("board_orders").filter(col("space_id").eq(space) & col("state").eq(state) & col("current").eq(true))
}

pub(super) async fn load(space: Uuid, state: i32) -> laravel::Result<Vec<Slot>> {
    Ok(current(space, state)
        .value::<Json<Vec<Slot>>>("cards")
        .await?
        .map(|cards| cards.0)
        .unwrap_or_default())
}

async fn save(space: Uuid, state: i32, cards: Vec<Slot>, stamp: &NoteStamp) -> laravel::Result<()> {
    current(space, state).update(db::values! {current:false}).await?;
    db::table("board_orders")
        .insert(db::values! {
            space_id:space, state:state, cards:Json(cards), author:stamp.author, client:stamp.client.as_str(),
            credential:stamp.credential, at:stamp.at
        })
        .await?;
    Ok(())
}

pub(in crate::actions) async fn place(
    note: &Note,
    from: Option<i32>,
    to: Option<i32>,
    placement: Option<(&Placement, Uuid)>,
    stamp: &NoteStamp,
) -> laravel::Result<bool> {
    if from == to && placement.is_none() {
        return Ok(false);
    }
    crate::actions::changes::serialize().await?;
    let mut destination = Vec::new();
    let mut original = None;
    if let Some(state) = from {
        let mut source = load(note.space_id, state).await?;
        let index = source
            .iter()
            .position(|slot| slot.number == note.number)
            .ok_or(StalePosition)?;
        let removed = source.remove(index);
        if placement.is_some_and(|(drop, _)| drop.movement != removed.movement) {
            return Err(StalePosition.into());
        }
        if from == to {
            original = Some(index);
            destination = source;
        } else {
            save(note.space_id, state, source, stamp).await?;
        }
    }
    if let Some(state) = to {
        if from != to {
            destination = load(note.space_id, state).await?;
        }
        let index = match placement.and_then(|(drop, _)| drop.gap.as_ref()) {
            Some(gap) => gap.index(&destination)?,
            None => destination.len(),
        };
        if original == Some(index) {
            return Ok(false);
        }
        destination.insert(
            index,
            Slot {
                number: note.number,
                movement: placement.map(|(_, token)| token).unwrap_or_else(Uuid::new_v4),
            },
        );
        save(note.space_id, state, destination, stamp).await?;
    }
    Ok(true)
}

pub(super) async fn merge(space: Uuid, from: i32, to: i32, stamp: &NoteStamp) -> laravel::Result<()> {
    let source = load(space, from).await?;
    if source.is_empty() {
        return Ok(());
    }
    let mut destination = load(space, to).await?;
    destination.extend(source.into_iter().map(|slot| Slot {
        movement: Uuid::new_v4(),
        ..slot
    }));
    save(space, from, vec![], stamp).await?;
    save(space, to, destination, stamp).await
}

pub(in crate::actions) async fn forget(note: &Note) -> laravel::Result<()> {
    let space = note.space_id;
    let number = note.number;
    db::query!(
        "UPDATE board_orders SET cards = (
            SELECT coalesce(jsonb_agg(card ORDER BY ordinal), '[]'::jsonb)
            FROM jsonb_array_elements(cards) WITH ORDINALITY AS slots(card, ordinal)
            WHERE (card->>'number')::bigint <> {number}
         ) WHERE space_id = {space} AND cards @> jsonb_build_array(jsonb_build_object('number', {number}::bigint))"
    )
    .statement()
    .await?;
    Ok(())
}
