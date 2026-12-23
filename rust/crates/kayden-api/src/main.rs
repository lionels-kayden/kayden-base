mod auth;
mod config;
mod routes;

use axum::{
    http::{header, HeaderValue, Method},
    routing::{get, post},
    Router,
};
use config::AppConfig;
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::net::SocketAddr;
use tower_http::{compression::CompressionLayer, cors::CorsLayer, trace::TraceLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub db: Option<PgPool>,
}

pub fn build_router(state: AppState) -> Router {
    let origins: Vec<HeaderValue> = state
        .config
        .cors_allowed_origins
        .iter()
        .filter_map(|o| o.parse::<HeaderValue>().ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .allow_credentials(true);

    Router::new()
        .route("/health", get(routes::health::health_check))
        .route("/api/v1/bootstrap/dashboard", get(routes::bootstrap::bootstrap_dashboard))
        .route("/api/v1/bootstrap/tasks", get(routes::bootstrap::bootstrap_tasks))
        .route("/api/v1/bootstrap/boards", get(routes::bootstrap::bootstrap_boards))
        .route("/api/v1/bootstrap/calendar", get(routes::bootstrap::bootstrap_calendar))
        .route("/api/v1/bootstrap/notes", get(routes::bootstrap::bootstrap_notes))
        .route("/api/v1/bootstrap/habits", get(routes::bootstrap::bootstrap_habits))
        .route("/api/v1/bootstrap/pomodoro", get(routes::bootstrap::bootstrap_pomodoro))
        .route("/api/v1/sync/push", post(routes::sync::sync_push))
        .route("/api/v1/sync/pull", get(routes::sync::sync_pull))
        .layer(CompressionLayer::new())
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "kayden_api=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = AppConfig::from_env();
    let db = match &config.database_url {
        Some(url) => match PgPoolOptions::new()
            .max_connections(10)
            .acquire_timeout(std::time::Duration::from_secs(10))
            .connect(url)
            .await
        {
            Ok(pool) => {
                tracing::info!("Connected to Supabase Postgres pool");
                Some(pool)
            }
            Err(err) => {
                tracing::warn!(error = %err, "Failed to connect to DATABASE_URL; starting in degraded mode");
                None
            }
        },
        None => {
            tracing::warn!("DATABASE_URL not set; starting kayden-api in health/degraded mode");
            None
        }
    };

    let addr = SocketAddr::from(([0, 0, 0, 0], config.port));
    let app = build_router(AppState { config, db });
    tracing::info!(%addr, "kayden-api listening");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Server exited with error");
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("Shutdown signal received");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::{Request, StatusCode}};
    use http_body_util::BodyExt;
    use jsonwebtoken::{encode, EncodingKey, Header};
    use tower::ServiceExt;
    use uuid::Uuid;

    fn test_state() -> AppState {
        AppState {
            config: AppConfig {
                port: 0,
                database_url: None,
                supabase_jwt_secret: Some("test-jwt-secret-kayden-base".to_string()),
                cors_allowed_origins: vec!["http://localhost:3000".to_string()],
            },
            db: None,
        }
    }

    #[tokio::test]
    async fn health_returns_ok_without_db() {
        let app = build_router(test_state());
        let res = app
            .oneshot(Request::builder().uri("/health").body(Body::empty()).unwrap())
            .await
            .unwrap();

        assert_eq!(res.status(), StatusCode::OK);
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["status"], "ok");
        assert_eq!(json["service"], "kayden-api");
        assert_eq!(json["db"], "not_configured");
    }

    #[tokio::test]
    async fn protected_route_rejects_missing_jwt() {
        let app = build_router(test_state());
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/bootstrap/tasks")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn valid_jwt_passes_auth_extractor_and_hits_handler() {
        let state = test_state();
        let secret = state.config.supabase_jwt_secret.clone().unwrap();
        let claims = auth::SupabaseClaims {
            sub: Uuid::new_v4().to_string(),
            email: Some("jev@kayden.base".to_string()),
            role: Some("authenticated".to_string()),
            exp: (chrono::Utc::now().timestamp() + 3600) as usize,
        };
        let token = encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap();

        let app = build_router(state);
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/api/v1/bootstrap/tasks")
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // Auth succeeded; returns 503 only because test_state has no DATABASE_URL configured
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn phase3_bootstrap_routes_require_jwt_and_pass_valid_auth() {
        let state = test_state();
        let secret = state.config.supabase_jwt_secret.clone().unwrap();
        let claims = auth::SupabaseClaims {
            sub: Uuid::new_v4().to_string(),
            email: Some("jev@kayden.base".to_string()),
            role: Some("authenticated".to_string()),
            exp: (chrono::Utc::now().timestamp() + 3600) as usize,
        };
        let token = encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap();

        for path in [
            "/api/v1/bootstrap/notes",
            "/api/v1/bootstrap/habits?include_archived=true",
            "/api/v1/bootstrap/pomodoro",
        ] {
            let unauth_res = build_router(test_state())
                .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(unauth_res.status(), StatusCode::UNAUTHORIZED, "path={path}");

            let auth_res = build_router(test_state())
                .oneshot(
                    Request::builder()
                        .uri(path)
                        .header(header::AUTHORIZATION, format!("Bearer {token}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(auth_res.status(), StatusCode::SERVICE_UNAVAILABLE, "path={path}");
        }
    }
}
