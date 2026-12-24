use kayden_sync_core::{
    HlcClock, PullResponse, PushRequest, PushResponse, SyncDeltaEvent, SyncEntityType,
    SyncMutation, SyncOp,
};
use reqwest::blocking::Client;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct AuthTokens {
    pub email: String,
    pub access_token: String,
    pub refresh_token: String,
}

#[derive(Debug, Clone)]
pub enum SyncCommand {
    SignIn {
        supabase_url: String,
        anon_key: String,
        email: String,
        password: String,
    },
    SyncTwoWay {
        supabase_url: String,
        anon_key: String,
        rust_api_url: String,
        access_token: String,
        refresh_token: Option<String>,
        device_id: String,
        outbox: Vec<SyncMutation>,
        since_seq: i64,
    },
    HydrateFromCloud {
        supabase_url: String,
        anon_key: String,
        rust_api_url: String,
        access_token: String,
        refresh_token: Option<String>,
    },
}

#[derive(Debug, Clone)]
pub enum SyncEvent {
    SignedIn(AuthTokens),
    TokenRefreshed {
        access_token: String,
        refresh_token: String,
    },
    TwoWayDone {
        acked_ids: Vec<String>,
        server_seq: i64,
        deltas: Vec<SyncDeltaEvent>,
        conflict_count: usize,
    },
    Hydrated {
        deltas: Vec<SyncDeltaEvent>,
        imported_count: usize,
    },
    Error(String),
}

pub struct SyncWorker {
    tx: Sender<SyncCommand>,
    rx: Receiver<SyncEvent>,
    pub busy: bool,
}

impl SyncWorker {
    pub fn spawn() -> Self {
        let (cmd_tx, cmd_rx) = mpsc::channel::<SyncCommand>();
        let (evt_tx, evt_rx) = mpsc::channel::<SyncEvent>();

        thread::spawn(move || {
            let client = Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .unwrap_or_else(|_| Client::new());

            while let Ok(cmd) = cmd_rx.recv() {
                match cmd {
                    SyncCommand::SignIn {
                        supabase_url,
                        anon_key,
                        email,
                        password,
                    } => {
                        match sign_in_supabase(&client, &supabase_url, &anon_key, &email, &password)
                        {
                            Ok(tokens) => {
                                let _ = evt_tx.send(SyncEvent::SignedIn(tokens));
                            }
                            Err(err) => {
                                let _ = evt_tx.send(SyncEvent::Error(err));
                            }
                        }
                    }
                    SyncCommand::SyncTwoWay {
                        supabase_url,
                        anon_key,
                        rust_api_url,
                        access_token,
                        refresh_token,
                        device_id,
                        outbox,
                        since_seq,
                    } => {
                        let mut token = access_token;
                        let mut attempt = do_two_way_sync(
                            &client,
                            &rust_api_url,
                            &token,
                            &device_id,
                            &outbox,
                            since_seq,
                        );
                        if matches!(&attempt, Err(msg) if msg.contains("HTTP 401")) {
                            if let Some(rt) = refresh_token.as_deref().filter(|s| !s.is_empty()) {
                                if let Ok(new_tokens) =
                                    refresh_supabase_token(&client, &supabase_url, &anon_key, rt)
                                {
                                    token = new_tokens.access_token.clone();
                                    let _ = evt_tx.send(SyncEvent::TokenRefreshed {
                                        access_token: new_tokens.access_token,
                                        refresh_token: new_tokens.refresh_token,
                                    });
                                    attempt = do_two_way_sync(
                                        &client,
                                        &rust_api_url,
                                        &token,
                                        &device_id,
                                        &outbox,
                                        since_seq,
                                    );
                                }
                            }
                        }
                        match attempt {
                            Ok(ev) => {
                                let _ = evt_tx.send(ev);
                            }
                            Err(err) => {
                                let _ = evt_tx.send(SyncEvent::Error(err));
                            }
                        }
                    }
                    SyncCommand::HydrateFromCloud {
                        supabase_url,
                        anon_key,
                        rust_api_url,
                        access_token,
                        refresh_token,
                    } => {
                        let mut token = access_token;
                        let mut attempt = do_hydrate_from_cloud(&client, &rust_api_url, &token);
                        if matches!(&attempt, Err(msg) if msg.contains("HTTP 401")) {
                            if let Some(rt) = refresh_token.as_deref().filter(|s| !s.is_empty()) {
                                if let Ok(new_tokens) =
                                    refresh_supabase_token(&client, &supabase_url, &anon_key, rt)
                                {
                                    token = new_tokens.access_token.clone();
                                    let _ = evt_tx.send(SyncEvent::TokenRefreshed {
                                        access_token: new_tokens.access_token,
                                        refresh_token: new_tokens.refresh_token,
                                    });
                                    attempt = do_hydrate_from_cloud(&client, &rust_api_url, &token);
                                }
                            }
                        }
                        match attempt {
                            Ok(deltas) => {
                                let imported_count = deltas.len();
                                let _ = evt_tx.send(SyncEvent::Hydrated {
                                    deltas,
                                    imported_count,
                                });
                            }
                            Err(err) => {
                                let _ = evt_tx.send(SyncEvent::Error(err));
                            }
                        }
                    }
                }
            }
        });

        Self {
            tx: cmd_tx,
            rx: evt_rx,
            busy: false,
        }
    }

    pub fn send(&mut self, cmd: SyncCommand) {
        if self.tx.send(cmd).is_ok() {
            self.busy = true;
        }
    }

    pub fn poll(&mut self) -> Vec<SyncEvent> {
        let mut out = Vec::new();
        while let Ok(ev) = self.rx.try_recv() {
            out.push(ev);
        }
        if !out.is_empty() {
            self.busy = false;
        }
        out
    }
}

#[derive(Deserialize)]
struct SupabaseAuthResp {
    access_token: String,
    refresh_token: String,
    user: Option<SupabaseUser>,
}

#[derive(Deserialize)]
struct SupabaseUser {
    email: Option<String>,
}

fn sign_in_supabase(
    client: &Client,
    supabase_url: &str,
    anon_key: &str,
    email: &str,
    password: &str,
) -> Result<AuthTokens, String> {
    let base = supabase_url.trim().trim_end_matches('/');
    if base.is_empty() || anon_key.trim().is_empty() {
        return Err("Missing Supabase URL or Anon Key.".to_string());
    }
    let url = format!("{base}/auth/v1/token?grant_type=password");
    let resp = client
        .post(&url)
        .header("apikey", anon_key.trim())
        .header("Content-Type", "application/json")
        .json(&json!({ "email": email.trim(), "password": password }))
        .send()
        .map_err(|e| format!("Network error: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().unwrap_or_default();
        return Err(format!("Sign-in failed (HTTP {status}): {body}"));
    }

    let parsed: SupabaseAuthResp = resp
        .json()
        .map_err(|e| format!("Invalid Supabase response: {e}"))?;
    Ok(AuthTokens {
        email: parsed
            .user
            .and_then(|u| u.email)
            .unwrap_or_else(|| email.trim().to_string()),
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
    })
}

fn refresh_supabase_token(
    client: &Client,
    supabase_url: &str,
    anon_key: &str,
    refresh_token: &str,
) -> Result<AuthTokens, String> {
    let base = supabase_url.trim().trim_end_matches('/');
    let url = format!("{base}/auth/v1/token?grant_type=refresh_token");
    let resp = client
        .post(&url)
        .header("apikey", anon_key.trim())
        .header("Content-Type", "application/json")
        .json(&json!({ "refresh_token": refresh_token }))
        .send()
        .map_err(|e| format!("Token refresh failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Token refresh HTTP {}", resp.status()));
    }

    let parsed: SupabaseAuthResp = resp
        .json()
        .map_err(|e| format!("Invalid refresh response: {e}"))?;
    Ok(AuthTokens {
        email: parsed.user.and_then(|u| u.email).unwrap_or_default(),
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
    })
}

fn do_two_way_sync(
    client: &Client,
    rust_api_url: &str,
    access_token: &str,
    device_id: &str,
    outbox: &[SyncMutation],
    since_seq: i64,
) -> Result<SyncEvent, String> {
    let base = rust_api_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("Missing kayden-api URL.".to_string());
    }

    let mut acked_ids = Vec::new();
    let mut server_seq = since_seq;
    let mut conflict_count = 0usize;

    if !outbox.is_empty() {
        let req_body = PushRequest {
            device_id: device_id.to_string(),
            mutations: outbox.to_vec(),
        };
        let resp = client
            .post(format!("{base}/api/v1/sync/push"))
            .bearer_auth(access_token)
            .json(&req_body)
            .send()
            .map_err(|e| format!("Push error: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("Push failed: HTTP {}", resp.status()));
        }

        let push: PushResponse = resp
            .json()
            .map_err(|e| format!("Invalid push response: {e}"))?;
        server_seq = push.server_seq.max(server_seq);

        for outcome in push.outcomes {
            match outcome.status {
                kayden_sync_core::PushMutationStatus::Accepted
                | kayden_sync_core::PushMutationStatus::Duplicate
                | kayden_sync_core::PushMutationStatus::Merged => {
                    acked_ids.push(outcome.mutation_id.to_string());
                }
                kayden_sync_core::PushMutationStatus::ConflictCopy => {
                    acked_ids.push(outcome.mutation_id.to_string());
                    conflict_count += 1;
                }
                kayden_sync_core::PushMutationStatus::Rejected => {}
            }
        }
    }

    let pull_url = format!(
        "{base}/api/v1/sync/pull?since_seq={since_seq}&exclude_device={device_id}&limit=200"
    );
    let resp = client
        .get(&pull_url)
        .bearer_auth(access_token)
        .send()
        .map_err(|e| format!("Pull error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Pull failed: HTTP {}", resp.status()));
    }

    let pull: PullResponse = resp
        .json()
        .map_err(|e| format!("Invalid pull response: {e}"))?;
    server_seq = pull.server_seq.max(server_seq);

    Ok(SyncEvent::TwoWayDone {
        acked_ids,
        server_seq,
        deltas: pull.deltas,
        conflict_count,
    })
}

fn fetch_bootstrap_data(
    client: &Client,
    rust_api_url: &str,
    access_token: &str,
    path: &str,
) -> Result<Value, String> {
    let base = rust_api_url.trim().trim_end_matches('/');
    let resp = client
        .get(format!("{base}{path}"))
        .bearer_auth(access_token)
        .send()
        .map_err(|e| format!("Bootstrap {path} error: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Bootstrap {path} failed: HTTP {}", resp.status()));
    }
    let body: Value = resp
        .json()
        .map_err(|e| format!("Invalid JSON from {path}: {e}"))?;
    Ok(body.get("data").cloned().unwrap_or(Value::Null))
}

pub fn array_to_deltas(
    entity_type: SyncEntityType,
    arr: Option<&Value>,
    clock: &mut HlcClock,
    now_ms: u64,
) -> Vec<SyncDeltaEvent> {
    let Some(items) = arr.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut deltas = Vec::with_capacity(items.len());
    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let Some(entity_id) = obj.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let mut fields = Map::new();
        for (k, v) in obj {
            // Keep JSON flat & compact for SQLite entity cache
            fields.insert(k.clone(), v.clone());
        }
        let hlc = clock.tick(now_ms).to_string();
        deltas.push(SyncDeltaEvent {
            seq: 0,
            origin_device_id: "cloud-hydrate".to_string(),
            entity_type,
            entity_id: entity_id.to_string(),
            op: SyncOp::Upsert,
            fields,
            hlc,
            deleted_at: None,
        });
    }
    deltas
}

fn do_hydrate_from_cloud(
    client: &Client,
    rust_api_url: &str,
    access_token: &str,
) -> Result<Vec<SyncDeltaEvent>, String> {
    let mut clock = HlcClock::new("cloud-hydrate", None);
    let now_ms = chrono::Utc::now().timestamp_millis().max(0) as u64;
    let mut deltas = Vec::new();

    if let Ok(tasks_data) = fetch_bootstrap_data(client, rust_api_url, access_token, "/api/v1/bootstrap/tasks") {
        deltas.extend(array_to_deltas(SyncEntityType::Tasks, tasks_data.get("tasks"), &mut clock, now_ms));
        deltas.extend(array_to_deltas(SyncEntityType::Projects, tasks_data.get("projects"), &mut clock, now_ms));
    }
    if let Ok(boards_data) = fetch_bootstrap_data(client, rust_api_url, access_token, "/api/v1/bootstrap/boards") {
        deltas.extend(array_to_deltas(SyncEntityType::Boards, boards_data.get("boards"), &mut clock, now_ms));
        deltas.extend(array_to_deltas(SyncEntityType::Lists, boards_data.get("lists"), &mut clock, now_ms));
        deltas.extend(array_to_deltas(SyncEntityType::Cards, boards_data.get("cards"), &mut clock, now_ms));
    }
    let cal_start = (chrono::Utc::now() - chrono::Duration::days(60)).to_rfc3339();
    let cal_end = (chrono::Utc::now() + chrono::Duration::days(120)).to_rfc3339();
    if let Ok(cal_data) = fetch_bootstrap_data(
        client,
        rust_api_url,
        access_token,
        &format!("/api/v1/bootstrap/calendar?start={}&end={}", cal_start, cal_end),
    ) {
        deltas.extend(array_to_deltas(SyncEntityType::CalendarEvents, cal_data.get("events"), &mut clock, now_ms));
    }
    if let Ok(notes_data) = fetch_bootstrap_data(client, rust_api_url, access_token, "/api/v1/bootstrap/notes") {
        deltas.extend(array_to_deltas(SyncEntityType::Notes, notes_data.get("notes"), &mut clock, now_ms));
        deltas.extend(array_to_deltas(SyncEntityType::Notebooks, notes_data.get("notebooks"), &mut clock, now_ms));
    }
    if let Ok(habits_data) = fetch_bootstrap_data(client, rust_api_url, access_token, "/api/v1/bootstrap/habits") {
        deltas.extend(array_to_deltas(SyncEntityType::Habits, habits_data.get("habits"), &mut clock, now_ms));
        deltas.extend(array_to_deltas(SyncEntityType::HabitLogs, habits_data.get("logs"), &mut clock, now_ms));
    }

    Ok(deltas)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn array_to_deltas_converts_valid_rows_and_skips_missing_id() {
        let mut clock = HlcClock::new("test", None);
        let arr = json!([
            { "id": "t-1", "title": "Buy milk", "status": "todo" },
            { "title": "No id row" }
        ]);
        let deltas = array_to_deltas(SyncEntityType::Tasks, Some(&arr), &mut clock, 1_798_000_000_000);
        assert_eq!(deltas.len(), 1);
        assert_eq!(deltas[0].entity_id, "t-1");
        assert_eq!(deltas[0].fields["title"], json!("Buy milk"));
    }
}
