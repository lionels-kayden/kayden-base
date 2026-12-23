use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use chrono::{DateTime, Utc};
use kayden_sync_core::{
    merge_entity_fields, HlcTimestamp, PullResponse, PushMutationOutcome, PushMutationStatus,
    PushRequest, PushResponse, SyncDeltaEvent, SyncEntityType, SyncOp,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sqlx::{PgPool, Row};
use std::collections::BTreeMap;

use crate::{auth::AuthUser, AppState};

#[derive(Debug, Deserialize)]
pub struct PullQuery {
    pub since_seq: Option<i64>,
    pub exclude_device: Option<String>,
    pub limit: Option<i64>,
}

fn require_pool(state: &AppState) -> Result<&PgPool, Response> {
    state.db.as_ref().ok_or_else(|| {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "success": false,
                "error": "DATABASE_URL is not configured on kayden-api"
            })),
        )
            .into_response()
    })
}

fn db_error(err: sqlx::Error) -> Response {
    tracing::error!(error = %err, "Sync database error");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({
            "success": false,
            "error": format!("Sync database error: {err}")
        })),
    )
        .into_response()
}

/// POST /api/v1/sync/push — Idempotent, HLC Field-Level LWW merge in a single Postgres transaction.
pub async fn sync_push(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<PushRequest>,
) -> Result<Json<PushResponse>, Response> {
    let pool = require_pool(&state)?;
    let mut tx = pool.begin().await.map_err(db_error)?;
    let mut outcomes = Vec::with_capacity(req.mutations.len());

    let mut max_seq: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(seq), 0) FROM public.sync_change_log WHERE user_id = $1",
    )
    .bind(auth.user_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(db_error)?;

    for mutation in &req.mutations {
        // 1. Idempotency check (retry-safe on flaky mobile connections)
        let existing_seq: Option<i64> = sqlx::query_scalar(
            "SELECT server_seq FROM public.sync_processed_mutations WHERE user_id = $1 AND mutation_id = $2",
        )
        .bind(auth.user_id)
        .bind(mutation.mutation_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db_error)?;

        if let Some(seq) = existing_seq {
            outcomes.push(PushMutationOutcome {
                mutation_id: mutation.mutation_id,
                status: PushMutationStatus::Duplicate,
                server_seq: Some(seq),
                conflict_copy_id: None,
                error: None,
            });
            continue;
        }

        // 2. Parse incoming HLC
        let incoming_hlc: HlcTimestamp = match mutation.hlc.parse() {
            Ok(ts) => ts,
            Err(err) => {
                outcomes.push(PushMutationOutcome {
                    mutation_id: mutation.mutation_id,
                    status: PushMutationStatus::Rejected,
                    server_seq: None,
                    conflict_copy_id: None,
                    error: Some(err.to_string()),
                });
                continue;
            }
        };

        // 3. Load existing field clocks for this entity
        let clock_rows = sqlx::query(
            "SELECT field_name, hlc FROM public.sync_field_clocks
             WHERE user_id = $1 AND entity_type = $2 AND entity_id = $3",
        )
        .bind(auth.user_id)
        .bind(mutation.entity_type.as_str())
        .bind(&mutation.entity_id)
        .fetch_all(&mut *tx)
        .await
        .map_err(db_error)?;

        let mut current_clocks = BTreeMap::new();
        for row in clock_rows {
            let field_name: String = row.get("field_name");
            let hlc: String = row.get("hlc");
            current_clocks.insert(field_name, hlc);
        }

        let is_delete = matches!(mutation.op, SyncOp::Delete);
        let merged = merge_entity_fields(
            &Map::new(),
            &current_clocks,
            None,
            &mutation.fields,
            &incoming_hlc,
            is_delete,
        );

        let accepted_json = Value::Object(merged.merged_fields.clone());
        let deleted_at = if is_delete { Some(Utc::now()) } else { None };

        // 4. Persist accepted field clocks
        for field in &merged.accepted_fields {
            if let Some(hlc_val) = merged.updated_clocks.get(field) {
                sqlx::query(
                    "INSERT INTO public.sync_field_clocks (user_id, entity_type, entity_id, field_name, hlc, updated_at)
                     VALUES ($1, $2, $3, $4, $5, NOW())
                     ON CONFLICT (user_id, entity_type, entity_id, field_name)
                     DO UPDATE SET hlc = EXCLUDED.hlc, updated_at = NOW()",
                )
                .bind(auth.user_id)
                .bind(mutation.entity_type.as_str())
                .bind(&mutation.entity_id)
                .bind(field)
                .bind(hlc_val)
                .execute(&mut *tx)
                .await
                .map_err(db_error)?;
            }
        }

        // 5. Append to monotonic change log & record idempotent mutation receipt
        let seq: i64 = sqlx::query_scalar(
            "INSERT INTO public.sync_change_log (user_id, origin_device_id, entity_type, entity_id, op, fields_json, hlc, deleted_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING seq",
        )
        .bind(auth.user_id)
        .bind(&req.device_id)
        .bind(mutation.entity_type.as_str())
        .bind(&mutation.entity_id)
        .bind(mutation.op.as_str())
        .bind(&accepted_json)
        .bind(&mutation.hlc)
        .bind(deleted_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_error)?;

        sqlx::query(
            "INSERT INTO public.sync_processed_mutations (user_id, mutation_id, server_seq)
             VALUES ($1, $2, $3)",
        )
        .bind(auth.user_id)
        .bind(mutation.mutation_id)
        .bind(seq)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;

        if seq > max_seq {
            max_seq = seq;
        }

        let status = if !merged.rejected_fields.is_empty() {
            PushMutationStatus::Merged
        } else {
            PushMutationStatus::Accepted
        };

        outcomes.push(PushMutationOutcome {
            mutation_id: mutation.mutation_id,
            status,
            server_seq: Some(seq),
            conflict_copy_id: None,
            error: None,
        });
    }

    tx.commit().await.map_err(db_error)?;

    Ok(Json(PushResponse {
        server_seq: max_seq,
        outcomes,
    }))
}

/// GET /api/v1/sync/pull?since_seq=N&exclude_device=...&limit=200
pub async fn sync_pull(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<PullQuery>,
) -> Result<Json<PullResponse>, Response> {
    let pool = require_pool(&state)?;
    let since_seq = query.since_seq.unwrap_or(0).max(0);
    let limit = query.limit.unwrap_or(200).clamp(1, 500);
    let exclude_device = query.exclude_device.unwrap_or_default();

    let rows = sqlx::query(
        "SELECT seq, origin_device_id, entity_type, entity_id, op, fields_json, hlc, deleted_at
         FROM public.sync_change_log
         WHERE user_id = $1 AND seq > $2 AND ($3 = '' OR origin_device_id <> $3)
         ORDER BY seq ASC
         LIMIT $4",
    )
    .bind(auth.user_id)
    .bind(since_seq)
    .bind(&exclude_device)
    .bind(limit + 1)
    .fetch_all(pool)
    .await
    .map_err(db_error)?;

    let has_more = rows.len() as i64 > limit;
    let mut max_seq = since_seq;
    let mut deltas = Vec::new();

    for row in rows.into_iter().take(limit as usize) {
        let seq: i64 = row.get("seq");
        if seq > max_seq {
            max_seq = seq;
        }
        let et_raw: String = row.get("entity_type");
        let Some(entity_type) = SyncEntityType::parse_name(&et_raw) else {
            continue;
        };
        let op_raw: String = row.get("op");
        let op = match op_raw.as_str() {
            "delete" => SyncOp::Delete,
            "conflict_copy" => SyncOp::ConflictCopy,
            _ => SyncOp::Upsert,
        };
        let fields_val: Value = row.get("fields_json");
        let fields = match fields_val {
            Value::Object(m) => m,
            _ => Map::new(),
        };
        let deleted_at: Option<DateTime<Utc>> = row.get("deleted_at");

        deltas.push(SyncDeltaEvent {
            seq,
            origin_device_id: row.get("origin_device_id"),
            entity_type,
            entity_id: row.get("entity_id"),
            op,
            fields,
            hlc: row.get("hlc"),
            deleted_at: deleted_at.map(|d| d.to_rfc3339()),
        });
    }

    Ok(Json(PullResponse {
        server_seq: max_seq,
        deltas,
        has_more,
    }))
}
