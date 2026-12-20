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
#[serde(try_from = "StoredState")]
pub struct State {
    pub id: i32,
    pub en: String,
    pub es: String,
    pub category: ColumnCategory,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request: Option<Uuid>,
}

#[derive(Deserialize)]
struct StoredState {
    id: i32,
    en: String,
    es: String,
    category: Option<ColumnCategory>,
    finished: Option<bool>,
    request: Option<Uuid>,
}

impl TryFrom<StoredState> for State {
    type Error = &'static str;

    fn try_from(state: StoredState) -> Result<Self, Self::Error> {
        let category = match (state.category, state.finished, state.id) {
            (Some(category), _, _) => category,
            (None, Some(true), _) => ColumnCategory::Finished,
            (None, Some(false), 2) => ColumnCategory::InProgress,
            (None, Some(false), _) => ColumnCategory::Pending,
            (None, None, _) => return Err("missing column category"),
        };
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
