use std::collections::HashMap;

use laravel::db;
use laravel::model::update;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::access::{SpaceOperation, SpacePermit, SpaceRule};
use crate::models::{Change, SpaceEventKind, State};

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum StateChange {
    Add {
        request: Uuid,
        name: String,
        finished: bool,
    },
    Edit {
        seen: State,
        name: Option<String>,
        finished: bool,
    },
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

fn label(name: String) -> laravel::Result<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        return Err(laravel::abort(422));
    }
    Ok(name.to_owned())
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
            StateChange::Add {
                request,
                name,
                finished,
            } => {
                let name = label(name)?;
                if let Some(state) = states.iter().find(|s| s.request == Some(request)) {
                    if state.en != name || state.es != name || state.finished != finished {
                        return Err(laravel::abort(409));
                    }
                    return Ok(SavedState { id: state.id, states });
                }
                let id = states.iter().map(|s| s.id).max().unwrap_or_default() + 1;
                let state = State {
                    id,
                    en: name.clone(),
                    es: name,
                    finished,
                    category: None,
                    request: Some(request),
                };
                states.push(state.clone());
                (None, state)
            }
            StateChange::Edit { seen, name, finished } => {
                let state = states
                    .iter_mut()
                    .find(|s| s.id == seen.id)
                    .ok_or_else(|| laravel::abort(422))?;
                let mut next = seen.clone();
                if let Some(name) = name {
                    next.en = label(name)?;
                    next.es.clone_from(&next.en);
                }
                if next.finished != finished {
                    next.finished = finished;
                    next.category = None;
                }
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
