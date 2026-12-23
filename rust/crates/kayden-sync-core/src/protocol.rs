use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Eq, PartialEq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncEntityType {
    Projects,
    Boards,
    Lists,
    Cards,
    Tasks,
    CalendarEvents,
    Notes,
}

impl SyncEntityType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Projects => "projects",
            Self::Boards => "boards",
            Self::Lists => "lists",
            Self::Cards => "cards",
            Self::Tasks => "tasks",
            Self::CalendarEvents => "calendar_events",
            Self::Notes => "notes",
        }
    }

    pub fn parse_name(raw: &str) -> Option<Self> {
        match raw {
            "projects" => Some(Self::Projects),
            "boards" => Some(Self::Boards),
            "lists" => Some(Self::Lists),
            "cards" => Some(Self::Cards),
            "tasks" => Some(Self::Tasks),
            "calendar_events" => Some(Self::CalendarEvents),
            "notes" => Some(Self::Notes),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncOp {
    Upsert,
    Delete,
    ConflictCopy,
}

impl SyncOp {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Upsert => "upsert",
            Self::Delete => "delete",
            Self::ConflictCopy => "conflict_copy",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncMutation {
    pub mutation_id: Uuid,
    pub entity_type: SyncEntityType,
    pub entity_id: String,
    pub op: SyncOp,
    #[serde(default)]
    pub fields: Map<String, Value>,
    pub base_version: Option<u32>,
    pub hlc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushRequest {
    pub device_id: String,
    pub mutations: Vec<SyncMutation>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PushMutationStatus {
    Accepted,
    Duplicate,
    Merged,
    ConflictCopy,
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushMutationOutcome {
    pub mutation_id: Uuid,
    pub status: PushMutationStatus,
    pub server_seq: Option<i64>,
    pub conflict_copy_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushResponse {
    pub server_seq: i64,
    pub outcomes: Vec<PushMutationOutcome>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncDeltaEvent {
    pub seq: i64,
    pub origin_device_id: String,
    pub entity_type: SyncEntityType,
    pub entity_id: String,
    pub op: SyncOp,
    pub fields: Map<String, Value>,
    pub hlc: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PullResponse {
    pub server_seq: i64,
    pub deltas: Vec<SyncDeltaEvent>,
    pub has_more: bool,
}
