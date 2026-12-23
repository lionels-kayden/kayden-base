pub mod conflict;
pub mod fractional;
pub mod hlc;
pub mod merge;
pub mod protocol;

pub use conflict::{check_note_conflict, compute_ledger_balance, LedgerEntry, NoteConflictOutcome};
pub use fractional::{between as fractional_between, compare_positions};
pub use hlc::{HlcClock, HlcTimestamp, MAX_CLOCK_DRIFT_MS};
pub use merge::{merge_entity_fields, EntityMergeResult};
pub use protocol::{
    PullResponse, PushMutationOutcome, PushMutationStatus, PushRequest, PushResponse,
    SyncDeltaEvent, SyncEntityType, SyncMutation, SyncOp,
};

use thiserror::Error;

#[derive(Debug, Error)]
pub enum SyncCoreError {
    #[error("Invalid HLC timestamp encoding: {0}")]
    InvalidHlc(String),

    #[error("Remote clock drift too far ahead: remote_ms={remote_ms}, now_ms={now_ms}")]
    ClockDrift { remote_ms: u64, now_ms: u64 },
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Map};
    use std::collections::BTreeMap;

    #[test]
    fn hlc_tick_and_receive_remain_monotonic_despite_clock_skew() {
        let mut pc = HlcClock::new("pc_win", None);
        let mut phone = HlcClock::new("iphone", None);

        // Phone is 30 seconds ahead of PC
        let t_pc_1 = pc.tick(1_798_000_000_000);
        let t_phone_1 = phone.tick(1_798_000_030_000);
        assert!(t_phone_1 > t_pc_1);

        // PC receives phone timestamp while PC wall clock is still behind
        let t_pc_2 = pc.receive(&t_phone_1, 1_798_000_001_000).unwrap();
        assert!(t_pc_2 > t_phone_1);
        assert_eq!(t_pc_2.physical_ms, 1_798_000_030_000);
        assert_eq!(t_pc_2.logical, 1);

        // Lexicographical string order matches Ord
        assert!(t_pc_2.to_string() > t_phone_1.to_string());

        // Round-trip parsing
        let reparsed: HlcTimestamp = t_pc_2.to_string().parse().unwrap();
        assert_eq!(reparsed, t_pc_2);
    }

    #[test]
    fn hlc_rejects_excessive_future_drift() {
        let mut pc = HlcClock::new("pc_win", None);
        let far_future = HlcTimestamp::new(1_798_000_000_000 + MAX_CLOCK_DRIFT_MS + 10_000, 0, "bad");
        let err = pc.receive(&far_future, 1_798_000_000_000).unwrap_err();
        assert!(matches!(err, SyncCoreError::ClockDrift { .. }));
    }

    #[test]
    fn field_level_lww_merges_disjoint_offline_edits_without_data_loss() {
        let base_ts = HlcTimestamp::new(1_000, 0, "pc");
        let pc_ts = HlcTimestamp::new(2_000, 0, "pc");
        let phone_ts = HlcTimestamp::new(1_500, 0, "iphone");

        let mut base = Map::new();
        base.insert("title".into(), json!("Fix bug"));
        base.insert("priority".into(), json!("medium"));
        base.insert("due_date".into(), json!("2026-12-25"));

        let mut clocks = BTreeMap::new();
        clocks.insert("title".into(), base_ts.to_string());
        clocks.insert("priority".into(), base_ts.to_string());
        clocks.insert("due_date".into(), base_ts.to_string());

        // PC changes priority at t=2000
        let mut pc_patch = Map::new();
        pc_patch.insert("priority".into(), json!("urgent"));
        let r1 = merge_entity_fields(&base, &clocks, None, &pc_patch, &pc_ts, false);

        // Phone (offline, earlier wall clock t=1500) changes due_date
        let mut phone_patch = Map::new();
        phone_patch.insert("due_date".into(), json!("2026-12-30"));
        let r2 = merge_entity_fields(
            &r1.merged_fields,
            &r1.updated_clocks,
            r1.deleted_hlc.as_deref(),
            &phone_patch,
            &phone_ts,
            false,
        );

        assert!(!r2.is_deleted);
        assert_eq!(r2.merged_fields["priority"], json!("urgent"));
        assert_eq!(r2.merged_fields["due_date"], json!("2026-12-30"));
        assert_eq!(r2.merged_fields["title"], json!("Fix bug"));
    }

    #[test]
    fn tombstone_blocks_older_offline_edits() {
        let del_ts = HlcTimestamp::new(3_000, 0, "pc");
        let stale_ts = HlcTimestamp::new(2_500, 0, "iphone");

        let mut fields = Map::new();
        fields.insert("title".into(), json!("Old task"));
        let clocks = BTreeMap::new();

        let deleted = merge_entity_fields(&fields, &clocks, None, &Map::new(), &del_ts, true);
        assert!(deleted.is_deleted);

        let mut stale_patch = Map::new();
        stale_patch.insert("title".into(), json!("Stale edit"));
        let merged = merge_entity_fields(
            &deleted.merged_fields,
            &deleted.updated_clocks,
            deleted.deleted_hlc.as_deref(),
            &stale_patch,
            &stale_ts,
            false,
        );

        assert!(merged.is_deleted);
        assert_eq!(merged.merged_fields["title"], json!("Old task"));
        assert_eq!(merged.rejected_fields, vec!["title"]);
    }

    #[test]
    fn fractional_indexing_maintains_strict_order_over_100_insertions() {
        let left = fractional_between(None, None);
        let right = fractional_between(Some(&left), None);
        let mut cur_left = left.clone();
        for _ in 0..100 {
            let mid = fractional_between(Some(&cur_left), Some(&right));
            assert!(cur_left < mid, "expected {cur_left} < {mid}");
            assert!(mid < right, "expected {mid} < {right}");
            cur_left = mid;
        }
    }

    #[test]
    fn note_conflict_copy_prevents_silent_overwrite() {
        let ok = check_note_conflict(2, 2, "Note", "New", "Note", "Old", "iPhone", "21:30");
        assert_eq!(ok, NoteConflictOutcome::NoConflict { next_version: 3 });

        let conflict =
            check_note_conflict(1, 3, "Plan", "Phone draft", "Plan", "PC draft", "iPhone", "21:30");
        match conflict {
            NoteConflictOutcome::ConflictCopy {
                copy_title,
                local_content,
                server_version,
            } => {
                assert!(copy_title.contains("Xung đột - iPhone 21:30"));
                assert_eq!(local_content, "Phone draft");
                assert_eq!(server_version, 3);
            }
            other => panic!("expected ConflictCopy, got {other:?}"),
        }
    }

    #[test]
    fn append_only_ledger_converges_regardless_of_arrival_order() {
        let tx_pc = LedgerEntry {
            id: "tx-1".into(),
            signed_amount: -50_000,
            deleted: false,
        };
        let tx_phone = LedgerEntry {
            id: "tx-2".into(),
            signed_amount: -100_000,
            deleted: false,
        };
        let tx_refund = LedgerEntry {
            id: "tx-3".into(),
            signed_amount: 20_000,
            deleted: false,
        };
        let tx_deleted = LedgerEntry {
            id: "tx-4".into(),
            signed_amount: -999_000,
            deleted: true,
        };

        let bal_a = compute_ledger_balance(
            1_000_000,
            &[tx_pc.clone(), tx_phone.clone(), tx_refund.clone(), tx_deleted.clone()],
        );
        let bal_b = compute_ledger_balance(1_000_000, &[tx_deleted, tx_refund, tx_phone, tx_pc]);
        assert_eq!(bal_a, 870_000);
        assert_eq!(bal_a, bal_b);
    }

    #[test]
    fn sync_entity_type_round_trip_and_policies() {
        let all = [
            SyncEntityType::Projects,
            SyncEntityType::Boards,
            SyncEntityType::Lists,
            SyncEntityType::Cards,
            SyncEntityType::Tasks,
            SyncEntityType::CalendarEvents,
            SyncEntityType::Notes,
            SyncEntityType::Notebooks,
            SyncEntityType::Habits,
            SyncEntityType::HabitLogs,
            SyncEntityType::Wallets,
            SyncEntityType::Transactions,
            SyncEntityType::VaultItems,
        ];
        for et in all {
            assert_eq!(SyncEntityType::parse_name(et.as_str()), Some(et));
        }
        assert!(SyncEntityType::Notes.requires_conflict_copy());
        assert!(SyncEntityType::VaultItems.requires_conflict_copy());
        assert!(!SyncEntityType::Tasks.requires_conflict_copy());
        assert!(SyncEntityType::Transactions.is_append_only_ledger());
        assert!(!SyncEntityType::Wallets.is_append_only_ledger());
    }
}
