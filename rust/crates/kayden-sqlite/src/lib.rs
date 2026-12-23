use chrono::Utc;
use kayden_sync_core::{
    merge_entity_fields, HlcClock, HlcTimestamp, SyncCoreError, SyncDeltaEvent, SyncEntityType,
    SyncMutation, SyncOp,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::path::Path;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum LocalDbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),

    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Sync core error: {0}")]
    Sync(#[from] SyncCoreError),

    #[error("Unsupported entity type: {0}")]
    InvalidEntityType(String),

    #[error("Unsupported conflict resolution: {0}")]
    InvalidResolution(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalConflictRecord {
    pub id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub copy_title: String,
    pub local_payload: Value,
    pub server_payload: Value,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalEntityRecord {
    pub entity_type: String,
    pub entity_id: String,
    pub payload: Value,
    pub version: u32,
    pub deleted_at: Option<String>,
    pub updated_hlc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalDbStatus {
    pub device_id: String,
    pub last_server_seq: i64,
    pub pending_outbox_count: usize,
    pub conflict_count: usize,
    pub entity_counts: BTreeMap<String, usize>,
}

pub struct LocalDatabase {
    conn: Connection,
    clock: HlcClock,
}

impl LocalDatabase {
    pub fn open<P: AsRef<Path>>(path: P, device_id: Option<&str>) -> Result<Self, LocalDbError> {
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;",
        )?;
        Self::init_from_conn(conn, device_id)
    }

    pub fn open_in_memory(device_id: Option<&str>) -> Result<Self, LocalDbError> {
        let conn = Connection::open_in_memory()?;
        Self::init_from_conn(conn, device_id)
    }

    fn init_from_conn(conn: Connection, requested_device_id: Option<&str>) -> Result<Self, LocalDbError> {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sync_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS local_entities (
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                version INTEGER NOT NULL DEFAULT 1,
                deleted_at TEXT,
                deleted_hlc TEXT,
                updated_hlc TEXT NOT NULL,
                PRIMARY KEY (entity_type, entity_id)
            );

            CREATE INDEX IF NOT EXISTS idx_local_entities_type_active
                ON local_entities (entity_type, deleted_at);

            CREATE TABLE IF NOT EXISTS local_field_clocks (
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                field_name TEXT NOT NULL,
                hlc TEXT NOT NULL,
                PRIMARY KEY (entity_type, entity_id, field_name)
            );

            CREATE TABLE IF NOT EXISTS sync_outbox (
                mutation_id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                op TEXT NOT NULL,
                fields_json TEXT NOT NULL,
                base_version INTEGER,
                hlc TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sync_outbox_created
                ON sync_outbox (created_at_ms ASC);

            CREATE TABLE IF NOT EXISTS local_conflicts (
                id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                copy_title TEXT NOT NULL,
                local_payload_json TEXT NOT NULL,
                server_payload_json TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL
            );",
        )?;

        let stored_device_id: Option<String> = conn
            .query_row(
                "SELECT value FROM sync_meta WHERE key = 'device_id'",
                [],
                |row| row.get(0),
            )
            .optional()?;

        let device_id = match (stored_device_id, requested_device_id) {
            (Some(existing), _) => existing,
            (None, Some(req)) if !req.trim().is_empty() => {
                let id = req.trim().to_string();
                conn.execute(
                    "INSERT INTO sync_meta (key, value) VALUES ('device_id', ?1)",
                    params![id],
                )?;
                id
            }
            (None, _) => {
                let id = format!("pc-{}", Uuid::new_v4().simple());
                conn.execute(
                    "INSERT INTO sync_meta (key, value) VALUES ('device_id', ?1)",
                    params![id],
                )?;
                id
            }
        };

        let last_hlc_raw: Option<String> = conn
            .query_row(
                "SELECT value FROM sync_meta WHERE key = 'last_hlc'",
                [],
                |row| row.get(0),
            )
            .optional()?;

        let initial_hlc = last_hlc_raw.and_then(|s| s.parse::<HlcTimestamp>().ok());
        let clock = HlcClock::new(device_id, initial_hlc);

        Ok(Self { conn, clock })
    }

    pub fn device_id(&self) -> &str {
        self.clock.node_id()
    }

    fn now_ms() -> u64 {
        Utc::now().timestamp_millis().max(0) as u64
    }

    /// Atomic local upsert + HLC field clock update + Transactional Outbox enqueue.
    pub fn upsert_local_entity(
        &mut self,
        entity_type: SyncEntityType,
        entity_id: &str,
        changed_fields: &Map<String, Value>,
        base_version: Option<u32>,
    ) -> Result<LocalEntityRecord, LocalDbError> {
        let now_ms = Self::now_ms();
        let hlc = self.clock.tick(now_ms);
        let hlc_str = hlc.to_string();
        let et = entity_type.as_str();
        let mutation_id = Uuid::now_v7().to_string();

        let tx = self.conn.transaction()?;

        let existing: Option<(String, u32, Option<String>)> = tx
            .query_row(
                "SELECT payload_json, version, deleted_hlc FROM local_entities WHERE entity_type = ?1 AND entity_id = ?2",
                params![et, entity_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;

        let (current_fields, next_version, current_deleted_hlc) = match existing {
            Some((payload_raw, version, del_hlc)) => {
                let parsed: Map<String, Value> =
                    serde_json::from_str(&payload_raw).unwrap_or_default();
                (parsed, version.saturating_add(1), del_hlc)
            }
            None => (Map::new(), base_version.unwrap_or(1), None),
        };

        let current_clocks = load_field_clocks(&tx, et, entity_id)?;
        let merged = merge_entity_fields(
            &current_fields,
            &current_clocks,
            current_deleted_hlc.as_deref(),
            changed_fields,
            &hlc,
            false,
        );

        let mut payload_map = merged.merged_fields;
        payload_map.insert("id".to_string(), Value::String(entity_id.to_string()));
        let payload_json = serde_json::to_string(&payload_map)?;
        let fields_json = serde_json::to_string(changed_fields)?;

        tx.execute(
            "INSERT INTO local_entities (entity_type, entity_id, payload_json, version, deleted_at, deleted_hlc, updated_hlc)
             VALUES (?1, ?2, ?3, ?4, NULL, NULL, ?5)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET
               payload_json = excluded.payload_json,
               version = excluded.version,
               deleted_at = NULL,
               deleted_hlc = NULL,
               updated_hlc = excluded.updated_hlc",
            params![et, entity_id, payload_json, next_version, hlc_str],
        )?;

        for (field, clock_str) in &merged.updated_clocks {
            tx.execute(
                "INSERT INTO local_field_clocks (entity_type, entity_id, field_name, hlc)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(entity_type, entity_id, field_name) DO UPDATE SET hlc = excluded.hlc",
                params![et, entity_id, field, clock_str],
            )?;
        }

        tx.execute(
            "INSERT INTO sync_outbox (mutation_id, entity_type, entity_id, op, fields_json, base_version, hlc, created_at_ms)
             VALUES (?1, ?2, ?3, 'upsert', ?4, ?5, ?6, ?7)",
            params![
                mutation_id,
                et,
                entity_id,
                fields_json,
                base_version,
                hlc_str,
                now_ms as i64
            ],
        )?;

        tx.execute(
            "INSERT INTO sync_meta (key, value) VALUES ('last_hlc', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![hlc_str],
        )?;

        tx.commit()?;

        Ok(LocalEntityRecord {
            entity_type: et.to_string(),
            entity_id: entity_id.to_string(),
            payload: Value::Object(payload_map),
            version: next_version,
            deleted_at: None,
            updated_hlc: hlc_str,
        })
    }

    /// Atomic Tombstone soft delete + Outbox enqueue (never physically drops rows while offline).
    pub fn delete_local_entity(
        &mut self,
        entity_type: SyncEntityType,
        entity_id: &str,
    ) -> Result<(), LocalDbError> {
        let now = Utc::now();
        let now_ms = now.timestamp_millis().max(0) as u64;
        let now_iso = now.to_rfc3339();
        let hlc = self.clock.tick(now_ms);
        let hlc_str = hlc.to_string();
        let et = entity_type.as_str();
        let mutation_id = Uuid::now_v7().to_string();

        let tx = self.conn.transaction()?;

        tx.execute(
            "INSERT INTO local_entities (entity_type, entity_id, payload_json, version, deleted_at, deleted_hlc, updated_hlc)
             VALUES (?1, ?2, '{}', 1, ?3, ?4, ?4)
             ON CONFLICT(entity_type, entity_id) DO UPDATE SET
               deleted_at = excluded.deleted_at,
               deleted_hlc = excluded.deleted_hlc,
               updated_hlc = excluded.updated_hlc,
               version = local_entities.version + 1",
            params![et, entity_id, now_iso, hlc_str],
        )?;

        tx.execute(
            "INSERT INTO sync_outbox (mutation_id, entity_type, entity_id, op, fields_json, base_version, hlc, created_at_ms)
             VALUES (?1, ?2, ?3, 'delete', '{}', NULL, ?4, ?5)",
            params![mutation_id, et, entity_id, hlc_str, now_ms as i64],
        )?;

        tx.execute(
            "INSERT INTO sync_meta (key, value) VALUES ('last_hlc', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![hlc_str],
        )?;

        tx.commit()?;
        Ok(())
    }

    pub fn list_entities(&self, entity_type: SyncEntityType) -> Result<Vec<LocalEntityRecord>, LocalDbError> {
        let et = entity_type.as_str();
        let mut stmt = self.conn.prepare(
            "SELECT entity_id, payload_json, version, deleted_at, updated_hlc
             FROM local_entities
             WHERE entity_type = ?1 AND deleted_at IS NULL
             ORDER BY updated_hlc DESC",
        )?;

        let rows = stmt.query_map(params![et], |row| {
            let entity_id: String = row.get(0)?;
            let payload_raw: String = row.get(1)?;
            let version: u32 = row.get(2)?;
            let deleted_at: Option<String> = row.get(3)?;
            let updated_hlc: String = row.get(4)?;
            Ok((entity_id, payload_raw, version, deleted_at, updated_hlc))
        })?;

        let mut results = Vec::new();
        for row in rows {
            let (entity_id, payload_raw, version, deleted_at, updated_hlc) = row?;
            let payload: Value = serde_json::from_str(&payload_raw).unwrap_or(Value::Object(Map::new()));
            results.push(LocalEntityRecord {
                entity_type: et.to_string(),
                entity_id,
                payload,
                version,
                deleted_at,
                updated_hlc,
            });
        }
        Ok(results)
    }

    pub fn pending_outbox_batch(&self, limit: usize) -> Result<Vec<SyncMutation>, LocalDbError> {
        let mut stmt = self.conn.prepare(
            "SELECT mutation_id, entity_type, entity_id, op, fields_json, base_version, hlc
             FROM sync_outbox
             ORDER BY created_at_ms ASC
             LIMIT ?1",
        )?;

        let rows = stmt.query_map(params![limit as i64], |row| {
            let mid: String = row.get(0)?;
            let et: String = row.get(1)?;
            let eid: String = row.get(2)?;
            let op_raw: String = row.get(3)?;
            let fields_raw: String = row.get(4)?;
            let base_version: Option<u32> = row.get(5)?;
            let hlc: String = row.get(6)?;
            Ok((mid, et, eid, op_raw, fields_raw, base_version, hlc))
        })?;

        let mut batch = Vec::new();
        for row in rows {
            let (mid, et, eid, op_raw, fields_raw, base_version, hlc) = row?;
            let Some(entity_type) = SyncEntityType::parse_name(&et) else {
                continue;
            };
            let op = match op_raw.as_str() {
                "delete" => SyncOp::Delete,
                "conflict_copy" => SyncOp::ConflictCopy,
                _ => SyncOp::Upsert,
            };
            let mutation_id = Uuid::parse_str(&mid).unwrap_or_else(|_| Uuid::now_v7());
            let fields: Map<String, Value> = serde_json::from_str(&fields_raw).unwrap_or_default();
            batch.push(SyncMutation {
                mutation_id,
                entity_type,
                entity_id: eid,
                op,
                fields,
                base_version,
                hlc,
            });
        }
        Ok(batch)
    }

    pub fn acknowledge_pushed_mutations(
        &mut self,
        mutation_ids: &[Uuid],
        new_server_seq: i64,
    ) -> Result<(), LocalDbError> {
        let tx = self.conn.transaction()?;
        for mid in mutation_ids {
            tx.execute(
                "DELETE FROM sync_outbox WHERE mutation_id = ?1",
                params![mid.to_string()],
            )?;
        }
        tx.execute(
            "INSERT INTO sync_meta (key, value) VALUES ('last_server_seq', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![new_server_seq.to_string()],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Apply pulled server deltas while preserving any newer unpushed local outbox edits.
    pub fn apply_pull_deltas(
        &mut self,
        deltas: &[SyncDeltaEvent],
        new_server_seq: i64,
    ) -> Result<usize, LocalDbError> {
        let now_ms = Self::now_ms();
        let tx = self.conn.transaction()?;
        let mut applied = 0usize;

        for delta in deltas {
            let remote_hlc: HlcTimestamp = delta.hlc.parse()?;
            let _ = self.clock.receive(&remote_hlc, now_ms);

            let et = delta.entity_type.as_str();
            let existing: Option<(String, u32, Option<String>)> = tx
                .query_row(
                    "SELECT payload_json, version, deleted_hlc FROM local_entities WHERE entity_type = ?1 AND entity_id = ?2",
                    params![et, delta.entity_id],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()?;

            let (current_fields, current_version, current_deleted_hlc) = match existing {
                Some((raw, v, del_hlc)) => (
                    serde_json::from_str::<Map<String, Value>>(&raw).unwrap_or_default(),
                    v,
                    del_hlc,
                ),
                None => (Map::new(), 0, None),
            };

            let current_clocks = load_field_clocks(&tx, et, &delta.entity_id)?;
            let is_delete = matches!(delta.op, SyncOp::Delete);
            let merged = merge_entity_fields(
                &current_fields,
                &current_clocks,
                current_deleted_hlc.as_deref(),
                &delta.fields,
                &remote_hlc,
                is_delete,
            );

            if !merged.changed {
                continue;
            }

            let mut payload_map = merged.merged_fields;
            payload_map.insert("id".to_string(), Value::String(delta.entity_id.clone()));
            let payload_json = serde_json::to_string(&payload_map)?;
            let deleted_at = if merged.is_deleted {
                delta
                    .deleted_at
                    .clone()
                    .or_else(|| Some(Utc::now().to_rfc3339()))
            } else {
                None
            };

            tx.execute(
                "INSERT INTO local_entities (entity_type, entity_id, payload_json, version, deleted_at, deleted_hlc, updated_hlc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(entity_type, entity_id) DO UPDATE SET
                   payload_json = excluded.payload_json,
                   version = excluded.version,
                   deleted_at = excluded.deleted_at,
                   deleted_hlc = excluded.deleted_hlc,
                   updated_hlc = excluded.updated_hlc",
                params![
                    et,
                    delta.entity_id,
                    payload_json,
                    current_version.saturating_add(1),
                    deleted_at,
                    merged.deleted_hlc,
                    delta.hlc
                ],
            )?;

            for (field, clock_str) in &merged.updated_clocks {
                tx.execute(
                    "INSERT INTO local_field_clocks (entity_type, entity_id, field_name, hlc)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(entity_type, entity_id, field_name) DO UPDATE SET hlc = excluded.hlc",
                    params![et, delta.entity_id, field, clock_str],
                )?;
            }
            applied += 1;
        }

        tx.execute(
            "INSERT INTO sync_meta (key, value) VALUES ('last_server_seq', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![new_server_seq.to_string()],
        )?;
        tx.execute(
            "INSERT INTO sync_meta (key, value) VALUES ('last_hlc', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![self.clock.current().to_string()],
        )?;

        tx.commit()?;
        Ok(applied)
    }

    pub fn status(&self) -> Result<LocalDbStatus, LocalDbError> {
        let last_server_seq: i64 = self
            .conn
            .query_row(
                "SELECT value FROM sync_meta WHERE key = 'last_server_seq'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);

        let pending_outbox_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |row| row.get(0))?;

        let conflict_count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM local_conflicts", [], |row| row.get(0))?;

        let mut stmt = self.conn.prepare(
            "SELECT entity_type, COUNT(*) FROM local_entities WHERE deleted_at IS NULL GROUP BY entity_type",
        )?;
        let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)))?;
        let mut entity_counts = BTreeMap::new();
        for row in rows {
            let (k, v) = row?;
            entity_counts.insert(k, v.max(0) as usize);
        }

        Ok(LocalDbStatus {
            device_id: self.device_id().to_string(),
            last_server_seq,
            pending_outbox_count: pending_outbox_count.max(0) as usize,
            conflict_count: conflict_count.max(0) as usize,
            entity_counts,
        })
    }

    pub fn record_local_conflict(
        &mut self,
        id: &str,
        entity_type: SyncEntityType,
        entity_id: &str,
        copy_title: &str,
        local_payload: &Value,
        server_payload: &Value,
    ) -> Result<LocalConflictRecord, LocalDbError> {
        let now_ms = Self::now_ms() as i64;
        let et = entity_type.as_str();
        let local_raw = serde_json::to_string(local_payload)?;
        let server_raw = serde_json::to_string(server_payload)?;

        self.conn.execute(
            "INSERT INTO local_conflicts (id, entity_type, entity_id, copy_title, local_payload_json, server_payload_json, created_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
               copy_title = excluded.copy_title,
               local_payload_json = excluded.local_payload_json,
               server_payload_json = excluded.server_payload_json,
               created_at_ms = excluded.created_at_ms",
            params![id, et, entity_id, copy_title, local_raw, server_raw, now_ms],
        )?;

        Ok(LocalConflictRecord {
            id: id.to_string(),
            entity_type: et.to_string(),
            entity_id: entity_id.to_string(),
            copy_title: copy_title.to_string(),
            local_payload: local_payload.clone(),
            server_payload: server_payload.clone(),
            created_at_ms: now_ms,
        })
    }

    pub fn list_conflicts(&self) -> Result<Vec<LocalConflictRecord>, LocalDbError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, entity_type, entity_id, copy_title, local_payload_json, server_payload_json, created_at_ms
             FROM local_conflicts
             ORDER BY created_at_ms DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, i64>(6)?,
            ))
        })?;

        let mut results = Vec::new();
        for row in rows {
            let (id, entity_type, entity_id, copy_title, local_raw, server_raw, created_at_ms) = row?;
            let local_payload: Value =
                serde_json::from_str(&local_raw).unwrap_or(Value::Object(Map::new()));
            let server_payload: Value =
                serde_json::from_str(&server_raw).unwrap_or(Value::Object(Map::new()));
            results.push(LocalConflictRecord {
                id,
                entity_type,
                entity_id,
                copy_title,
                local_payload,
                server_payload,
                created_at_ms,
            });
        }
        Ok(results)
    }

    pub fn resolve_conflict(
        &mut self,
        conflict_id: &str,
        resolution: &str,
    ) -> Result<bool, LocalDbError> {
        let row: Option<(String, String, String, String)> = self
            .conn
            .query_row(
                "SELECT entity_type, entity_id, copy_title, local_payload_json
                 FROM local_conflicts
                 WHERE id = ?1",
                params![conflict_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()?;

        let Some((et_raw, entity_id, copy_title, local_raw)) = row else {
            return Ok(false);
        };

        let entity_type = SyncEntityType::parse_name(&et_raw)
            .ok_or_else(|| LocalDbError::InvalidEntityType(et_raw.clone()))?;

        match resolution {
            "keep_server" => {
                self.conn.execute(
                    "DELETE FROM local_conflicts WHERE id = ?1",
                    params![conflict_id],
                )?;
                Ok(true)
            }
            "keep_local" => {
                let mut local_map: Map<String, Value> =
                    serde_json::from_str(&local_raw).unwrap_or_default();
                local_map.remove("id");
                self.upsert_local_entity(entity_type, &entity_id, &local_map, None)?;
                self.conn.execute(
                    "DELETE FROM local_conflicts WHERE id = ?1",
                    params![conflict_id],
                )?;
                Ok(true)
            }
            "keep_both" => {
                let mut copy_map: Map<String, Value> =
                    serde_json::from_str(&local_raw).unwrap_or_default();
                copy_map.remove("id");
                copy_map.insert("title".to_string(), Value::String(copy_title));
                let copy_id = Uuid::now_v7().to_string();
                self.upsert_local_entity(entity_type, &copy_id, &copy_map, None)?;
                self.conn.execute(
                    "DELETE FROM local_conflicts WHERE id = ?1",
                    params![conflict_id],
                )?;
                Ok(true)
            }
            other => Err(LocalDbError::InvalidResolution(other.to_string())),
        }
    }
}

fn load_field_clocks(
    tx: &rusqlite::Transaction<'_>,
    entity_type: &str,
    entity_id: &str,
) -> Result<BTreeMap<String, String>, LocalDbError> {
    let mut stmt = tx.prepare(
        "SELECT field_name, hlc FROM local_field_clocks WHERE entity_type = ?1 AND entity_id = ?2",
    )?;
    let rows = stmt.query_map(params![entity_type, entity_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut map = BTreeMap::new();
    for row in rows {
        let (k, v) = row?;
        map.insert(k, v);
    }
    Ok(map)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn atomic_upsert_enqueues_outbox_and_persists_entity() {
        let mut db = LocalDatabase::open_in_memory(Some("pc_win")).unwrap();
        let mut fields = Map::new();
        fields.insert("title".into(), json!("Write Rust sync"));
        fields.insert("priority".into(), json!("high"));

        let rec = db
            .upsert_local_entity(SyncEntityType::Tasks, "task-1", &fields, None)
            .unwrap();
        assert_eq!(rec.payload["title"], json!("Write Rust sync"));

        let outbox = db.pending_outbox_batch(10).unwrap();
        assert_eq!(outbox.len(), 1);
        assert_eq!(outbox[0].entity_id, "task-1");

        let status = db.status().unwrap();
        assert_eq!(status.pending_outbox_count, 1);
        assert_eq!(status.entity_counts.get("tasks"), Some(&1));
    }

    #[test]
    fn two_offline_devices_converge_without_losing_disjoint_fields() {
        let mut pc = LocalDatabase::open_in_memory(Some("pc_win")).unwrap();
        let mut phone = LocalDatabase::open_in_memory(Some("iphone")).unwrap();

        let mut base = Map::new();
        base.insert("title".into(), json!("Ship Kayden Base"));
        base.insert("priority".into(), json!("medium"));
        base.insert("due_date".into(), json!("2026-12-25"));
        pc.upsert_local_entity(SyncEntityType::Tasks, "t1", &base, None)
            .unwrap();

        // Sync initial state from pc -> phone
        let init_batch = pc.pending_outbox_batch(10).unwrap();
        let init_deltas: Vec<SyncDeltaEvent> = init_batch
            .iter()
            .enumerate()
            .map(|(i, m)| SyncDeltaEvent {
                seq: (i + 1) as i64,
                origin_device_id: "pc_win".into(),
                entity_type: m.entity_type,
                entity_id: m.entity_id.clone(),
                op: m.op,
                fields: m.fields.clone(),
                hlc: m.hlc.clone(),
                deleted_at: None,
            })
            .collect();
        phone.apply_pull_deltas(&init_deltas, 1).unwrap();
        pc.acknowledge_pushed_mutations(&[init_batch[0].mutation_id], 1)
            .unwrap();

        // Offline edits on disjoint fields
        let mut pc_edit = Map::new();
        pc_edit.insert("priority".into(), json!("urgent"));
        pc.upsert_local_entity(SyncEntityType::Tasks, "t1", &pc_edit, Some(1))
            .unwrap();

        let mut phone_edit = Map::new();
        phone_edit.insert("due_date".into(), json!("2026-12-31"));
        phone
            .upsert_local_entity(SyncEntityType::Tasks, "t1", &phone_edit, Some(1))
            .unwrap();

        // Cross-apply deltas
        let pc_m = pc.pending_outbox_batch(10).unwrap()[0].clone();
        let ph_m = phone.pending_outbox_batch(10).unwrap()[0].clone();

        pc.apply_pull_deltas(
            &[SyncDeltaEvent {
                seq: 2,
                origin_device_id: "iphone".into(),
                entity_type: ph_m.entity_type,
                entity_id: ph_m.entity_id,
                op: ph_m.op,
                fields: ph_m.fields,
                hlc: ph_m.hlc,
                deleted_at: None,
            }],
            2,
        )
        .unwrap();

        phone
            .apply_pull_deltas(
                &[SyncDeltaEvent {
                    seq: 3,
                    origin_device_id: "pc_win".into(),
                    entity_type: pc_m.entity_type,
                    entity_id: pc_m.entity_id,
                    op: pc_m.op,
                    fields: pc_m.fields,
                    hlc: pc_m.hlc,
                    deleted_at: None,
                }],
                3,
            )
            .unwrap();

        let pc_task = &pc.list_entities(SyncEntityType::Tasks).unwrap()[0];
        let phone_task = &phone.list_entities(SyncEntityType::Tasks).unwrap()[0];

        assert_eq!(pc_task.payload["priority"], json!("urgent"));
        assert_eq!(pc_task.payload["due_date"], json!("2026-12-31"));
        assert_eq!(phone_task.payload["priority"], json!("urgent"));
        assert_eq!(phone_task.payload["due_date"], json!("2026-12-31"));
    }

    #[test]
    fn pending_local_edit_is_not_clobbered_by_older_remote_delta() {
        let mut db = LocalDatabase::open_in_memory(Some("pc_win")).unwrap();
        let mut patch = Map::new();
        patch.insert("title".into(), json!("Fresh local edit"));
        db.upsert_local_entity(SyncEntityType::Tasks, "t2", &patch, None)
            .unwrap();

        let older_remote = SyncDeltaEvent {
            seq: 1,
            origin_device_id: "iphone".into(),
            entity_type: SyncEntityType::Tasks,
            entity_id: "t2".into(),
            op: SyncOp::Upsert,
            fields: {
                let mut m = Map::new();
                m.insert("title".into(), json!("Older remote edit"));
                m
            },
            hlc: HlcTimestamp::new(1_000, 0, "iphone").to_string(),
            deleted_at: None,
        };

        db.apply_pull_deltas(&[older_remote], 1).unwrap();
        let cur = &db.list_entities(SyncEntityType::Tasks).unwrap()[0];
        assert_eq!(cur.payload["title"], json!("Fresh local edit"));
    }

    #[test]
    fn record_and_resolve_conflict_keep_both_preserves_copy() {
        let mut db = LocalDatabase::open_in_memory(Some("pc_win")).unwrap();
        let local_payload = json!({ "title": "My Note", "content": "Offline draft" });
        let server_payload = json!({ "title": "My Note", "content": "Cloud draft" });

        db.record_local_conflict(
            "cf-1",
            SyncEntityType::Notes,
            "note-1",
            "My Note (Xung đột - pc_win)",
            &local_payload,
            &server_payload,
        )
        .unwrap();

        let conflicts = db.list_conflicts().unwrap();
        assert_eq!(conflicts.len(), 1);
        assert_eq!(db.status().unwrap().conflict_count, 1);

        let resolved = db.resolve_conflict("cf-1", "keep_both").unwrap();
        assert!(resolved);
        assert_eq!(db.list_conflicts().unwrap().len(), 0);

        let notes = db.list_entities(SyncEntityType::Notes).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].payload["title"], json!("My Note (Xung đột - pc_win)"));
        assert_eq!(notes[0].payload["content"], json!("Offline draft"));
        assert_eq!(db.pending_outbox_batch(10).unwrap().len(), 1);
    }

    #[test]
    fn vault_items_and_transactions_round_trip_in_sqlite() {
        let mut db = LocalDatabase::open_in_memory(Some("pc_win")).unwrap();

        let mut vault_fields = Map::new();
        vault_fields.insert("title".into(), json!("GitHub Token"));
        vault_fields.insert("encrypted_payload".into(), json!("ciphertext:v1:abc"));
        db.upsert_local_entity(SyncEntityType::VaultItems, "v-1", &vault_fields, Some(1))
            .unwrap();

        let mut tx_fields = Map::new();
        tx_fields.insert("type".into(), json!("expense"));
        tx_fields.insert("amount".into(), json!(45000));
        tx_fields.insert("wallet_id".into(), json!("w-1"));
        db.upsert_local_entity(SyncEntityType::Transactions, "tx-1", &tx_fields, None)
            .unwrap();

        assert_eq!(db.list_entities(SyncEntityType::VaultItems).unwrap().len(), 1);
        assert_eq!(db.list_entities(SyncEntityType::Transactions).unwrap().len(), 1);
        assert_eq!(db.pending_outbox_batch(10).unwrap().len(), 2);
    }
}
