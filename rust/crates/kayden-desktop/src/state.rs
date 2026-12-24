use chrono::{Datelike, Duration, Local, NaiveDate, Utc};
use kayden_sqlite::{LocalConflictRecord, LocalDatabase, LocalDbStatus, LocalEntityRecord};
use kayden_sync_core::{fractional_between, SyncEntityType};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum NavTab {
    #[default]
    Dashboard,
    Tasks,
    Boards,
    Calendar,
    Pomodoro,
    Notes,
    Habits,
    Finance,
    Vault,
    Settings,
}

impl NavTab {
    pub fn as_key(self) -> &'static str {
        match self {
            Self::Dashboard => "dashboard",
            Self::Tasks => "tasks",
            Self::Boards => "boards",
            Self::Calendar => "calendar",
            Self::Pomodoro => "pomodoro",
            Self::Notes => "notes",
            Self::Habits => "habits",
            Self::Finance => "finance",
            Self::Vault => "vault",
            Self::Settings => "settings",
        }
    }

    pub fn from_key(key: &str) -> Self {
        match key {
            "tasks" => Self::Tasks,
            "boards" => Self::Boards,
            "calendar" => Self::Calendar,
            "pomodoro" => Self::Pomodoro,
            "notes" => Self::Notes,
            "habits" => Self::Habits,
            "finance" => Self::Finance,
            "vault" => Self::Vault,
            "settings" => Self::Settings,
            _ => Self::Dashboard,
        }
    }

    pub const ALL: [NavTab; 10] = [
        Self::Dashboard,
        Self::Tasks,
        Self::Boards,
        Self::Calendar,
        Self::Pomodoro,
        Self::Notes,
        Self::Habits,
        Self::Finance,
        Self::Vault,
        Self::Settings,
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PomodoroMode {
    Pomodoro,
    DeepWork,
    ShortBreak,
    LongBreak,
    Flow,
}

impl PomodoroMode {
    pub fn is_break(self) -> bool {
        matches!(self, Self::ShortBreak | Self::LongBreak)
    }

    pub fn default_secs(self, focus_m: u32, short_m: u32, long_m: u32) -> i64 {
        match self {
            Self::Pomodoro => (focus_m as i64) * 60,
            Self::DeepWork => 50 * 60,
            Self::ShortBreak => (short_m as i64) * 60,
            Self::LongBreak => (long_m as i64) * 60,
            Self::Flow => 0,
        }
    }
}

#[derive(Debug, Clone)]
pub struct FocusSubtask {
    pub title: String,
    pub done: bool,
}

pub struct PomodoroState {
    pub mode: PomodoroMode,
    pub elapsed_secs: f64,
    pub target_secs: i64,
    pub running: bool,
    pub session_count: u32,
    pub today_focus_secs: u64,
    pub intention: String,
    pub new_subtask: String,
    pub subtasks: Vec<FocusSubtask>,
    pub last_auto_paused: bool,
}

impl PomodoroState {
    pub fn new(focus_m: u32) -> Self {
        Self {
            mode: PomodoroMode::Pomodoro,
            elapsed_secs: 0.0,
            target_secs: (focus_m as i64) * 60,
            running: false,
            session_count: 1,
            today_focus_secs: 0,
            intention: String::new(),
            new_subtask: String::new(),
            subtasks: Vec::new(),
            last_auto_paused: false,
        }
    }

    pub fn switch_mode(&mut self, mode: PomodoroMode, focus_m: u32, short_m: u32, long_m: u32) {
        self.mode = mode;
        self.running = false;
        self.elapsed_secs = 0.0;
        self.target_secs = mode.default_secs(focus_m, short_m, long_m);
    }

    pub fn reset(&mut self) {
        self.running = false;
        self.elapsed_secs = 0.0;
    }

    /// Returns true if a focus/break countdown just finished.
    pub fn tick(&mut self, dt_secs: f64) -> bool {
        if !self.running {
            return false;
        }
        self.elapsed_secs += dt_secs;
        if !self.mode.is_break() {
            // Track rough focus seconds accumulated
            let prev_whole = (self.elapsed_secs - dt_secs).floor() as i64;
            let curr_whole = self.elapsed_secs.floor() as i64;
            if curr_whole > prev_whole {
                self.today_focus_secs += (curr_whole - prev_whole) as u64;
            }
        }
        if matches!(self.mode, PomodoroMode::Flow) {
            return false;
        }
        if self.elapsed_secs >= self.target_secs as f64 {
            self.elapsed_secs = self.target_secs as f64;
            self.running = false;
            if !self.mode.is_break() {
                self.session_count += 1;
            }
            return true;
        }
        false
    }

    pub fn display_secs(&self) -> i64 {
        if matches!(self.mode, PomodoroMode::Flow) {
            self.elapsed_secs.floor() as i64
        } else {
            (self.target_secs - self.elapsed_secs.floor() as i64).max(0)
        }
    }

    pub fn progress(&self) -> f32 {
        if matches!(self.mode, PomodoroMode::Flow) || self.target_secs <= 0 {
            return 0.0;
        }
        (self.elapsed_secs as f32 / self.target_secs as f32).clamp(0.0, 1.0)
    }

    pub fn formatted_clock(&self) -> String {
        let total = self.display_secs();
        let m = total / 60;
        let s = total % 60;
        format!("{m:02}:{s:02}")
    }
}

#[derive(Debug, Clone)]
pub struct TaskItem {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: String,
    pub due_date: String,
}

#[derive(Debug, Clone)]
pub struct ProjectItem {
    pub id: String,
    pub name: String,
    #[allow(dead_code)]
    pub color: String,
}

#[derive(Debug, Clone)]
pub struct CardItem {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub column_id: String,
    #[allow(dead_code)]
    pub priority: String,
    pub position: String,
}

#[derive(Debug, Clone)]
pub struct EventItem {
    pub id: String,
    pub title: String,
    pub date: String,
    pub start_hm: String,
    pub end_hm: String,
    pub description: String,
}

#[derive(Debug, Clone)]
pub struct NoteItem {
    pub id: String,
    pub title: String,
    pub content: String,
    pub is_pinned: bool,
    pub version: u32,
    pub updated_hlc: String,
}

#[derive(Debug, Clone)]
pub struct HabitItem {
    pub id: String,
    pub name: String,
    #[allow(dead_code)]
    pub color: String,
}

#[derive(Debug, Clone)]
pub struct WalletItem {
    pub id: String,
    pub name: String,
    #[allow(dead_code)]
    pub currency: String,
}

#[derive(Debug, Clone)]
pub struct TransactionItem {
    pub id: String,
    pub wallet_id: String,
    pub tx_type: String,
    pub amount: i64,
    pub category: String,
    pub description: String,
    pub date: String,
}

#[derive(Debug, Clone)]
pub struct VaultEntry {
    pub id: String,
    pub title: String,
    pub username: String,
    pub secret: String,
    #[allow(dead_code)]
    pub notes: String,
}

#[derive(Default)]
pub struct WorkspaceCache {
    pub status: Option<LocalDbStatus>,
    pub tasks: Vec<TaskItem>,
    pub projects: Vec<ProjectItem>,
    pub cards: Vec<CardItem>,
    pub events: Vec<EventItem>,
    pub notes: Vec<NoteItem>,
    pub habits: Vec<HabitItem>,
    pub habit_done_keys: HashSet<String>, // "{habit_id}|{YYYY-MM-DD}"
    pub wallets: Vec<WalletItem>,
    pub transactions: Vec<TransactionItem>,
    pub vault_items: Vec<VaultEntry>,
    pub conflicts: Vec<LocalConflictRecord>,
}

fn str_field(v: &Value, keys: &[&str], fallback: &str) -> String {
    for k in keys {
        if let Some(s) = v.get(*k).and_then(|x| x.as_str()) {
            if !s.is_empty() {
                return s.to_string();
            }
        }
    }
    fallback.to_string()
}

fn bool_field(v: &Value, key: &str) -> bool {
    v.get(key).and_then(|x| x.as_bool()).unwrap_or(false)
}

fn i64_field(v: &Value, key: &str) -> i64 {
    if let Some(n) = v.get(key).and_then(|x| x.as_i64()) {
        return n;
    }
    if let Some(f) = v.get(key).and_then(|x| x.as_f64()) {
        return f.round() as i64;
    }
    if let Some(s) = v.get(key).and_then(|x| x.as_str()) {
        return s.parse::<f64>().map(|f| f.round() as i64).unwrap_or(0);
    }
    0
}

fn extract_date_prefix(raw: &str) -> String {
    if raw.len() >= 10 {
        raw[..10].to_string()
    } else {
        raw.to_string()
    }
}

fn extract_hm(raw: &str, fallback: &str) -> String {
    if raw.len() >= 16 && (raw.as_bytes()[10] == b'T' || raw.as_bytes()[10] == b' ') {
        raw[11..16].to_string()
    } else if raw.len() == 5 && raw.contains(':') {
        raw.to_string()
    } else {
        fallback.to_string()
    }
}

pub fn format_vnd(amount: i64) -> String {
    let neg = amount < 0;
    let digits = amount.unsigned_abs().to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3 + 4);
    if neg {
        out.push('-');
    }
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    out.push_str(" đ");
    out
}

pub fn compute_habit_streak(habit_id: &str, done_keys: &HashSet<String>, today: NaiveDate) -> u32 {
    let mut streak = 0u32;
    let mut cursor = today;
    for _ in 0..365 {
        let key = format!("{habit_id}|{}", cursor.format("%Y-%m-%d"));
        if done_keys.contains(&key) {
            streak += 1;
            cursor -= Duration::days(1);
        } else if cursor == today {
            cursor -= Duration::days(1);
        } else {
            break;
        }
    }
    streak
}

pub fn reload_cache(db: &LocalDatabase) -> WorkspaceCache {
    let mut cache = WorkspaceCache::default();
    cache.status = db.status().ok();
    cache.conflicts = db.list_conflicts().unwrap_or_default();

    let load = |et: SyncEntityType| -> Vec<LocalEntityRecord> {
        db.list_entities(et).unwrap_or_default()
    };

    cache.tasks = load(SyncEntityType::Tasks)
        .into_iter()
        .map(|r| {
            let status = if bool_field(&r.payload, "is_completed") {
                "done".to_string()
            } else {
                str_field(&r.payload, &["status"], "todo")
            };
            TaskItem {
                id: r.entity_id,
                title: str_field(&r.payload, &["title"], "(Untitled)"),
                status,
                priority: str_field(&r.payload, &["priority"], "medium"),
                due_date: extract_date_prefix(&str_field(&r.payload, &["due_date"], "")),
            }
        })
        .collect();
    cache.tasks.sort_by(|a, b| {
        let a_done = a.status == "done";
        let b_done = b.status == "done";
        a_done.cmp(&b_done).then_with(|| a.due_date.cmp(&b.due_date))
    });

    cache.projects = load(SyncEntityType::Projects)
        .into_iter()
        .map(|r| ProjectItem {
            id: r.entity_id,
            name: str_field(&r.payload, &["name", "title"], "Project"),
            color: str_field(&r.payload, &["color"], "#2563EB"),
        })
        .collect();

    cache.cards = load(SyncEntityType::Cards)
        .into_iter()
        .map(|r| CardItem {
            id: r.entity_id,
            project_id: str_field(&r.payload, &["project_id"], "default"),
            title: str_field(&r.payload, &["title"], "(Card)"),
            column_id: str_field(&r.payload, &["column_id", "list_id", "status"], "todo"),
            priority: str_field(&r.payload, &["priority"], "medium"),
            position: str_field(&r.payload, &["position"], "n"),
        })
        .collect();
    cache.cards.sort_by(|a, b| a.position.cmp(&b.position));

    cache.events = load(SyncEntityType::CalendarEvents)
        .into_iter()
        .map(|r| {
            let start_raw = str_field(&r.payload, &["start_time", "date"], "");
            let end_raw = str_field(&r.payload, &["end_time"], "");
            EventItem {
                id: r.entity_id,
                title: str_field(&r.payload, &["title"], "(Event)"),
                date: extract_date_prefix(&start_raw),
                start_hm: str_field(&r.payload, &["start_hm"], &extract_hm(&start_raw, "09:00")),
                end_hm: str_field(&r.payload, &["end_hm"], &extract_hm(&end_raw, "10:00")),
                description: str_field(&r.payload, &["description"], ""),
            }
        })
        .collect();
    cache
        .events
        .sort_by(|a, b| a.date.cmp(&b.date).then_with(|| a.start_hm.cmp(&b.start_hm)));

    cache.notes = load(SyncEntityType::Notes)
        .into_iter()
        .map(|r| NoteItem {
            id: r.entity_id,
            title: str_field(&r.payload, &["title"], "Untitled"),
            content: str_field(&r.payload, &["content", "plain_text"], ""),
            is_pinned: bool_field(&r.payload, "is_pinned"),
            version: r.version,
            updated_hlc: r.updated_hlc,
        })
        .collect();
    cache.notes.sort_by(|a, b| {
        b.is_pinned
            .cmp(&a.is_pinned)
            .then_with(|| b.updated_hlc.cmp(&a.updated_hlc))
    });

    cache.habits = load(SyncEntityType::Habits)
        .into_iter()
        .map(|r| HabitItem {
            id: r.entity_id,
            name: str_field(&r.payload, &["name", "title"], "Habit"),
            color: str_field(&r.payload, &["color"], "#10B981"),
        })
        .collect();

    for r in load(SyncEntityType::HabitLogs) {
        let habit_id = str_field(&r.payload, &["habit_id"], "");
        let date = extract_date_prefix(&str_field(&r.payload, &["log_date", "date", "completed_at"], ""));
        let completed = r.payload.get("completed").and_then(|v| v.as_bool()).unwrap_or(true);
        if completed && !habit_id.is_empty() && !date.is_empty() {
            cache.habit_done_keys.insert(format!("{habit_id}|{date}"));
        }
    }

    cache.wallets = load(SyncEntityType::Wallets)
        .into_iter()
        .map(|r| WalletItem {
            id: r.entity_id,
            name: str_field(&r.payload, &["name"], "Wallet"),
            currency: str_field(&r.payload, &["currency"], "VND"),
        })
        .collect();

    cache.transactions = load(SyncEntityType::Transactions)
        .into_iter()
        .map(|r| TransactionItem {
            id: r.entity_id,
            wallet_id: str_field(&r.payload, &["wallet_id"], "default"),
            tx_type: str_field(&r.payload, &["type"], "expense"),
            amount: i64_field(&r.payload, "amount"),
            category: str_field(&r.payload, &["category"], "General"),
            description: str_field(&r.payload, &["description", "note"], ""),
            date: extract_date_prefix(&str_field(&r.payload, &["occurred_at", "date"], "")),
        })
        .collect();
    cache.transactions.sort_by(|a, b| b.date.cmp(&a.date));

    cache.vault_items = load(SyncEntityType::VaultItems)
        .into_iter()
        .map(|r| VaultEntry {
            id: r.entity_id,
            title: str_field(&r.payload, &["title"], "Secret"),
            username: str_field(&r.payload, &["username"], ""),
            secret: str_field(&r.payload, &["secret", "encrypted_payload"], ""),
            notes: str_field(&r.payload, &["notes"], ""),
        })
        .collect();

    cache
}

fn map_of(val: Value) -> Map<String, Value> {
    match val {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

pub fn create_task(db: &mut LocalDatabase, title: &str, priority: &str, due_date: &str) {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return;
    }
    let id = Uuid::now_v7().to_string();
    let fields = map_of(json!({
        "id": id,
        "title": trimmed,
        "status": "todo",
        "is_completed": false,
        "priority": priority,
        "due_date": if due_date.trim().is_empty() { Value::Null } else { Value::String(due_date.trim().to_string()) },
        "created_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Tasks, &id, &fields, None);
}

pub fn set_task_status(db: &mut LocalDatabase, id: &str, status: &str) {
    let done = status == "done";
    let fields = map_of(json!({
        "status": status,
        "is_completed": done,
        "updated_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Tasks, id, &fields, None);
}

pub fn delete_entity(db: &mut LocalDatabase, et: SyncEntityType, id: &str) {
    let _ = db.delete_local_entity(et, id);
}

pub fn create_project(db: &mut LocalDatabase, name: &str) -> String {
    let id = Uuid::now_v7().to_string();
    let fields = map_of(json!({
        "id": id,
        "name": name.trim(),
        "color": "#2563EB",
        "created_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Projects, &id, &fields, None);
    id
}

pub fn create_card(
    db: &mut LocalDatabase,
    project_id: &str,
    title: &str,
    column_id: &str,
    priority: &str,
    existing_last_pos: Option<&str>,
) {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return;
    }
    let id = Uuid::now_v7().to_string();
    let pos = fractional_between(existing_last_pos, None);
    let fields = map_of(json!({
        "id": id,
        "project_id": project_id,
        "title": trimmed,
        "column_id": column_id,
        "priority": priority,
        "position": pos,
        "created_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Cards, &id, &fields, None);
}

pub fn move_card_column(db: &mut LocalDatabase, id: &str, new_column_id: &str, last_pos: Option<&str>) {
    let pos = fractional_between(last_pos, None);
    let fields = map_of(json!({
        "column_id": new_column_id,
        "position": pos,
        "updated_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Cards, id, &fields, None);
}

pub fn create_event(
    db: &mut LocalDatabase,
    title: &str,
    date: &str,
    start_hm: &str,
    end_hm: &str,
    description: &str,
) {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return;
    }
    let id = Uuid::now_v7().to_string();
    let fields = map_of(json!({
        "id": id,
        "title": trimmed,
        "start_time": format!("{date}T{start_hm}:00Z"),
        "end_time": format!("{date}T{end_hm}:00Z"),
        "start_hm": start_hm,
        "end_hm": end_hm,
        "description": description.trim(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::CalendarEvents, &id, &fields, None);
}

pub fn save_note(
    db: &mut LocalDatabase,
    existing_id: Option<&str>,
    title: &str,
    content: &str,
    is_pinned: bool,
    base_version: Option<u32>,
) -> String {
    let id = existing_id
        .map(|s| s.to_string())
        .unwrap_or_else(|| Uuid::now_v7().to_string());
    let clean_title = if title.trim().is_empty() {
        "Untitled"
    } else {
        title.trim()
    };
    let fields = map_of(json!({
        "id": id,
        "title": clean_title,
        "content": content,
        "is_pinned": is_pinned,
        "updated_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Notes, &id, &fields, base_version);
    id
}

pub fn create_habit(db: &mut LocalDatabase, name: &str) {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return;
    }
    let id = Uuid::now_v7().to_string();
    let fields = map_of(json!({
        "id": id,
        "name": trimmed,
        "color": "#10B981",
        "created_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Habits, &id, &fields, None);
}

pub fn toggle_habit_day(db: &mut LocalDatabase, habit_id: &str, date: &str, currently_done: bool) {
    let log_id = format!("{habit_id}_{date}");
    if currently_done {
        let _ = db.delete_local_entity(SyncEntityType::HabitLogs, &log_id);
    } else {
        let fields = map_of(json!({
            "id": log_id,
            "habit_id": habit_id,
            "log_date": date,
            "completed": true,
        }));
        let _ = db.upsert_local_entity(SyncEntityType::HabitLogs, &log_id, &fields, None);
    }
}

pub fn create_wallet(db: &mut LocalDatabase, name: &str) -> String {
    let id = Uuid::now_v7().to_string();
    let fields = map_of(json!({
        "id": id,
        "name": name.trim(),
        "currency": "VND",
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Wallets, &id, &fields, None);
    id
}

pub fn append_transaction(
    db: &mut LocalDatabase,
    wallet_id: &str,
    tx_type: &str,
    amount: i64,
    category: &str,
    description: &str,
) {
    if amount <= 0 {
        return;
    }
    let id = Uuid::now_v7().to_string();
    let date = Local::now().format("%Y-%m-%d").to_string();
    let fields = map_of(json!({
        "id": id,
        "wallet_id": wallet_id,
        "type": tx_type,
        "amount": amount,
        "category": if category.trim().is_empty() { "General" } else { category.trim() },
        "description": description.trim(),
        "occurred_at": format!("{date}T12:00:00Z"),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::Transactions, &id, &fields, None);
}

pub fn create_vault_item(
    db: &mut LocalDatabase,
    title: &str,
    username: &str,
    secret: &str,
    notes: &str,
) {
    if title.trim().is_empty() {
        return;
    }
    let id = Uuid::now_v7().to_string();
    let fields = map_of(json!({
        "id": id,
        "title": title.trim(),
        "username": username.trim(),
        "secret": secret,
        "notes": notes.trim(),
        "updated_at": Utc::now().to_rfc3339(),
    }));
    let _ = db.upsert_local_entity(SyncEntityType::VaultItems, &id, &fields, None);
}

pub fn days_in_month(year: i32, month: u32) -> u32 {
    let next_month_first = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1)
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)
    };
    let this_month_first = NaiveDate::from_ymd_opt(year, month, 1);
    match (this_month_first, next_month_first) {
        (Some(a), Some(b)) => (b - a).num_days() as u32,
        _ => 30,
    }
}

pub fn first_weekday_monday0(year: i32, month: u32) -> u32 {
    NaiveDate::from_ymd_opt(year, month, 1)
        .map(|d| d.weekday().num_days_from_monday())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vnd_formatter_adds_thousand_dots() {
        assert_eq!(format_vnd(0), "0 đ");
        assert_eq!(format_vnd(500), "500 đ");
        assert_eq!(format_vnd(150_000), "150.000 đ");
        assert_eq!(format_vnd(12_345_678), "12.345.678 đ");
        assert_eq!(format_vnd(-25_000), "-25.000 đ");
    }

    #[test]
    fn pomodoro_transitions_and_counts_completion() {
        let mut p = PomodoroState::new(1);
        p.running = true;
        assert!(!p.tick(30.0));
        assert_eq!(p.formatted_clock(), "00:30");
        assert!(p.tick(30.0));
        assert!(!p.running);
        assert_eq!(p.session_count, 2);
        assert_eq!(p.today_focus_secs, 60);
    }

    #[test]
    fn habit_streak_handles_consecutive_days() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 24).unwrap();
        let mut set = HashSet::new();
        set.insert("h1|2026-12-24".to_string());
        set.insert("h1|2026-12-23".to_string());
        set.insert("h1|2026-12-22".to_string());
        set.insert("h1|2026-12-20".to_string());
        assert_eq!(compute_habit_streak("h1", &set, today), 3);
    }

    #[test]
    fn sqlite_roundtrip_crud_for_tasks_notes_and_ledger() {
        let mut db = LocalDatabase::open_in_memory(Some("unit-test")).unwrap();
        create_task(&mut db, "Ship pure Rust exe", "urgent", "2026-12-24");
        let note_id = save_note(&mut db, None, "Architecture", "Pure egui + SQLite", true, None);
        let wallet_id = create_wallet(&mut db, "Cash");
        append_transaction(&mut db, &wallet_id, "income", 500_000, "Salary", "Bonus");

        let cache = reload_cache(&db);
        assert_eq!(cache.tasks.len(), 1);
        assert_eq!(cache.tasks[0].title, "Ship pure Rust exe");
        assert_eq!(cache.notes.len(), 1);
        assert_eq!(cache.notes[0].id, note_id);
        assert!(cache.notes[0].is_pinned);
        assert_eq!(cache.wallets.len(), 1);
        assert_eq!(cache.transactions.len(), 1);
        assert_eq!(cache.transactions[0].amount, 500_000);
    }
}
