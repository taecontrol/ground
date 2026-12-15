use laravel::model::model;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum MemberKind {
    Person,
    Agent,
}

#[model]
pub struct Member {
    pub id: i64,
    pub kind: MemberKind,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
