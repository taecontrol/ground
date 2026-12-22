use laravel::model::model;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::Client;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Visibility {
    Open,
    MembersOnly,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ColumnCategory {
    Pending,
    InProgress,
    Finished,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "StoredState", into = "StoredState")]
pub struct State {
    pub id: i32,
    pub en: String,
    pub es: String,
    pub category: ColumnCategory,
    pub request: Option<Uuid>,
}

#[derive(Deserialize, Serialize)]
struct StoredState {
    id: i32,
    en: String,
    es: String,
    category: Option<ColumnCategory>,
    finished: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    request: Option<Uuid>,
}

impl ColumnCategory {
    pub fn from_finished(id: i32, finished: bool) -> Self {
        match (finished, id) {
            (true, _) => Self::Finished,
            (false, 2) => Self::InProgress,
            _ => Self::Pending,
        }
    }
}

impl From<State> for StoredState {
    fn from(state: State) -> Self {
        Self {
            id: state.id,
            category: Some(state.category),
            finished: Some(state.is_finished()),
            request: state.request,
            en: state.en,
            es: state.es,
        }
    }
}

impl TryFrom<StoredState> for State {
    type Error = &'static str;

    fn try_from(state: StoredState) -> Result<Self, Self::Error> {
        let category = state
            .category
            .or_else(|| {
                state
                    .finished
                    .map(|finished| ColumnCategory::from_finished(state.id, finished))
            })
            .ok_or("missing column category")?;
        Ok(Self {
            id: state.id,
            en: state.en,
            es: state.es,
            category,
            request: state.request,
        })
    }
}

impl State {
    pub fn category(&self) -> &'static str {
        match self.category {
            ColumnCategory::Pending => "pending",
            ColumnCategory::InProgress => "in_progress",
            ColumnCategory::Finished => "finished",
        }
    }

    pub fn is_finished(&self) -> bool {
        self.category == ColumnCategory::Finished
    }
}

#[model]
pub struct Space {
    #[default]
    pub states: laravel::db::Json<Vec<State>>,
    pub id: Uuid,
    pub name: String,
    pub purpose: Option<String>,
    pub visibility: Visibility,
    pub guide_note: Option<i64>,
    pub deleted_at: Option<Timestamp>,
    pub deleted_by: Option<i64>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl Space {
    pub fn is_open(&self) -> bool {
        self.visibility == Visibility::Open
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SpaceView {
    Notes,
    Board,
    List,
}

#[model]
pub struct SpaceViewChoice {
    pub id: i64,
    pub space_id: Uuid,
    pub person_id: i64,
    pub view: SpaceView,
    pub client: Client,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct SpacePurge {
    pub id: i64,
    pub space_id: Uuid,
    pub purged_by: i64,
    pub client: Client,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct SpaceMember {
    pub id: i64,
    pub space_id: Uuid,
    pub member_id: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
