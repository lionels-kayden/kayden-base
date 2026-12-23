use serde::{Deserialize, Serialize};

/// Outcome of Optimistic Version Check for long-form Notes & E2E encrypted Vault entries.
/// Never silently overwrites content when two devices edited offline.
#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum NoteConflictOutcome {
    NoConflict {
        next_version: u32,
    },
    ConflictCopy {
        copy_title: String,
        local_content: String,
        server_version: u32,
    },
}

pub fn check_note_conflict(
    base_version: u32,
    server_version: u32,
    local_title: &str,
    local_content: &str,
    server_title: &str,
    server_content: &str,
    device_label: &str,
    timestamp_label: &str,
) -> NoteConflictOutcome {
    if base_version == server_version
        || (local_title == server_title && local_content == server_content)
    {
        return NoteConflictOutcome::NoConflict {
            next_version: server_version.saturating_add(1),
        };
    }

    let safe_device = if device_label.trim().is_empty() {
        "Thiết bị"
    } else {
        device_label.trim()
    };

    let copy_title = if timestamp_label.trim().is_empty() {
        format!("{local_title} (Xung đột - {safe_device})")
    } else {
        format!("{local_title} (Xung đột - {safe_device} {timestamp_label})")
    };

    NoteConflictOutcome::ConflictCopy {
        copy_title,
        local_content: local_content.to_string(),
        server_version,
    }
}

/// Append-only ledger entry for conflict-free Finance wallet balance calculation.
#[derive(Debug, Clone, Eq, PartialEq, Serialize, Deserialize)]
pub struct LedgerEntry {
    pub id: String,
    /// Positive for income/deposit, negative for expense/withdrawal (in minor units / VND).
    pub signed_amount: i64,
    pub deleted: bool,
}

/// Compute a wallet's true balance solely from `initial_balance + sum(active ledger entries)`.
/// Order-independent and commutative: concurrent offline spends never lose updates.
pub fn compute_ledger_balance(initial_balance: i64, entries: &[LedgerEntry]) -> i64 {
    entries
        .iter()
        .filter(|e| !e.deleted)
        .fold(initial_balance, |acc, e| acc.saturating_add(e.signed_amount))
}
