use laravel::model::model;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Visibility {
    Open,
    MembersOnly,
}

#[model]
pub struct Space {
    pub id: Uuid,
    pub name: String,
    pub purpose: Option<String>,
    pub visibility: Visibility,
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
pub struct SpaceMember {
    pub id: i64,
    pub space_id: Uuid,
    pub member_id: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
