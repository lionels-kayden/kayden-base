use crate::audio::SavedTrack;
use crate::i18n::Locale;
use crate::theme::ThemeMode;
use directories::ProjectDirs;
use kayden_sqlite::LocalDatabase;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;

pub const DEFAULT_SUPABASE_URL: &str = "https://ctyssrkgoqwpblaibjcg.supabase.co";
pub const DEFAULT_RUST_API_URL: &str = "https://kayden-api.onrender.com";
const PIN_SALT: &str = "kayden-base-native-pin-v1:";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct DesktopPrefs {
    pub theme: ThemeMode,
    pub locale: Locale,
    pub last_tab: String,
    pub sidebar_collapsed: bool,
    pub supabase_url: String,
    pub supabase_anon_key: String,
    pub rust_api_url: String,
    pub user_email: Option<String>,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub pin_hash: Option<String>,
    pub local_audio_tracks: Vec<SavedTrack>,
    pub pomodoro_focus_mins: u32,
    pub pomodoro_short_mins: u32,
    pub pomodoro_long_mins: u32,
    pub auto_pause_audio_on_break: bool,
}

impl Default for DesktopPrefs {
    fn default() -> Self {
        Self {
            theme: ThemeMode::Dark,
            locale: Locale::Vi,
            last_tab: "dashboard".to_string(),
            sidebar_collapsed: false,
            supabase_url: DEFAULT_SUPABASE_URL.to_string(),
            supabase_anon_key: option_env!("SUPABASE_ANON_KEY").unwrap_or("").to_string(),
            rust_api_url: DEFAULT_RUST_API_URL.to_string(),
            user_email: None,
            access_token: None,
            refresh_token: None,
            pin_hash: None,
            local_audio_tracks: Vec::new(),
            pomodoro_focus_mins: 25,
            pomodoro_short_mins: 5,
            pomodoro_long_mins: 15,
            auto_pause_audio_on_break: true,
        }
    }
}

pub fn data_dir() -> PathBuf {
    if let Some(dirs) = ProjectDirs::from("com", "JevKayden", "KaydenBase") {
        let dir = dirs.data_dir().to_path_buf();
        let _ = std::fs::create_dir_all(&dir);
        return dir;
    }
    let fallback = PathBuf::from(".kayden-data");
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

pub fn db_path() -> PathBuf {
    data_dir().join("kayden-base-native.db")
}

pub fn prefs_path() -> PathBuf {
    data_dir().join("desktop_prefs.json")
}

pub fn load_prefs() -> DesktopPrefs {
    let path = prefs_path();
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return DesktopPrefs::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_prefs(prefs: &DesktopPrefs) {
    let path = prefs_path();
    if let Ok(json) = serde_json::to_string_pretty(prefs) {
        let _ = std::fs::write(&path, json);
    }
}

pub fn open_local_db() -> (LocalDatabase, PathBuf) {
    let path = db_path();
    let db = LocalDatabase::open(&path, None)
        .or_else(|_| LocalDatabase::open_in_memory(None))
        .expect("Failed to initialize Kayden Base SQLite database");
    (db, path)
}

pub fn is_valid_pin_format(pin: &str) -> bool {
    (4..=6).contains(&pin.len()) && pin.chars().all(|c| c.is_ascii_digit())
}

pub fn hash_pin(pin: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(PIN_SALT.as_bytes());
    hasher.update(pin.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn verify_pin(pin: &str, stored_hash: &str) -> bool {
    let candidate = hash_pin(pin);
    candidate.len() == stored_hash.len()
        && candidate
            .bytes()
            .zip(stored_hash.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pin_format_and_hash_verification() {
        assert!(is_valid_pin_format("1234"));
        assert!(is_valid_pin_format("987654"));
        assert!(!is_valid_pin_format("123"));
        assert!(!is_valid_pin_format("1234567"));
        assert!(!is_valid_pin_format("12a4"));

        let h = hash_pin("2580");
        assert_ne!(h, "2580");
        assert!(verify_pin("2580", &h));
        assert!(!verify_pin("0852", &h));
    }
}
