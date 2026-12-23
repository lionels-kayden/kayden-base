use kayden_sqlite::{LocalConflictRecord, LocalDatabase, LocalDbStatus, LocalEntityRecord};
use kayden_sync_core::{SyncDeltaEvent, SyncEntityType, SyncMutation};
use serde_json::{Map, Value};
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::NewWindowResponse,
    AppHandle, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

struct DesktopState {
    active_app_origin: Arc<Mutex<Option<String>>>,
}

struct OfflineDbState {
    db: Arc<Mutex<LocalDatabase>>,
}

#[tauri::command]
fn local_db_status(state: State<'_, OfflineDbState>) -> Result<LocalDbStatus, String> {
    let guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard.status().map_err(|e| e.to_string())
}

#[tauri::command]
fn local_list_entities(
    state: State<'_, OfflineDbState>,
    entity_type: String,
) -> Result<Vec<LocalEntityRecord>, String> {
    let et = SyncEntityType::parse_name(&entity_type)
        .ok_or_else(|| format!("Unsupported entity type: {entity_type}"))?;
    let guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard.list_entities(et).map_err(|e| e.to_string())
}

#[tauri::command]
fn local_upsert_entity(
    state: State<'_, OfflineDbState>,
    entity_type: String,
    entity_id: String,
    fields: Value,
    base_version: Option<u32>,
) -> Result<LocalEntityRecord, String> {
    let et = SyncEntityType::parse_name(&entity_type)
        .ok_or_else(|| format!("Unsupported entity type: {entity_type}"))?;
    let map: Map<String, Value> = match fields {
        Value::Object(m) => m,
        _ => return Err("fields must be a JSON object.".to_string()),
    };
    let mut guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .upsert_local_entity(et, &entity_id, &map, base_version)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_delete_entity(
    state: State<'_, OfflineDbState>,
    entity_type: String,
    entity_id: String,
) -> Result<(), String> {
    let et = SyncEntityType::parse_name(&entity_type)
        .ok_or_else(|| format!("Unsupported entity type: {entity_type}"))?;
    let mut guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .delete_local_entity(et, &entity_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_pending_outbox(
    state: State<'_, OfflineDbState>,
    limit: Option<usize>,
) -> Result<Vec<SyncMutation>, String> {
    let guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .pending_outbox_batch(limit.unwrap_or(100).clamp(1, 500))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_ack_pushed_mutations(
    state: State<'_, OfflineDbState>,
    mutation_ids: Vec<String>,
    new_server_seq: i64,
) -> Result<(), String> {
    let parsed_ids: Vec<_> = mutation_ids
        .iter()
        .filter_map(|raw| raw.parse().ok())
        .collect();
    let mut guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .acknowledge_pushed_mutations(&parsed_ids, new_server_seq)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_apply_pull_deltas(
    state: State<'_, OfflineDbState>,
    deltas: Vec<SyncDeltaEvent>,
    new_server_seq: i64,
) -> Result<usize, String> {
    let mut guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .apply_pull_deltas(&deltas, new_server_seq)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_list_conflicts(
    state: State<'_, OfflineDbState>,
) -> Result<Vec<LocalConflictRecord>, String> {
    let guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard.list_conflicts().map_err(|e| e.to_string())
}

#[tauri::command]
fn local_record_conflict(
    state: State<'_, OfflineDbState>,
    id: String,
    entity_type: String,
    entity_id: String,
    copy_title: String,
    local_payload: Value,
    server_payload: Value,
) -> Result<LocalConflictRecord, String> {
    let et = SyncEntityType::parse_name(&entity_type)
        .ok_or_else(|| format!("Unsupported entity type: {entity_type}"))?;
    let mut guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .record_local_conflict(&id, et, &entity_id, &copy_title, &local_payload, &server_payload)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn local_resolve_conflict(
    state: State<'_, OfflineDbState>,
    conflict_id: String,
    resolution: String,
) -> Result<bool, String> {
    let mut guard = state
        .db
        .lock()
        .map_err(|_| "Offline SQLite lock poisoned.".to_string())?;
    guard
        .resolve_conflict(&conflict_id, &resolution)
        .map_err(|e| e.to_string())
}

fn canonical_origin(url: &Url) -> Option<String> {
    let scheme = url.scheme();
    let host = url.host_str()?;
    match url.port() {
        Some(port) => Some(format!("{scheme}://{host}:{port}")),
        None => Some(format!("{scheme}://{host}")),
    }
}

fn launcher_index_url(query: Option<&str>) -> Option<Url> {
    #[cfg(target_os = "windows")]
    let base = "http://tauri.localhost/index.html";
    #[cfg(not(target_os = "windows"))]
    let base = "tauri://localhost/index.html";

    match query {
        Some(q) if !q.is_empty() => Url::parse(&format!("{base}?{q}")).ok(),
        _ => Url::parse(base).ok(),
    }
}

fn is_local_launcher_url(url: &Url) -> bool {
    (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
}

fn is_local_dev_host(host: &str) -> bool {
    matches!(host, "localhost" | "127.0.0.1")
}

fn is_allowed_app_url(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    if host.eq_ignore_ascii_case("tauri.localhost") {
        return false;
    }
    match url.scheme() {
        "https" => !host.is_empty(),
        "http" => is_local_dev_host(host),
        _ => false,
    }
}

fn is_trusted_oauth_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    h == "accounts.google.com"
        || h == "oauth2.googleapis.com"
        || h == "consent.google.com"
        || h == "myaccount.google.com"
        || h.ends_with(".supabase.co")
        || h.ends_with(".supabase.in")
        || h.ends_with(".googleusercontent.com")
}

fn is_trusted_embed_url(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let h = host.to_ascii_lowercase();
    ((h == "www.youtube.com" || h == "youtube.com" || h == "www.youtube-nocookie.com")
        && url.path().starts_with("/embed/"))
        || (h == "w.soundcloud.com" && url.path().starts_with("/player"))
}

fn is_same_origin_url(url: &Url, origin: &str) -> bool {
    let Ok(allowed) = Url::parse(origin) else {
        return false;
    };
    allowed.host_str() == url.host_str()
        && allowed.scheme() == url.scheme()
        && allowed.port_or_known_default() == url.port_or_known_default()
}

fn is_active_workspace_url(url: &Url, active_origin: Option<&str>) -> bool {
    if url.scheme() == "http" && url.host_str().map(is_local_dev_host).unwrap_or(false) {
        return true;
    }
    if let Some(origin) = active_origin {
        return is_same_origin_url(url, origin);
    }
    false
}

fn restore_and_focus_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn trigger_quick_capture(app: &AppHandle) {
    restore_and_focus_main(app);
    let state = app.state::<DesktopState>();
    let active_origin = state
        .active_app_origin
        .lock()
        .ok()
        .and_then(|g| g.clone());

    if let Some(win) = app.get_webview_window("main") {
        if let Ok(current) = win.url() {
            if is_active_workspace_url(&current, active_origin.as_deref()) {
                let _ = win.eval(
                    "window.dispatchEvent(new CustomEvent('workspace:open-quick-capture'));",
                );
            }
        }
    }
}

fn navigate_app_path(app: &AppHandle, state: &DesktopState, path: &str) {
    restore_and_focus_main(app);
    let safe_path = if path.starts_with('/') { path } else { "/dashboard" };
    let origin_opt = state
        .active_app_origin
        .lock()
        .ok()
        .and_then(|guard| guard.clone());

    if let Some(origin) = origin_opt {
        if let Ok(target) = Url::parse(&format!("{origin}{safe_path}")) {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.navigate(target);
            }
        }
    } else if let Some(win) = app.get_webview_window("main") {
        if let Ok(current) = win.url() {
            if !is_local_launcher_url(&current) {
                if let Some(origin) = canonical_origin(&current) {
                    if let Ok(target) = Url::parse(&format!("{origin}{safe_path}")) {
                        let _ = win.navigate(target);
                    }
                }
            }
        }
    }
}

#[tauri::command]
fn connect_workspace_url(
    webview: WebviewWindow,
    state: State<'_, DesktopState>,
    url: String,
) -> Result<String, String> {
    let caller_url = webview
        .url()
        .map_err(|_| "Không thể xác định nguồn trang hiện tại.".to_string())?;
    if !is_local_launcher_url(&caller_url) {
        return Err("Lệnh cấu hình chỉ được phép gọi từ màn hình khởi chạy cục bộ.".to_string());
    }

    let trimmed = url.trim().trim_end_matches('/');
    let parsed = Url::parse(trimmed).map_err(|_| "Địa chỉ URL không hợp lệ.".to_string())?;
    if !is_allowed_app_url(&parsed) {
        return Err(
            "Chỉ chấp nhận HTTPS cho máy chủ từ xa hoặc http://localhost cho máy cục bộ."
                .to_string(),
        );
    }

    let origin = canonical_origin(&parsed)
        .ok_or_else(|| "Không thể xác định origin máy chủ.".to_string())?;

    if let Ok(mut guard) = state.active_app_origin.lock() {
        *guard = Some(origin.clone());
    }

    let target = Url::parse(&format!("{origin}/dashboard"))
        .map_err(|_| "Không thể tạo URL đích /dashboard.".to_string())?;

    webview
        .navigate(target)
        .map_err(|e| format!("Không thể chuyển hướng WebView: {e}"))?;

    Ok(origin)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let baked_url = option_env!("WORKSPACE_DESKTOP_URL")
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| {
            !s.is_empty()
                && Url::parse(s)
                    .map(|u| is_allowed_app_url(&u))
                    .unwrap_or(false)
        });

    let initial_origin = if let Some(ref url_str) = baked_url {
        Url::parse(url_str).ok().and_then(|u| canonical_origin(&u))
    } else if cfg!(debug_assertions) {
        Some("http://localhost:3000".to_string())
    } else {
        None
    };

    let active_app_origin = Arc::new(Mutex::new(initial_origin));
    let baked_json = serde_json::to_string(&baked_url).unwrap_or_else(|_| "null".to_string());
    let init_script = format!(
        "window.__WORKSPACE_DESKTOP__ = Object.freeze({{ platform: 'windows', version: '{}', runtime: 'tauri-v2', bakedUrl: {} }});",
        env!("CARGO_PKG_VERSION"),
        baked_json
    );

    let desktop_state = DesktopState {
        active_app_origin: Arc::clone(&active_app_origin),
    };

    let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);

    tauri::Builder::default()
        .manage(desktop_state)
        .invoke_handler(tauri::generate_handler![
            connect_workspace_url,
            local_db_status,
            local_list_entities,
            local_upsert_entity,
            local_delete_entity,
            local_pending_outbox,
            local_ack_pushed_mutations,
            local_apply_pull_deltas,
            local_list_conflicts,
            local_record_conflict,
            local_resolve_conflict
        ])
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            restore_and_focus_main(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        trigger_quick_capture(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            // Initialize Local-First SQLite WAL database in OS AppData directory
            let local_db = match app.path().app_data_dir() {
                Ok(dir) => {
                    let _ = std::fs::create_dir_all(&dir);
                    let db_path = dir.join("kayden-base-offline.db");
                    LocalDatabase::open(&db_path, None)
                        .or_else(|_| LocalDatabase::open_in_memory(None))
                }
                Err(_) => LocalDatabase::open_in_memory(None),
            }
            .expect("Failed to initialize Kayden Base offline SQLite database");
            app.manage(OfflineDbState {
                db: Arc::new(Mutex::new(local_db)),
            });

            let nav_origin_ref = Arc::clone(&active_app_origin);
            let nav_app_handle = app.handle().clone();

            let new_win_origin_ref = Arc::clone(&active_app_origin);
            let new_win_app_handle = app.handle().clone();

            let main_window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Kayden Base")
                .inner_size(1366.0, 840.0)
                .min_inner_size(960.0, 640.0)
                .center()
                .resizable(true)
                .initialization_script(&init_script)
                .on_navigation(move |target_url| {
                    if is_local_launcher_url(target_url) {
                        return true;
                    }

                    let scheme = target_url.scheme();
                    if scheme != "https" && scheme != "http" {
                        return false;
                    }

                    let Some(host) = target_url.host_str() else {
                        return false;
                    };

                    if scheme == "http" && is_local_dev_host(host) {
                        return true;
                    }

                    if let Ok(guard) = nav_origin_ref.lock() {
                        if let Some(ref origin) = *guard {
                            if is_same_origin_url(target_url, origin) {
                                return true;
                            }
                        }
                    }

                    if scheme == "https" && is_trusted_oauth_host(host) {
                        return true;
                    }

                    if is_trusted_embed_url(target_url) {
                        return true;
                    }

                    let _ = nav_app_handle
                        .opener()
                        .open_url(target_url.as_str(), None::<&str>);
                    false
                })
                .on_new_window(move |target_url, _features| {
                    let scheme = target_url.scheme();
                    if scheme != "https" && scheme != "http" {
                        return NewWindowResponse::Deny;
                    }

                    let active_origin = new_win_origin_ref.lock().ok().and_then(|g| g.clone());
                    if is_active_workspace_url(&target_url, active_origin.as_deref()) {
                        if let Some(win) = new_win_app_handle.get_webview_window("main") {
                            let _ = win.navigate(target_url);
                        }
                        return NewWindowResponse::Deny;
                    }

                    let _ = new_win_app_handle
                        .opener()
                        .open_url(target_url.as_str(), None::<&str>);
                    NewWindowResponse::Deny
                })
                .build()?;

            // Close button minimizes to Windows System Tray instead of quitting background Pomodoro/Sync
            let win_for_close = main_window.clone();
            main_window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = win_for_close.hide();
                }
            });

            // Build Windows System Tray Menu
            let open_item = MenuItem::with_id(app, "open", "Mở Kayden Base", true, None::<&str>)?;
            let quick_item = MenuItem::with_id(
                app,
                "quick_capture",
                "Tạo nhanh (Ctrl+Shift+Space)",
                true,
                None::<&str>,
            )?;
            let sep_nav = PredefinedMenuItem::separator(app)?;
            let dash_item =
                MenuItem::with_id(app, "dashboard", "Dashboard", true, None::<&str>)?;
            let tasks_item =
                MenuItem::with_id(app, "tasks", "Công việc", true, None::<&str>)?;
            let cal_item = MenuItem::with_id(
                app,
                "calendar",
                "Lịch & Time-Blocking",
                true,
                None::<&str>,
            )?;
            let notes_item = MenuItem::with_id(
                app,
                "notes",
                "Ghi chú Second Brain",
                true,
                None::<&str>,
            )?;
            let finance_item =
                MenuItem::with_id(app, "finance", "Tài chính", true, None::<&str>)?;
            let focus_item =
                MenuItem::with_id(app, "focus", "Mở Focus Studio", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let reload_item = MenuItem::with_id(app, "reload", "Tải lại trang", true, None::<&str>)?;
            let server_item =
                MenuItem::with_id(app, "change_server", "Đổi địa chỉ Server...", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Thoát hẳn", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[
                    &open_item,
                    &quick_item,
                    &sep_nav,
                    &dash_item,
                    &tasks_item,
                    &cal_item,
                    &notes_item,
                    &finance_item,
                    &focus_item,
                    &sep1,
                    &reload_item,
                    &server_item,
                    &sep2,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::with_id("workspace-tray")
                .menu(&tray_menu)
                .tooltip("Kayden Base")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    let state = app.state::<DesktopState>();
                    match event.id.as_ref() {
                        "open" => restore_and_focus_main(app),
                        "quick_capture" => trigger_quick_capture(app),
                        "dashboard" => navigate_app_path(app, &state, "/dashboard"),
                        "tasks" => navigate_app_path(app, &state, "/tasks"),
                        "calendar" => navigate_app_path(app, &state, "/calendar"),
                        "notes" => navigate_app_path(app, &state, "/notes"),
                        "finance" => navigate_app_path(app, &state, "/finance"),
                        "focus" => navigate_app_path(app, &state, "/pomodoro"),
                        "reload" => {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.eval("window.location.reload();");
                            }
                        }
                        "change_server" => {
                            restore_and_focus_main(app);
                            if let Ok(mut guard) = state.active_app_origin.lock() {
                                *guard = None;
                            }
                            if let Some(win) = app.get_webview_window("main") {
                                if let Some(launcher) = launcher_index_url(Some("reset=1")) {
                                    let _ = win.navigate(launcher);
                                }
                            }
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        restore_and_focus_main(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;

            if let Err(err) = app.global_shortcut().register(shortcut) {
                eprintln!("[WorkspaceOS] Could not register Ctrl+Shift+Space shortcut: {err}");
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Failed to start Kayden Base Desktop application");
}
