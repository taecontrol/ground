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
pub struct State {
    pub id: i32,
    pub en: String,
    pub es: String,
    pub finished: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<ColumnCategory>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request: Option<Uuid>,
}

impl State {
    pub fn category(&self) -> &'static str {
        match (self.finished, self.category, self.id) {
            (true, _, _) => "finished",
            (false, Some(ColumnCategory::InProgress), _) | (false, None, 2) => "in_progress",
            _ => "pending",
        }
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
