use laravel::model::{create, model};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{Client, State};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SpaceEventKind {
    Created,
    Renamed,
    PurposeChanged,
    Opened,
    Closed,
    Joined,
    Added,
    Removed,
    Left,
    Claimed,
    Deleted,
    Restored,
    GuideSet,
    GuideCleared,
    NoteTrashed,
    NoteRestored,
    NotePurged,
    ColumnsReordered,
    StateAdded,
    StateEdited,
    StateDeleted,
    AgentAccess,
}

#[model]
pub struct SpaceEvent {
    pub id: i64,
    pub space_id: Uuid,
    pub kind: SpaceEventKind,
    pub actor_id: i64,
    pub client: String,
    #[serde(skip)]
    pub credential_id: Option<i64>,
    pub subject_id: Option<i64>,
    pub detail: Option<serde_json::Value>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Change {
    Grant {
        from: Option<crate::models::Access>,
        to: Option<crate::models::Access>,
    },
    Text {
        from: Option<String>,
        to: Option<String>,
    },
    State {
        from: Option<State>,
        to: State,
    },
    DeletedState {
        from: State,
        to: Option<State>,
        position: usize,
    },
    Columns {
        from: Vec<i32>,
        to: Vec<i32>,
    },
}

impl SpaceEvent {
    pub async fn record(
        space_id: Uuid,
        kind: SpaceEventKind,
        actor_id: i64,
        client: Client,
        subject_id: Option<i64>,
        change: Option<Change>,
    ) -> laravel::Result<Self> {
        let detail = change.map(|change| serde_json::json!(change));
        create!(SpaceEvent {
            space_id,
            kind,
            actor_id,
            client: String::from(client),
            subject_id,
            detail,
        })
        .await
    }
}
