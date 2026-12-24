use crate::audio::NativeAudioEngine;
use crate::i18n::Strings;
use crate::state::{
    create_task, reload_cache, NavTab, PomodoroState, WorkspaceCache,
};
use crate::storage::{load_prefs, open_local_db, save_prefs, DesktopPrefs};
use crate::sync_client::{SyncCommand, SyncEvent, SyncWorker};
use crate::theme::{apply_theme, badge, setup_vietnamese_fonts, soft_frame, Palette};
use crate::views;
use chrono::{Datelike, Local};
use egui::{Color32, CornerRadius, Key, Margin, Modifiers, Stroke};
use kayden_sqlite::LocalDatabase;
use std::collections::HashSet;
use std::path::PathBuf;
use std::time::{Duration, Instant};

pub struct KaydenApp {
    pub prefs: DesktopPrefs,
    pub db: LocalDatabase,
    pub db_path: PathBuf,
    pub cache: WorkspaceCache,
    pub audio: NativeAudioEngine,
    pub sync_worker: SyncWorker,
    pub active_tab: NavTab,
    pub pomodoro: PomodoroState,
    last_frame: Instant,
    last_sync_poll: Instant,

    // Shell modals
    pub show_cmd_palette: bool,
    pub cmd_query: String,
    pub show_quick_capture: bool,
    pub quick_capture_title: String,
    pub quick_capture_priority: String,

    // Dashboard
    pub quick_dash_task: String,

    // Tasks
    pub task_new_title: String,
    pub task_new_priority: String,
    pub task_new_due: String,
    pub task_search: String,
    pub task_filter: String,

    // Boards
    pub selected_project_id: String,
    pub board_new_project: String,
    pub board_new_card: String,

    // Calendar
    pub cal_year: i32,
    pub cal_month: u32,
    pub cal_selected_date: String,
    pub cal_new_title: String,
    pub cal_new_start: String,
    pub cal_new_end: String,
    pub cal_new_desc: String,

    // Notes
    pub note_search: String,
    pub selected_note_id: Option<String>,
    pub note_edit_title: String,
    pub note_edit_content: String,
    pub note_edit_pinned: bool,
    pub note_edit_version: u32,

    // Habits
    pub habit_new_name: String,

    // Finance & Vault PIN gate (locked by default every launch)
    pub security_unlocked: bool,
    pub pin_input: String,
    pub pin_confirm: String,
    pub pin_error: Option<String>,

    // Finance
    pub fin_new_wallet: String,
    pub fin_selected_wallet: String,
    pub fin_tx_type: String,
    pub fin_amount: String,
    pub fin_category: String,
    pub fin_desc: String,

    // Vault
    pub vault_search: String,
    pub vault_new_title: String,
    pub vault_new_user: String,
    pub vault_new_secret: String,
    pub vault_revealed_ids: HashSet<String>,
    pub vault_copied_id: Option<String>,

    // Settings / Sync
    pub login_email: String,
    pub login_password: String,
    pub sync_message: Option<String>,
    pub settings_new_pin: String,
    pub settings_pin_msg: Option<String>,
}

impl KaydenApp {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        setup_vietnamese_fonts(&cc.egui_ctx);
        let prefs = load_prefs();
        let _ = apply_theme(&cc.egui_ctx, prefs.theme);
        let (db, db_path) = open_local_db();
        let cache = reload_cache(&db);
        let today = Local::now().date_naive();
        let active_tab = NavTab::from_key(&prefs.last_tab);
        let focus_mins = prefs.pomodoro_focus_mins;
        let selected_project_id = cache
            .projects
            .first()
            .map(|p| p.id.clone())
            .unwrap_or_else(|| "default".to_string());
        let fin_selected_wallet = cache
            .wallets
            .first()
            .map(|w| w.id.clone())
            .unwrap_or_else(|| "default".to_string());
        let login_email = prefs.user_email.clone().unwrap_or_default();

        Self {
            prefs,
            db,
            db_path,
            cache,
            audio: NativeAudioEngine::new(),
            sync_worker: SyncWorker::spawn(),
            active_tab,
            pomodoro: PomodoroState::new(focus_mins),
            last_frame: Instant::now(),
            last_sync_poll: Instant::now(),

            show_cmd_palette: false,
            cmd_query: String::new(),
            show_quick_capture: false,
            quick_capture_title: String::new(),
            quick_capture_priority: "medium".to_string(),

            quick_dash_task: String::new(),

            task_new_title: String::new(),
            task_new_priority: "medium".to_string(),
            task_new_due: today.format("%Y-%m-%d").to_string(),
            task_search: String::new(),
            task_filter: "all".to_string(),

            selected_project_id,
            board_new_project: String::new(),
            board_new_card: String::new(),

            cal_year: today.year(),
            cal_month: today.month(),
            cal_selected_date: today.format("%Y-%m-%d").to_string(),
            cal_new_title: String::new(),
            cal_new_start: "09:00".to_string(),
            cal_new_end: "10:00".to_string(),
            cal_new_desc: String::new(),

            note_search: String::new(),
            selected_note_id: None,
            note_edit_title: String::new(),
            note_edit_content: String::new(),
            note_edit_pinned: false,
            note_edit_version: 1,

            habit_new_name: String::new(),

            security_unlocked: false,
            pin_input: String::new(),
            pin_confirm: String::new(),
            pin_error: None,

            fin_new_wallet: String::new(),
            fin_selected_wallet,
            fin_tx_type: "expense".to_string(),
            fin_amount: String::new(),
            fin_category: String::new(),
            fin_desc: String::new(),

            vault_search: String::new(),
            vault_new_title: String::new(),
            vault_new_user: String::new(),
            vault_new_secret: String::new(),
            vault_revealed_ids: HashSet::new(),
            vault_copied_id: None,

            login_email,
            login_password: String::new(),
            sync_message: None,
            settings_new_pin: String::new(),
            settings_pin_msg: None,
        }
    }

    pub fn refresh_cache(&mut self) {
        self.cache = reload_cache(&self.db);
    }

    pub fn switch_tab(&mut self, tab: NavTab) {
        self.active_tab = tab;
        self.prefs.last_tab = tab.as_key().to_string();
        save_prefs(&self.prefs);
    }

    pub fn select_note(&mut self, id: &str) {
        if let Some(n) = self.cache.notes.iter().find(|n| n.id == id) {
            self.selected_note_id = Some(n.id.clone());
            self.note_edit_title = n.title.clone();
            self.note_edit_content = n.content.clone();
            self.note_edit_pinned = n.is_pinned;
            self.note_edit_version = n.version;
        }
    }

    pub fn trigger_sign_in(&mut self) {
        self.sync_message = Some("Signing in...".to_string());
        self.sync_worker.send(SyncCommand::SignIn {
            supabase_url: self.prefs.supabase_url.clone(),
            anon_key: self.prefs.supabase_anon_key.clone(),
            email: self.login_email.clone(),
            password: self.login_password.clone(),
        });
    }

    pub fn trigger_two_way_sync(&mut self) {
        let Some(token) = self.prefs.access_token.clone() else {
            return;
        };
        let Some(status) = self.cache.status.clone() else {
            return;
        };
        let outbox = self.db.pending_outbox_batch(100).unwrap_or_default();
        self.sync_worker.send(SyncCommand::SyncTwoWay {
            supabase_url: self.prefs.supabase_url.clone(),
            anon_key: self.prefs.supabase_anon_key.clone(),
            rust_api_url: self.prefs.rust_api_url.clone(),
            access_token: token,
            refresh_token: self.prefs.refresh_token.clone(),
            device_id: status.device_id,
            outbox,
            since_seq: status.last_server_seq,
        });
    }

    pub fn trigger_hydrate_cloud(&mut self) {
        let Some(token) = self.prefs.access_token.clone() else {
            return;
        };
        self.sync_message = Some("Hydrating from Cloud...".to_string());
        self.sync_worker.send(SyncCommand::HydrateFromCloud {
            supabase_url: self.prefs.supabase_url.clone(),
            anon_key: self.prefs.supabase_anon_key.clone(),
            rust_api_url: self.prefs.rust_api_url.clone(),
            access_token: token,
            refresh_token: self.prefs.refresh_token.clone(),
        });
    }

    fn process_sync_events(&mut self) {
        for ev in self.sync_worker.poll() {
            match ev {
                SyncEvent::SignedIn(tokens) => {
                    self.prefs.user_email = Some(tokens.email);
                    self.prefs.access_token = Some(tokens.access_token);
                    self.prefs.refresh_token = Some(tokens.refresh_token);
                    self.login_password.clear();
                    save_prefs(&self.prefs);
                    self.sync_message = Some("Signed in successfully.".to_string());
                    self.trigger_hydrate_cloud();
                }
                SyncEvent::TokenRefreshed {
                    access_token,
                    refresh_token,
                } => {
                    self.prefs.access_token = Some(access_token);
                    self.prefs.refresh_token = Some(refresh_token);
                    save_prefs(&self.prefs);
                }
                SyncEvent::TwoWayDone {
                    acked_ids,
                    server_seq,
                    deltas,
                    conflict_count,
                } => {
                    if !acked_ids.is_empty() {
                        let parsed: Vec<_> =
                            acked_ids.iter().filter_map(|s| s.parse().ok()).collect();
                        let _ = self.db.acknowledge_pushed_mutations(&parsed, server_seq);
                    }
                    let applied = if !deltas.is_empty() {
                        self.db.apply_pull_deltas(&deltas, server_seq).unwrap_or(0)
                    } else {
                        0
                    };
                    self.refresh_cache();
                    self.sync_message = Some(format!(
                        "Synced OK • pushed {} • pulled {applied} • conflicts {conflict_count}",
                        acked_ids.len()
                    ));
                }
                SyncEvent::Hydrated {
                    deltas,
                    imported_count,
                } => {
                    let current_seq = self
                        .cache
                        .status
                        .as_ref()
                        .map(|s| s.last_server_seq)
                        .unwrap_or(0);
                    let _ = self.db.apply_pull_deltas(&deltas, current_seq);
                    self.refresh_cache();
                    self.sync_message = Some(format!("Imported {imported_count} records into SQLite."));
                }
                SyncEvent::Error(err) => {
                    self.sync_message = Some(format!("Sync error: {err}"));
                }
            }
        }
    }

    fn tab_label(tab: NavTab, s: &Strings) -> &'static str {
        match tab {
            NavTab::Dashboard => s.nav_dashboard(),
            NavTab::Tasks => s.nav_tasks(),
            NavTab::Boards => s.nav_boards(),
            NavTab::Calendar => s.nav_calendar(),
            NavTab::Pomodoro => s.nav_pomodoro(),
            NavTab::Notes => s.nav_notes(),
            NavTab::Habits => s.nav_habits(),
            NavTab::Finance => s.nav_finance(),
            NavTab::Vault => s.nav_vault(),
            NavTab::Settings => s.nav_settings(),
        }
    }

    fn tab_icon(tab: NavTab) -> &'static str {
        match tab {
            NavTab::Dashboard => "⊞",
            NavTab::Tasks => "☑",
            NavTab::Boards => "▦",
            NavTab::Calendar => "📅",
            NavTab::Pomodoro => "⏱",
            NavTab::Notes => "✎",
            NavTab::Habits => "🔥",
            NavTab::Finance => "💰",
            NavTab::Vault => "🔒",
            NavTab::Settings => "⚙",
        }
    }

    fn render_sidebar(&mut self, ctx: &egui::Context, p: &Palette, s: &Strings) {
        let collapsed = self.prefs.sidebar_collapsed;
        let width = if collapsed { 64.0 } else { 232.0 };

        egui::SidePanel::left("kayden_sidebar")
            .resizable(false)
            .exact_width(width)
            .frame(
                egui::Frame::new()
                    .fill(p.bg_sidebar)
                    .stroke(Stroke::new(1.0_f32, p.border))
                    .inner_margin(Margin::same(10)),
            )
            .show(ctx, |ui| {
                // Brand header
                ui.horizontal(|ui| {
                    egui::Frame::new()
                        .fill(p.primary)
                        .corner_radius(CornerRadius::same(8))
                        .inner_margin(Margin::symmetric(8, 5))
                        .show(ui, |ui| {
                            ui.label(
                                egui::RichText::new("JK")
                                    .color(Color32::WHITE)
                                    .strong()
                                    .size(14.0),
                            );
                        });
                    if !collapsed {
                        ui.vertical(|ui| {
                            ui.label(
                                egui::RichText::new("Kayden Base")
                                    .strong()
                                    .size(14.5)
                                    .color(p.text_primary),
                            );
                            ui.label(
                                egui::RichText::new("Native Rust")
                                    .size(10.5)
                                    .color(p.text_muted),
                            );
                        });
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let toggle_lbl = if collapsed { "»" } else { "«" };
                        let tip = if collapsed {
                            s.expand_sidebar()
                        } else {
                            s.collapse_sidebar()
                        };
                        if ui.small_button(toggle_lbl).on_hover_text(tip).clicked() {
                            self.prefs.sidebar_collapsed = !self.prefs.sidebar_collapsed;
                            save_prefs(&self.prefs);
                        }
                    });
                });

                ui.add_space(10.0);

                if !collapsed {
                    ui.horizontal(|ui| {
                        if ui
                            .add_sized([ui.available_width() - 38.0, 30.0], egui::Button::new("⌘  Ctrl+K"))
                            .clicked()
                        {
                            self.show_cmd_palette = true;
                        }
                        if ui
                            .add_sized(
                                [32.0, 30.0],
                                egui::Button::new(egui::RichText::new("+").color(Color32::WHITE).strong())
                                    .fill(p.primary),
                            )
                            .on_hover_text(s.quick_capture())
                            .clicked()
                        {
                            self.show_quick_capture = true;
                        }
                    });
                    ui.add_space(8.0);
                }

                egui::ScrollArea::vertical().show(ui, |ui| {
                    let groups: [(&str, &[NavTab]); 3] = [
                        (
                            s.group_workspace(),
                            &[
                                NavTab::Dashboard,
                                NavTab::Tasks,
                                NavTab::Boards,
                                NavTab::Calendar,
                                NavTab::Pomodoro,
                            ],
                        ),
                        (
                            s.group_personal(),
                            &[NavTab::Notes, NavTab::Habits, NavTab::Finance, NavTab::Vault],
                        ),
                        (s.group_system(), &[NavTab::Settings]),
                    ];

                    for (group_title, tabs) in groups {
                        if !collapsed {
                            ui.add_space(6.0);
                            ui.label(
                                egui::RichText::new(group_title)
                                    .size(10.0)
                                    .strong()
                                    .color(p.text_muted),
                            );
                        }
                        for &tab in tabs {
                            let active = self.active_tab == tab;
                            let icon = Self::tab_icon(tab);
                            let text = if collapsed {
                                icon.to_string()
                            } else {
                                format!("{icon}   {}", Self::tab_label(tab, s))
                            };
                            let fill = if active { p.primary } else { Color32::TRANSPARENT };
                            let fg = if active { Color32::WHITE } else { p.text_primary };
                            let btn = egui::Button::new(egui::RichText::new(text).color(fg).size(13.0))
                                .fill(fill)
                                .stroke(Stroke::NONE)
                                .corner_radius(CornerRadius::same(8))
                                .min_size(egui::vec2(ui.available_width(), 32.0));
                            let resp = ui.add(btn);
                            let resp = if collapsed {
                                resp.on_hover_text(Self::tab_label(tab, s))
                            } else {
                                resp
                            };
                            if resp.clicked() {
                                self.switch_tab(tab);
                            }
                        }
                    }
                });

                // Bottom footer: cross-tab Pomodoro / Audio dock + Sync + toggles
                ui.with_layout(egui::Layout::bottom_up(egui::Align::Min), |ui| {
                    ui.horizontal(|ui| {
                        if ui.small_button(self.prefs.locale.code()).clicked() {
                            self.prefs.locale = self.prefs.locale.toggle();
                            save_prefs(&self.prefs);
                        }
                        let theme_lbl = if p.is_dark { "☀" } else { "🌙" };
                        if ui.small_button(theme_lbl).clicked() {
                            self.prefs.theme = self.prefs.theme.toggle();
                            save_prefs(&self.prefs);
                        }
                        if !collapsed && self.prefs.access_token.is_some() {
                            let sync_lbl = if self.sync_worker.busy {
                                s.syncing()
                            } else {
                                s.sync_now()
                            };
                            if ui.small_button(sync_lbl).clicked() && !self.sync_worker.busy {
                                self.trigger_two_way_sync();
                            }
                        }
                    });

                    if !collapsed {
                        let pending = self
                            .cache
                            .status
                            .as_ref()
                            .map(|st| st.pending_outbox_count)
                            .unwrap_or(0);
                        ui.horizontal(|ui| {
                            if self.prefs.access_token.is_some() {
                                badge(ui, &format!("{} {pending}", s.pending_prefix()), if pending > 0 { p.warning } else { p.success });
                            } else {
                                badge(ui, s.local_only(), p.text_muted);
                            }
                        });
                    }

                    if !collapsed && (self.pomodoro.running || self.audio.is_anything_playing()) {
                        soft_frame(p).show(ui, |ui| {
                            ui.horizontal(|ui| {
                                ui.label(
                                    egui::RichText::new(format!("⏱ {}", self.pomodoro.formatted_clock()))
                                        .strong()
                                        .size(12.5)
                                        .color(p.accent_purple),
                                );
                                if ui
                                    .small_button(if self.pomodoro.running { "⏸" } else { "▶" })
                                    .clicked()
                                {
                                    self.pomodoro.running = !self.pomodoro.running;
                                }
                                if self.audio.is_anything_playing()
                                    && ui.small_button(if self.audio.muted { "🔇" } else { "🔊" }).clicked()
                                {
                                    self.audio.toggle_mute();
                                }
                            });
                        });
                    }
                });
            });
    }

    fn render_modals(&mut self, ctx: &egui::Context, p: &Palette, s: &Strings) {
        if self.show_cmd_palette {
            egui::Window::new(s.quick_search())
                .collapsible(false)
                .resizable(false)
                .anchor(egui::Align2::CENTER_TOP, egui::vec2(0.0, 90.0))
                .fixed_size(egui::vec2(420.0, 320.0))
                .show(ctx, |ui| {
                    let resp = ui.add(
                        egui::TextEdit::singleline(&mut self.cmd_query)
                            .hint_text(s.search())
                            .desired_width(ui.available_width()),
                    );
                    resp.request_focus();
                    let q = self.cmd_query.trim().to_lowercase();
                    ui.separator();
                    egui::ScrollArea::vertical().show(ui, |ui| {
                        for tab in NavTab::ALL {
                            let label = Self::tab_label(tab, s);
                            if q.is_empty() || label.to_lowercase().contains(&q) {
                                if ui
                                    .selectable_label(false, format!("{}  {label}", Self::tab_icon(tab)))
                                    .clicked()
                                {
                                    self.switch_tab(tab);
                                    self.show_cmd_palette = false;
                                    self.cmd_query.clear();
                                }
                            }
                        }
                    });
                    ui.separator();
                    if ui.button(s.close()).clicked() || ctx.input(|i| i.key_pressed(Key::Escape)) {
                        self.show_cmd_palette = false;
                        self.cmd_query.clear();
                    }
                });
        }

        if self.show_quick_capture {
            egui::Window::new(s.quick_capture())
                .collapsible(false)
                .resizable(false)
                .anchor(egui::Align2::CENTER_CENTER, egui::vec2(0.0, 0.0))
                .fixed_size(egui::vec2(400.0, 150.0))
                .show(ctx, |ui| {
                    ui.add(
                        egui::TextEdit::singleline(&mut self.quick_capture_title)
                            .hint_text(s.task_title_placeholder())
                            .desired_width(ui.available_width()),
                    );
                    ui.horizontal(|ui| {
                        egui::ComboBox::from_id_salt("qc_prio")
                            .selected_text(&self.quick_capture_priority)
                            .show_ui(ui, |ui| {
                                ui.selectable_value(&mut self.quick_capture_priority, "urgent".into(), s.priority_urgent());
                                ui.selectable_value(&mut self.quick_capture_priority, "high".into(), s.priority_high());
                                ui.selectable_value(&mut self.quick_capture_priority, "medium".into(), s.priority_medium());
                                ui.selectable_value(&mut self.quick_capture_priority, "low".into(), s.priority_low());
                            });
                        if ui.button(s.save()).clicked()
                            && !self.quick_capture_title.trim().is_empty()
                        {
                            let today = Local::now().format("%Y-%m-%d").to_string();
                            create_task(
                                &mut self.db,
                                &self.quick_capture_title,
                                &self.quick_capture_priority,
                                &today,
                            );
                            self.quick_capture_title.clear();
                            self.show_quick_capture = false;
                            self.refresh_cache();
                        }
                        if ui.button(s.cancel()).clicked()
                            || ctx.input(|i| i.key_pressed(Key::Escape))
                        {
                            self.show_quick_capture = false;
                        }
                    });
                    let _ = p;
                });
        }
    }
}

impl eframe::App for KaydenApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        let now = Instant::now();
        let dt = now.duration_since(self.last_frame).as_secs_f64().min(0.25);
        self.last_frame = now;

        // Tick Pomodoro & audio auto-next
        let completed = self.pomodoro.tick(dt);
        if completed && self.prefs.auto_pause_audio_on_break {
            self.audio.pause_all();
        }
        if self.pomodoro.mode.is_break()
            && self.pomodoro.running
            && self.prefs.auto_pause_audio_on_break
            && !self.pomodoro.last_auto_paused
        {
            self.audio.pause_all();
            self.pomodoro.last_auto_paused = true;
        } else if !self.pomodoro.mode.is_break() {
            self.pomodoro.last_auto_paused = false;
        }
        self.audio.tick(&self.prefs.local_audio_tracks);

        // Background sync polling (every 45s if signed in)
        self.process_sync_events();
        if self.prefs.access_token.is_some()
            && !self.sync_worker.busy
            && now.duration_since(self.last_sync_poll) >= Duration::from_secs(45)
        {
            self.last_sync_poll = now;
            self.trigger_two_way_sync();
        }

        // Global window shortcuts
        if ctx.input_mut(|i| i.consume_key(Modifiers::CTRL, Key::K)) {
            self.show_cmd_palette = !self.show_cmd_palette;
        }
        if ctx.input_mut(|i| i.consume_key(Modifiers::CTRL, Key::N)) {
            self.show_quick_capture = !self.show_quick_capture;
        }

        // Keep repainting smoothly when timer or audio is active
        if self.pomodoro.running || self.audio.is_anything_playing() || self.sync_worker.busy {
            ctx.request_repaint_after(Duration::from_millis(200));
        }

        let p = apply_theme(ctx, self.prefs.theme);
        let s = Strings::new(self.prefs.locale);

        self.render_sidebar(ctx, &p, &s);

        egui::CentralPanel::default()
            .frame(
                egui::Frame::new()
                    .fill(p.bg_canvas)
                    .inner_margin(Margin::same(18)),
            )
            .show(ctx, |ui| match self.active_tab {
                NavTab::Dashboard => views::dashboard::show(self, ui, &p, &s),
                NavTab::Tasks => views::tasks::show(self, ui, &p, &s),
                NavTab::Boards => views::boards::show(self, ui, &p, &s),
                NavTab::Calendar => views::calendar::show(self, ui, &p, &s),
                NavTab::Pomodoro => views::pomodoro::show(self, ui, &p, &s),
                NavTab::Notes => views::notes::show(self, ui, &p, &s),
                NavTab::Habits => views::habits::show(self, ui, &p, &s),
                NavTab::Finance => views::finance::show(self, ui, &p, &s),
                NavTab::Vault => views::vault::show(self, ui, &p, &s),
                NavTab::Settings => views::settings::show(self, ui, &p, &s),
            });

        self.render_modals(ctx, &p, &s);
    }
}
