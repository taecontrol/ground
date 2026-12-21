use std::collections::HashMap;

use laravel::db::{self, col};
use laravel::model::update;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::access::{SpaceOperation, SpacePermit, SpaceRule};
use crate::actions::notes::cards;
use crate::models::{Change, ColumnCategory, SpaceEvent, SpaceEventKind, State};

#[derive(Default, PartialEq, Serialize, Deserialize)]
pub struct CardCounts {
    active: i64,
    trash: i64,
}

pub(super) async fn counts(space: Uuid) -> laravel::Result<HashMap<i32, CardCounts>> {
    let rows = db::table("notes")
        .filter(col("space_id").eq(space) & col("state").is_not_null())
        .select((
            col("state"),
            db::raw!("count(*) filter (where trashed_at is null)"),
            col("trashed_at").count(),
        ))
        .group_by(["state"])
        .get::<(i32, i64, i64)>()
        .await?;
    Ok(rows
        .into_iter()
        .map(|(id, active, trash)| (id, CardCounts { active, trash }))
        .collect())
}

pub(in crate::actions) async fn deleted(space: Uuid) -> laravel::Result<Vec<State>> {
    let events = SpaceEvent::query()
        .filter(SpaceEvent::space_id.eq(space) & SpaceEvent::kind.eq(SpaceEventKind::StateDeleted))
        .get()
        .await?;
    events
        .into_iter()
        .map(|event| {
            let mut detail = event.detail.ok_or_else(|| laravel::abort(500))?;
            Ok(serde_json::from_value(detail["from"].take())?)
        })
        .collect()
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StateChange {
    Add {
        request: Uuid,
        name: String,
        #[serde(flatten)]
        choice: CategoryChoice,
    },
    Delete {
        seen: State,
        destination: Option<State>,
        counts: CardCounts,
    },
    Edit {
        seen: State,
        name: Option<String>,
        #[serde(flatten)]
        choice: CategoryChoice,
    },
}

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum CategoryChoice {
    Category { category: ColumnCategory },
    Completion { finished: bool },
}

impl CategoryChoice {
    fn resolve(self, seen: Option<&State>) -> ColumnCategory {
        match self {
            Self::Category { category } => category,
            Self::Completion { finished } => match seen {
                Some(state) if state.is_finished() == finished => state.category,
                Some(state) => ColumnCategory::from_finished(state.id, finished),
                None if finished => ColumnCategory::Finished,
                None => ColumnCategory::Pending,
            },
        }
    }
}

pub struct SaveState {
    pub space: Uuid,
    pub change: StateChange,
}

#[derive(Serialize)]
pub struct SavedState {
    id: i32,
    states: Vec<State>,
}

pub(in crate::actions) fn label(name: String) -> laravel::Result<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        return Err(laravel::abort(422));
    }
    Ok(name.to_owned())
}

pub(in crate::actions) fn last_id(states: &[State], retired: &[State]) -> i32 {
    states.iter().chain(retired).map(|s| s.id).max().unwrap_or_default()
}

pub(in crate::actions) fn new_column(id: i32, request: Uuid, name: String, category: ColumnCategory) -> State {
    State {
        id,
        en: name.clone(),
        es: name,
        category,
        request: Some(request),
    }
}

pub(in crate::actions) fn edited(
    seen: &State,
    name: Option<String>,
    category: ColumnCategory,
) -> laravel::Result<State> {
    let mut next = seen.clone();
    if let Some(name) = name {
        next.en = label(name)?;
        next.es.clone_from(&next.en);
    }
    next.category = category;
    Ok(next)
}

impl SpaceOperation for SaveState {
    type Output = SavedState;
    const RULE: SpaceRule = SpaceRule::Write;
    const CHANGES_SPACE: bool = true;

    fn space(&self) -> Uuid {
        self.space
    }

    async fn perform(self, permit: SpacePermit<Self>) -> laravel::Result<SavedState> {
        let mut states = permit.space().states.0.clone();
        let (from, to) = match self.change {
            StateChange::Add { request, name, choice } => {
                let category = choice.resolve(None);
                let name = label(name)?;
                if let Some(state) = states.iter().find(|s| s.request == Some(request)) {
                    if state.en != name || state.es != name || state.category != category {
                        return Err(laravel::abort(409));
                    }
                    return Ok(SavedState { id: state.id, states });
                }
                let retired = deleted(self.space).await?;
                if retired.iter().any(|s| s.request == Some(request)) {
                    return Err(laravel::abort(409));
                }
                let id = last_id(&states, &retired)
                    .checked_add(1)
                    .ok_or_else(|| laravel::abort(422))?;
                let state = new_column(id, request, name, category);
                states.push(state.clone());
                (None, state)
            }
            StateChange::Delete {
                seen,
                destination,
                counts: expected,
            } => {
                let position = states
                    .iter()
                    .position(|s| s == &seen)
                    .ok_or_else(|| laravel::abort(409))?;
                states.remove(position);
                if states.is_empty() || destination.as_ref().is_some_and(|s| s.id == seen.id) {
                    return Err(laravel::abort(422));
                }
                let current = counts(self.space).await?.remove(&seen.id).unwrap_or_default();
                if current != expected || destination.as_ref().is_some_and(|s| !states.contains(s)) {
                    return Err(laravel::abort(409));
                }
                if destination.is_some() != (current.active + current.trash > 0) {
                    return Err(laravel::abort(422));
                }
                if let Some(to) = &destination {
                    cards::move_all(&permit, seen.id, to.id).await?;
                }
                let id = seen.id;
                let change = Change::DeletedState {
                    from: seen,
                    to: destination,
                    position,
                };
                let states = persist(permit, states, SpaceEventKind::StateDeleted, change).await?;
                return Ok(SavedState { id, states });
            }
            StateChange::Edit { seen, name, choice } => {
                let category = choice.resolve(Some(&seen));
                let state = states
                    .iter_mut()
                    .find(|s| s.id == seen.id)
                    .ok_or_else(|| laravel::abort(422))?;
                let next = edited(&seen, name, category)?;
                if *state == next {
                    return Ok(SavedState { id: next.id, states });
                }
                if *state != seen {
                    return Err(laravel::abort(409));
                }
                *state = next.clone();
                (Some(seen), next)
            }
        };
        let kind = if from.is_some() {
            SpaceEventKind::StateEdited
        } else {
            SpaceEventKind::StateAdded
        };
        let id = to.id;
        let states = persist(permit, states, kind, Change::State { from, to }).await?;
        Ok(SavedState { id, states })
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
        let columns = &permit.space().states.0;
        let current: Vec<_> = columns.iter().map(|state| state.id).collect();
        if self.order == current {
            return Ok(());
        }
        if self.seen != current {
            return Err(laravel::abort(409));
        }
        if self.order.len() != current.len() {
            return Err(laravel::abort(422));
        }
        let mut available: HashMap<_, _> = columns.iter().map(|state| (state.id, state)).collect();
        let states = self
            .order
            .iter()
            .map(|id| available.remove(id).cloned().ok_or_else(|| laravel::abort(422)))
            .collect::<Result<Vec<_>, _>>()?;

        let change = Change::Columns {
            from: current,
            to: self.order,
        };
        persist(permit, states, SpaceEventKind::ColumnsReordered, change).await?;
        Ok(())
    }
}

async fn persist<O>(
    permit: SpacePermit<O>,
    states: Vec<State>,
    kind: SpaceEventKind,
    change: Change,
) -> laravel::Result<Vec<State>> {
    let stamp = permit.stamp();
    let mut space = permit.into_space();
    update!(space {
        states: db::Json(states)
    })
    .await?;
    super::record(space.id, kind, stamp, None, Some(change)).await?;
    Ok(space.states.0)
}
