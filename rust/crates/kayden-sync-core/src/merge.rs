use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

use crate::hlc::HlcTimestamp;

/// Result of merging an incoming mutation into an entity using Field-Level LWW
/// plus Tombstone dominance rules.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EntityMergeResult {
    pub merged_fields: Map<String, Value>,
    pub updated_clocks: BTreeMap<String, String>,
    pub accepted_fields: Vec<String>,
    pub rejected_fields: Vec<String>,
    pub deleted_hlc: Option<String>,
    pub is_deleted: bool,
    pub changed: bool,
}

fn parse_hlc_opt(raw: Option<&str>) -> Option<HlcTimestamp> {
    raw.and_then(|s| s.parse::<HlcTimestamp>().ok())
}

/// Merge incoming partial fields into the current entity state with per-field HLC clocks.
///
/// Rules:
/// - For each field in `incoming_fields`, the incoming value wins iff `incoming_hlc > current_field_clock`.
/// - Tombstone dominance: if `deleted_hlc` exists and is `>=` the newest live edit HLC,
///   the record remains deleted. An explicit upsert with strictly newer HLC resurrects it.
/// - Delete mutation (`incoming_deleted = true`): updates `deleted_hlc` iff `incoming_hlc > current_deleted_hlc`.
pub fn merge_entity_fields(
    current_fields: &Map<String, Value>,
    current_clocks: &BTreeMap<String, String>,
    current_deleted_hlc: Option<&str>,
    incoming_fields: &Map<String, Value>,
    incoming_hlc: &HlcTimestamp,
    incoming_deleted: bool,
) -> EntityMergeResult {
    let mut merged_fields = current_fields.clone();
    let mut updated_clocks = current_clocks.clone();
    let mut accepted_fields = Vec::new();
    let mut rejected_fields = Vec::new();
    let mut next_deleted_hlc = current_deleted_hlc.map(|s| s.to_string());
    let mut changed = false;

    let incoming_str = incoming_hlc.to_string();
    let existing_del = parse_hlc_opt(current_deleted_hlc);

    if incoming_deleted {
        let should_delete = match &existing_del {
            Some(prev) => incoming_hlc > prev,
            None => true,
        };
        if should_delete {
            next_deleted_hlc = Some(incoming_str);
            changed = true;
        }
        return EntityMergeResult {
            merged_fields,
            updated_clocks,
            accepted_fields,
            rejected_fields,
            deleted_hlc: next_deleted_hlc,
            is_deleted: true,
            changed,
        };
    }

    for (field, value) in incoming_fields {
        let cur_clock = parse_hlc_opt(updated_clocks.get(field).map(|s| s.as_str()));
        let wins_over_field = match &cur_clock {
            Some(prev) => incoming_hlc > prev,
            None => true,
        };
        let wins_over_tombstone = match &existing_del {
            Some(del) => incoming_hlc > del,
            None => true,
        };

        if wins_over_field && wins_over_tombstone {
            merged_fields.insert(field.clone(), value.clone());
            updated_clocks.insert(field.clone(), incoming_str.clone());
            accepted_fields.push(field.clone());
            changed = true;
        } else {
            rejected_fields.push(field.clone());
        }
    }

    let is_deleted = match parse_hlc_opt(next_deleted_hlc.as_deref()) {
        None => false,
        Some(del_ts) => {
            if !accepted_fields.is_empty() && incoming_hlc > &del_ts {
                next_deleted_hlc = None;
                false
            } else {
                true
            }
        }
    };

    EntityMergeResult {
        merged_fields,
        updated_clocks,
        accepted_fields,
        rejected_fields,
        deleted_hlc: next_deleted_hlc,
        is_deleted,
        changed,
    }
}
