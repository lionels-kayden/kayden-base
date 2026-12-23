use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{auth::AuthUser, AppState};

#[derive(Debug, Deserialize)]
pub struct BoardsQuery {
    pub project_id: Option<Uuid>,
    pub board_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct CalendarQuery {
    pub start: Option<String>,
    pub end: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct HabitsQuery {
    pub include_archived: Option<bool>,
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
    tracing::error!(error = %err, "Database query failed");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({
            "success": false,
            "error": format!("Database error: {err}")
        })),
    )
        .into_response()
}

async fn query_json_array(
    pool: &PgPool,
    sql: &str,
    user_id: Uuid,
) -> Result<Value, sqlx::Error> {
    let val: Option<Value> = sqlx::query_scalar(sql)
        .bind(user_id)
        .fetch_one(pool)
        .await?;
    Ok(val.unwrap_or_else(|| json!([])))
}

async fn query_accessible_cards(pool: &PgPool, user_id: Uuid) -> Result<Value, sqlx::Error> {
    let val: Option<Value> = sqlx::query_scalar(
        "SELECT COALESCE(
            jsonb_agg(
                to_jsonb(c) || jsonb_build_object(
                    'checklists', cl.items,
                    'checklist_total', cl.total_count,
                    'checklist_completed', cl.completed_count
                )
                ORDER BY c.due_date ASC NULLS LAST
            ),
            '[]'::jsonb
        )
        FROM public.cards c
        LEFT JOIN LATERAL (
            SELECT
                COALESCE(jsonb_agg(to_jsonb(cc) ORDER BY cc.position ASC), '[]'::jsonb) AS items,
                COUNT(*)::bigint AS total_count,
                COUNT(*) FILTER (WHERE cc.is_completed = TRUE)::bigint AS completed_count
            FROM public.card_checklists cc
            WHERE cc.card_id = c.id
        ) cl ON TRUE
        WHERE c.creator_id = $1
           OR c.project_id IN (
               SELECT pm.project_id FROM public.project_members pm WHERE pm.user_id = $1
               UNION
               SELECT p.id FROM public.projects p WHERE p.owner_id = $1 AND p.is_archived = FALSE
           )
           OR c.id IN (
               SELECT ca.card_id FROM public.card_assignees ca WHERE ca.user_id = $1
           )",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok(val.unwrap_or_else(|| json!([])))
}

/// GET /api/v1/bootstrap/tasks — 1 local JWT verify + parallel Postgres queries.
pub async fn bootstrap_tasks(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;

    let (tasks, projects) = tokio::try_join!(
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.due_date ASC NULLS LAST, t.created_at DESC), '[]'::jsonb)
             FROM public.tasks t
             WHERE t.user_id = $1",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb)
             FROM public.projects p
             INNER JOIN public.project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = $1 AND p.is_archived = FALSE",
            user_id
        )
    )
    .map_err(db_error)?;

    Ok(Json(json!({
        "success": true,
        "data": {
            "tasks": tasks,
            "projects": projects
        }
    })))
}

/// GET /api/v1/bootstrap/dashboard — exact match for DashboardBootstrapPayload.
/// Always keeps finance locked (isFinanceLocked = true, todaySpendVnd = 0) because
/// the 2-layer PIN unlock HttpOnly cookie belongs exclusively to Next.js.
pub async fn bootstrap_dashboard(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;

    let (projects, tasks, events, cards, focus_metrics, notes_count) = tokio::try_join!(
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb)
             FROM public.projects p
             INNER JOIN public.project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = $1 AND p.is_archived = FALSE",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.due_date ASC NULLS LAST, t.created_at DESC), '[]'::jsonb)
             FROM public.tasks t
             WHERE t.user_id = $1",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.start_time ASC), '[]'::jsonb)
             FROM public.calendar_events e
             CROSS JOIN (
                 SELECT COALESCE((SELECT NULLIF(timezone, '') FROM public.profiles WHERE id = $1), 'Asia/Ho_Chi_Minh') AS tz
             ) cfg
             WHERE e.user_id = $1
               AND e.end_time >= (date_trunc('day', NOW() AT TIME ZONE cfg.tz) AT TIME ZONE cfg.tz)
               AND e.start_time < ((date_trunc('day', NOW() AT TIME ZONE cfg.tz) + INTERVAL '1 day') AT TIME ZONE cfg.tz)",
            user_id
        ),
        query_accessible_cards(pool, user_id),
        async {
            sqlx::query_as::<_, (i64, i64)>(
                "WITH cfg AS (
                     SELECT COALESCE(
                         (SELECT NULLIF(timezone, '') FROM public.profiles WHERE id = $1),
                         'Asia/Ho_Chi_Minh'
                     ) AS tz
                 )
                 SELECT
                     COALESCE(SUM(fs.actual_seconds), 0)::bigint AS total_seconds,
                     COUNT(*) FILTER (WHERE fs.mode IN ('pomodoro', 'deep_work'))::bigint AS session_count
                 FROM public.focus_sessions fs
                 CROSS JOIN cfg
                 WHERE fs.user_id = $1
                   AND fs.status = 'completed'
                   AND fs.mode IN ('pomodoro', 'deep_work', 'stopwatch')
                   AND fs.started_at >= (date_trunc('day', NOW() AT TIME ZONE cfg.tz) AT TIME ZONE cfg.tz)
                   AND fs.started_at < ((date_trunc('day', NOW() AT TIME ZONE cfg.tz) + INTERVAL '1 day') AT TIME ZONE cfg.tz)",
            )
            .bind(user_id)
            .fetch_one(pool)
            .await
        },
        async {
            sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(*) FROM public.notes WHERE user_id = $1 AND is_archived = FALSE",
            )
            .bind(user_id)
            .fetch_one(pool)
            .await
        }
    )
    .map_err(db_error)?;

    let (today_focus_seconds, today_focus_sessions) = focus_metrics;
    let today_focus_minutes = ((today_focus_seconds as f64) / 60.0).round() as i64;

    Ok(Json(json!({
        "success": true,
        "data": {
            "projects": projects,
            "tasks": tasks,
            "events": events,
            "cards": cards,
            "todaySpendVnd": 0,
            "isFinanceLocked": true,
            "todayFocusMinutes": today_focus_minutes,
            "todayFocusSessions": today_focus_sessions,
            "notesCount": notes_count
        }
    })))
}

/// GET /api/v1/bootstrap/boards — exact match for BoardsBootstrapPayload,
/// eliminating the 3-tier client waterfall completely.
pub async fn bootstrap_boards(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<BoardsQuery>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;

    let projects_rows: Vec<(Uuid, Value)> = sqlx::query_as(
        "SELECT p.id, to_jsonb(p)
         FROM public.projects p
         INNER JOIN public.project_members pm ON pm.project_id = p.id
         WHERE pm.user_id = $1 AND p.is_archived = FALSE
         ORDER BY p.created_at ASC",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(db_error)?;

    if projects_rows.is_empty() {
        return Ok(Json(json!({
            "success": true,
            "data": {
                "projects": [],
                "selectedProjectId": "",
                "members": [],
                "boards": [],
                "selectedBoardId": "",
                "lists": [],
                "cards": [],
                "labels": []
            }
        })));
    }

    let selected_project_id = query
        .project_id
        .filter(|pid| projects_rows.iter().any(|(id, _)| id == pid))
        .unwrap_or(projects_rows[0].0);

    let (boards_rows, members_val) = tokio::try_join!(
        async {
            sqlx::query_as::<_, (Uuid, Value)>(
                "SELECT id, to_jsonb(b)
                 FROM public.boards b
                 WHERE b.project_id = $1
                 ORDER BY b.position ASC",
            )
            .bind(selected_project_id)
            .fetch_all(pool)
            .await
        },
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT COALESCE(
                    jsonb_agg(
                        to_jsonb(pm) || jsonb_build_object(
                            'profile',
                            CASE
                                WHEN pr.id IS NULL THEN NULL
                                ELSE jsonb_build_object(
                                    'id', pr.id,
                                    'email', pr.email,
                                    'full_name', pr.full_name,
                                    'avatar_url', pr.avatar_url
                                )
                            END
                        )
                    ),
                    '[]'::jsonb
                )
                FROM public.project_members pm
                LEFT JOIN public.profiles pr ON pr.id = pm.user_id
                WHERE pm.project_id = $1",
            )
            .bind(selected_project_id)
            .fetch_one(pool)
            .await
        }
    )
    .map_err(db_error)?;

    let projects_json: Vec<Value> = projects_rows.into_iter().map(|(_, v)| v).collect();
    let members_json = members_val.unwrap_or_else(|| json!([]));

    if boards_rows.is_empty() {
        return Ok(Json(json!({
            "success": true,
            "data": {
                "projects": projects_json,
                "selectedProjectId": selected_project_id,
                "members": members_json,
                "boards": [],
                "selectedBoardId": "",
                "lists": [],
                "cards": [],
                "labels": []
            }
        })));
    }

    let selected_board_id = query
        .board_id
        .filter(|bid| boards_rows.iter().any(|(id, _)| id == bid))
        .unwrap_or(boards_rows[0].0);
    let boards_json: Vec<Value> = boards_rows.into_iter().map(|(_, v)| v).collect();

    let (lists_val, labels_val, cards_val) = tokio::try_join!(
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.position ASC), '[]'::jsonb)
                 FROM public.lists l
                 WHERE l.board_id = $1",
            )
            .bind(selected_board_id)
            .fetch_one(pool)
            .await
        },
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT COALESCE(jsonb_agg(to_jsonb(bl)), '[]'::jsonb)
                 FROM public.board_labels bl
                 WHERE bl.board_id = $1",
            )
            .bind(selected_board_id)
            .fetch_one(pool)
            .await
        },
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT COALESCE(
                    jsonb_agg(
                        to_jsonb(c) || jsonb_build_object(
                            'assignees', ass.items,
                            'labels', lbl.items,
                            'checklists', cl.items,
                            'attachments', att.items
                        )
                        ORDER BY c.position ASC
                    ),
                    '[]'::jsonb
                )
                FROM public.cards c
                LEFT JOIN LATERAL (
                    SELECT COALESCE(
                        jsonb_agg(
                            jsonb_build_object(
                                'card_id', ca.card_id,
                                'user_id', ca.user_id,
                                'profile',
                                CASE
                                    WHEN pr.id IS NULL THEN NULL
                                    ELSE jsonb_build_object(
                                        'id', pr.id,
                                        'email', pr.email,
                                        'full_name', pr.full_name,
                                        'avatar_url', pr.avatar_url
                                    )
                                END
                            )
                        ),
                        '[]'::jsonb
                    ) AS items
                    FROM public.card_assignees ca
                    LEFT JOIN public.profiles pr ON pr.id = ca.user_id
                    WHERE ca.card_id = c.id
                ) ass ON TRUE
                LEFT JOIN LATERAL (
                    SELECT COALESCE(jsonb_agg(to_jsonb(bl)), '[]'::jsonb) AS items
                    FROM public.card_label_links cll
                    INNER JOIN public.board_labels bl ON bl.id = cll.label_id
                    WHERE cll.card_id = c.id
                ) lbl ON TRUE
                LEFT JOIN LATERAL (
                    SELECT COALESCE(jsonb_agg(to_jsonb(cc) ORDER BY cc.position ASC), '[]'::jsonb) AS items
                    FROM public.card_checklists cc
                    WHERE cc.card_id = c.id
                ) cl ON TRUE
                LEFT JOIN LATERAL (
                    SELECT COALESCE(jsonb_agg(to_jsonb(at) ORDER BY at.created_at DESC), '[]'::jsonb) AS items
                    FROM public.card_attachments at
                    WHERE at.card_id = c.id
                ) att ON TRUE
                WHERE c.board_id = $1",
            )
            .bind(selected_board_id)
            .fetch_one(pool)
            .await
        }
    )
    .map_err(db_error)?;

    Ok(Json(json!({
        "success": true,
        "data": {
            "projects": projects_json,
            "selectedProjectId": selected_project_id,
            "members": members_json,
            "boards": boards_json,
            "selectedBoardId": selected_board_id,
            "lists": lists_val.unwrap_or_else(|| json!([])),
            "cards": cards_val.unwrap_or_else(|| json!([])),
            "labels": labels_val.unwrap_or_else(|| json!([])),
        }
    })))
}

/// GET /api/v1/bootstrap/calendar?start=...&end=... — exact match for CalendarBootstrapPayload.
pub async fn bootstrap_calendar(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<CalendarQuery>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;

    let start_dt: DateTime<Utc> = query
        .start
        .as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.with_timezone(&Utc))
        .unwrap_or_else(|| Utc::now() - chrono::Duration::days(35));

    let end_dt: DateTime<Utc> = query
        .end
        .as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.with_timezone(&Utc))
        .unwrap_or_else(|| Utc::now() + chrono::Duration::days(45));

    let (projects, tasks, cards, events, focus_sessions) = tokio::try_join!(
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb)
             FROM public.projects p
             INNER JOIN public.project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = $1 AND p.is_archived = FALSE",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.due_date ASC NULLS LAST, t.created_at DESC), '[]'::jsonb)
             FROM public.tasks t
             WHERE t.user_id = $1",
            user_id
        ),
        query_accessible_cards(pool, user_id),
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.start_time ASC), '[]'::jsonb)
                 FROM public.calendar_events e
                 WHERE (
                     e.user_id = $1
                     OR e.project_id IN (
                         SELECT pm.project_id
                         FROM public.project_members pm
                         INNER JOIN public.projects p ON p.id = pm.project_id
                         WHERE pm.user_id = $1 AND p.is_archived = FALSE
                     )
                 )
                 AND e.end_time >= $2
                 AND e.start_time <= $3",
            )
            .bind(user_id)
            .bind(start_dt)
            .bind(end_dt)
            .fetch_one(pool)
            .await
        },
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT COALESCE(jsonb_agg(to_jsonb(fs) ORDER BY fs.started_at ASC), '[]'::jsonb)
                 FROM (
                     SELECT *
                     FROM public.focus_sessions
                     WHERE user_id = $1
                       AND status = 'completed'
                       AND mode IN ('pomodoro', 'deep_work', 'stopwatch')
                       AND started_at >= $2
                       AND started_at <= $3
                     ORDER BY started_at ASC
                     LIMIT 200
                 ) fs",
            )
            .bind(user_id)
            .bind(start_dt)
            .bind(end_dt)
            .fetch_one(pool)
            .await
        }
    )
    .map_err(db_error)?;

    Ok(Json(json!({
        "success": true,
        "data": {
            "projects": projects,
            "tasks": tasks,
            "cards": cards,
            "events": events.unwrap_or_else(|| json!([])),
            "focusSessions": focus_sessions.unwrap_or_else(|| json!([])),
        }
    })))
}

async fn query_accessible_cards_filtered(
    pool: &PgPool,
    user_id: Uuid,
    include_completed: bool,
) -> Result<Value, sqlx::Error> {
    let val: Option<Value> = sqlx::query_scalar(
        "SELECT COALESCE(
            jsonb_agg(
                to_jsonb(c) || jsonb_build_object(
                    'checklists', cl.items,
                    'checklist_total', cl.total_count,
                    'checklist_completed', cl.completed_count
                )
                ORDER BY c.due_date ASC NULLS LAST
            ),
            '[]'::jsonb
        )
        FROM public.cards c
        LEFT JOIN LATERAL (
            SELECT
                COALESCE(jsonb_agg(to_jsonb(cc) ORDER BY cc.position ASC), '[]'::jsonb) AS items,
                COUNT(*)::bigint AS total_count,
                COUNT(*) FILTER (WHERE cc.is_completed = TRUE)::bigint AS completed_count
            FROM public.card_checklists cc
            WHERE cc.card_id = c.id
        ) cl ON TRUE
        WHERE ($2 OR c.is_completed = FALSE)
          AND (
              c.creator_id = $1
              OR c.project_id IN (
                  SELECT pm.project_id FROM public.project_members pm WHERE pm.user_id = $1
                  UNION
                  SELECT p.id FROM public.projects p WHERE p.owner_id = $1 AND p.is_archived = FALSE
              )
              OR c.id IN (
                  SELECT ca.card_id FROM public.card_assignees ca WHERE ca.user_id = $1
              )
          )",
    )
    .bind(user_id)
    .bind(include_completed)
    .fetch_one(pool)
    .await?;
    Ok(val.unwrap_or_else(|| json!([])))
}

/// GET /api/v1/bootstrap/notes — exact match for NotesBootstrapPayload.
/// Strips the heavy 1536-dim pgvector embedding from every note row.
pub async fn bootstrap_notes(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;

    let (notebooks, notes, linked_projects, linked_cards, linked_contacts) = tokio::try_join!(
        query_json_array(
            pool,
            "SELECT COALESCE(
                jsonb_agg(
                    to_jsonb(nb) || jsonb_build_object(
                        'notes_count',
                        COALESCE((
                            SELECT COUNT(*)::bigint
                            FROM public.notes nn
                            WHERE nn.notebook_id = nb.id
                              AND nn.user_id = $1
                              AND nn.is_archived = FALSE
                        ), 0)
                    )
                    ORDER BY nb.is_default DESC, nb.name ASC
                ),
                '[]'::jsonb
            )
            FROM public.notebooks nb
            WHERE nb.user_id = $1",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(
                jsonb_agg(
                    (to_jsonb(n) - 'embedding') || jsonb_build_object(
                        'notebook',
                        CASE
                            WHEN nb.id IS NULL THEN NULL
                            ELSE jsonb_build_object('id', nb.id, 'name', nb.name, 'icon', nb.icon, 'color', nb.color)
                        END,
                        'project',
                        CASE
                            WHEN pr.id IS NULL THEN NULL
                            ELSE jsonb_build_object('id', pr.id, 'name', pr.name, 'color', pr.color)
                        END,
                        'linked_card',
                        CASE
                            WHEN cd.id IS NULL THEN NULL
                            ELSE jsonb_build_object('id', cd.id, 'title', cd.title)
                        END,
                        'linked_contact',
                        CASE
                            WHEN ct.id IS NULL THEN NULL
                            ELSE jsonb_build_object('id', ct.id, 'full_name', ct.full_name)
                        END,
                        'attachments', att.items
                    )
                    ORDER BY n.is_pinned DESC, n.updated_at DESC
                ),
                '[]'::jsonb
            )
            FROM public.notes n
            LEFT JOIN public.notebooks nb ON nb.id = n.notebook_id
            LEFT JOIN public.projects pr ON pr.id = n.project_id
            LEFT JOIN public.cards cd ON cd.id = n.linked_card_id
            LEFT JOIN public.crm_contacts ct ON ct.id = n.linked_contact_id
            LEFT JOIN LATERAL (
                SELECT COALESCE(jsonb_agg(to_jsonb(na) ORDER BY na.created_at DESC), '[]'::jsonb) AS items
                FROM public.note_attachments na
                WHERE na.note_id = n.id
            ) att ON TRUE
            WHERE n.user_id = $1",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(
                jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color)),
                '[]'::jsonb
            )
            FROM public.projects p
            INNER JOIN public.project_members pm ON pm.project_id = p.id
            WHERE pm.user_id = $1 AND p.is_archived = FALSE",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(
                jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title) ORDER BY c.due_date ASC NULLS LAST),
                '[]'::jsonb
            )
            FROM public.cards c
            WHERE c.is_completed = FALSE
              AND (
                  c.creator_id = $1
                  OR c.project_id IN (
                      SELECT pm.project_id FROM public.project_members pm WHERE pm.user_id = $1
                      UNION
                      SELECT p.id FROM public.projects p WHERE p.owner_id = $1 AND p.is_archived = FALSE
                  )
                  OR c.id IN (
                      SELECT ca.card_id FROM public.card_assignees ca WHERE ca.user_id = $1
                  )
              )",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(
                jsonb_agg(jsonb_build_object('id', ct.id, 'full_name', ct.full_name) ORDER BY ct.full_name ASC),
                '[]'::jsonb
            )
            FROM public.crm_contacts ct
            WHERE ct.user_id = $1",
            user_id
        )
    )
    .map_err(db_error)?;

    Ok(Json(json!({
        "success": true,
        "data": {
            "notebooks": notebooks,
            "notes": notes,
            "linkedProjects": linked_projects,
            "linkedCards": linked_cards,
            "linkedContacts": linked_contacts
        }
    })))
}

/// GET /api/v1/bootstrap/habits?include_archived=true — returns raw habits + 180-day logs
/// and user-timezone todayStr (YYYY-MM-DD) so the client computes identical streak metrics.
pub async fn bootstrap_habits(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<HabitsQuery>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;
    let include_archived = query.include_archived.unwrap_or(false);

    let (today_str, habits) = tokio::try_join!(
        async {
            sqlx::query_scalar::<_, String>(
                "SELECT to_char(
                    NOW() AT TIME ZONE COALESCE(
                        (SELECT NULLIF(timezone, '') FROM public.profiles WHERE id = $1),
                        'Asia/Ho_Chi_Minh'
                    ),
                    'YYYY-MM-DD'
                )",
            )
            .bind(user_id)
            .fetch_one(pool)
            .await
        },
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "WITH cfg AS (
                    SELECT (
                        NOW() AT TIME ZONE COALESCE(
                            (SELECT NULLIF(timezone, '') FROM public.profiles WHERE id = $1),
                            'Asia/Ho_Chi_Minh'
                        )
                    )::date AS today_date
                )
                SELECT COALESCE(
                    jsonb_agg(
                        to_jsonb(h) || jsonb_build_object('logs', hl.items)
                        ORDER BY h.created_at ASC
                    ),
                    '[]'::jsonb
                )
                FROM public.habits h
                CROSS JOIN cfg
                LEFT JOIN LATERAL (
                    SELECT COALESCE(
                        jsonb_agg(to_jsonb(l) ORDER BY l.completed_date ASC),
                        '[]'::jsonb
                    ) AS items
                    FROM public.habit_logs l
                    WHERE l.habit_id = h.id
                      AND l.user_id = $1
                      AND l.completed_date >= (cfg.today_date - INTERVAL '180 days')::date
                ) hl ON TRUE
                WHERE h.user_id = $1
                  AND ($2 OR h.is_archived = FALSE)",
            )
            .bind(user_id)
            .bind(include_archived)
            .fetch_one(pool)
            .await
        }
    )
    .map_err(db_error)?;

    Ok(Json(json!({
        "success": true,
        "data": {
            "habits": habits.unwrap_or_else(|| json!([])),
            "todayStr": today_str
        }
    })))
}

/// GET /api/v1/bootstrap/pomodoro — exact match for PomodoroBootstrapPayload.
pub async fn bootstrap_pomodoro(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Value>, Response> {
    let pool = require_pool(&state)?;
    let user_id = auth.user_id;

    let (settings_opt, projects, tasks, cards, distractions) = tokio::try_join!(
        async {
            sqlx::query_scalar::<_, Option<Value>>(
                "SELECT to_jsonb(fs) FROM public.focus_settings fs WHERE fs.user_id = $1 LIMIT 1",
            )
            .bind(user_id)
            .fetch_optional(pool)
            .await
        },
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]'::jsonb)
             FROM public.projects p
             INNER JOIN public.project_members pm ON pm.project_id = p.id
             WHERE pm.user_id = $1 AND p.is_archived = FALSE",
            user_id
        ),
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.due_date ASC NULLS LAST), '[]'::jsonb)
             FROM public.tasks t
             WHERE t.user_id = $1 AND t.status <> 'done'",
            user_id
        ),
        query_accessible_cards_filtered(pool, user_id, false),
        query_json_array(
            pool,
            "SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.created_at DESC), '[]'::jsonb)
             FROM (
                 SELECT *
                 FROM public.distraction_logs
                 WHERE user_id = $1
                 ORDER BY created_at DESC
                 LIMIT 20
             ) d",
            user_id
        )
    )
    .map_err(db_error)?;

    let settings = settings_opt.flatten().unwrap_or_else(|| {
        json!({
            "user_id": user_id,
            "focus_minutes": 25,
            "short_break_minutes": 5,
            "long_break_minutes": 15,
            "long_break_interval": 4,
            "auto_start_breaks": false,
            "auto_start_pomodoros": false,
            "daily_goal_minutes": 240,
            "updated_at": Utc::now().to_rfc3339()
        })
    });

    Ok(Json(json!({
        "success": true,
        "data": {
            "settings": settings,
            "projects": projects,
            "tasks": tasks,
            "cards": cards,
            "distractions": distractions
        }
    })))
}
