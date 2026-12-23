use axum::{extract::State, http::StatusCode, Json};
use chrono::Utc;
use serde_json::{json, Value};

use crate::AppState;

/// Lightweight health endpoint for uptime monitors & Render Free keep-alive pings.
pub async fn health_check(State(state): State<AppState>) -> (StatusCode, Json<Value>) {
    let db_status = match &state.db {
        None => "not_configured",
        Some(pool) => match sqlx::query_scalar::<_, i32>("SELECT 1")
            .fetch_one(pool)
            .await
        {
            Ok(_) => "connected",
            Err(_) => "error",
        },
    };

    let code = if db_status == "error" {
        StatusCode::SERVICE_UNAVAILABLE
    } else {
        StatusCode::OK
    };

    (
        code,
        Json(json!({
            "status": if code == StatusCode::OK { "ok" } else { "degraded" },
            "service": "kayden-api",
            "version": env!("CARGO_PKG_VERSION"),
            "db": db_status,
            "timestamp": Utc::now().to_rfc3339(),
        })),
    )
}
