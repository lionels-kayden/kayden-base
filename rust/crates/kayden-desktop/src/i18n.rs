use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Locale {
    #[default]
    Vi,
    En,
}

impl Locale {
    pub fn toggle(self) -> Self {
        match self {
            Self::Vi => Self::En,
            Self::En => Self::Vi,
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::Vi => "VN",
            Self::En => "EN",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Vi => "Tiếng Việt",
            Self::En => "English",
        }
    }
}

pub struct Strings {
    pub is_en: bool,
}

impl Strings {
    pub fn new(locale: Locale) -> Self {
        Self {
            is_en: matches!(locale, Locale::En),
        }
    }

    fn t(&self, vi: &'static str, en: &'static str) -> &'static str {
        if self.is_en { en } else { vi }
    }

    // Nav groups
    pub fn group_workspace(&self) -> &'static str {
        self.t("KHÔNG GIAN LÀM VIỆC", "WORKSPACE")
    }
    pub fn group_personal(&self) -> &'static str {
        self.t("CÁ NHÂN & TRI THỨC", "PERSONAL & KNOWLEDGE")
    }
    pub fn group_system(&self) -> &'static str {
        self.t("HỆ THỐNG", "SYSTEM")
    }

    // Nav items
    pub fn nav_dashboard(&self) -> &'static str {
        self.t("Tổng quan", "Dashboard")
    }
    pub fn nav_tasks(&self) -> &'static str {
        self.t("Nhiệm vụ", "Tasks")
    }
    pub fn nav_boards(&self) -> &'static str {
        self.t("Dự án & Kanban", "Projects & Kanban")
    }
    pub fn nav_calendar(&self) -> &'static str {
        self.t("Lịch & Time-block", "Calendar")
    }
    pub fn nav_pomodoro(&self) -> &'static str {
        self.t("Tập trung", "Focus Studio")
    }
    pub fn nav_notes(&self) -> &'static str {
        self.t("Ghi chú", "Second Brain")
    }
    pub fn nav_habits(&self) -> &'static str {
        self.t("Thói quen", "Daily Habits")
    }
    pub fn nav_finance(&self) -> &'static str {
        self.t("Tài chính", "Finance")
    }
    pub fn nav_vault(&self) -> &'static str {
        self.t("Két bảo mật", "Vault")
    }
    pub fn nav_settings(&self) -> &'static str {
        self.t("Cài đặt", "Settings")
    }

    // Shell actions
    pub fn quick_search(&self) -> &'static str {
        self.t("Tìm nhanh (Ctrl+K)", "Quick Search (Ctrl+K)")
    }
    pub fn quick_capture(&self) -> &'static str {
        self.t("Tạo nhanh (Ctrl+N)", "Quick Capture (Ctrl+N)")
    }
    pub fn collapse_sidebar(&self) -> &'static str {
        self.t("Thu gọn thanh bên", "Collapse sidebar")
    }
    pub fn expand_sidebar(&self) -> &'static str {
        self.t("Mở rộng thanh bên", "Expand sidebar")
    }
    pub fn sync_now(&self) -> &'static str {
        self.t("Đồng bộ", "Sync now")
    }
    pub fn syncing(&self) -> &'static str {
        self.t("Đang đồng bộ...", "Syncing...")
    }
    pub fn local_only(&self) -> &'static str {
        self.t("Cục bộ (SQLite)", "Local (SQLite)")
    }
    pub fn synced_label(&self) -> &'static str {
        self.t("Đã đồng bộ", "Synced")
    }
    pub fn pending_prefix(&self) -> &'static str {
        self.t("Chờ đẩy:", "Pending:")
    }
    pub fn theme_dark(&self) -> &'static str {
        self.t("Tối", "Dark")
    }
    pub fn theme_light(&self) -> &'static str {
        self.t("Sáng", "Light")
    }

    // Common buttons
    pub fn add(&self) -> &'static str {
        self.t("Thêm", "Add")
    }
    pub fn save(&self) -> &'static str {
        self.t("Lưu", "Save")
    }
    pub fn delete(&self) -> &'static str {
        self.t("Xóa", "Delete")
    }
    pub fn cancel(&self) -> &'static str {
        self.t("Hủy", "Cancel")
    }
    pub fn close(&self) -> &'static str {
        self.t("Đóng", "Close")
    }
    pub fn search(&self) -> &'static str {
        self.t("Tìm kiếm...", "Search...")
    }
    pub fn copy(&self) -> &'static str {
        self.t("Sao chép", "Copy")
    }
    pub fn copied(&self) -> &'static str {
        self.t("Đã chép!", "Copied!")
    }
    pub fn all(&self) -> &'static str {
        self.t("Tất cả", "All")
    }
    pub fn lock_now(&self) -> &'static str {
        self.t("Khóa lại", "Lock now")
    }
    pub fn unlock(&self) -> &'static str {
        self.t("Mở khóa", "Unlock")
    }
    #[allow(dead_code)]
    pub fn locked(&self) -> &'static str {
        self.t("Đã khóa", "Locked")
    }

    // Dashboard
    pub fn dashboard_subtitle(&self) -> &'static str {
        self.t(
            "Không gian điều hành native bằng Rust + SQLite trên máy",
            "Native Rust + local SQLite workspace",
        )
    }
    pub fn kpi_open_tasks(&self) -> &'static str {
        self.t("Việc cần làm", "Open Tasks")
    }
    pub fn kpi_done_tasks(&self) -> &'static str {
        self.t("Đã hoàn thành", "Completed")
    }
    pub fn kpi_focus_today(&self) -> &'static str {
        self.t("Tập trung hôm nay", "Focus Today")
    }
    pub fn kpi_habits_today(&self) -> &'static str {
        self.t("Thói quen hôm nay", "Habits Today")
    }
    pub fn kpi_kanban_cards(&self) -> &'static str {
        self.t("Thẻ Kanban", "Kanban Cards")
    }
    pub fn quick_task_placeholder(&self) -> &'static str {
        self.t("Thêm nhanh nhiệm vụ mới...", "Quickly add a new task...")
    }
    pub fn today_tasks(&self) -> &'static str {
        self.t("Nhiệm vụ ưu tiên", "Priority Tasks")
    }
    pub fn upcoming_events(&self) -> &'static str {
        self.t("Sự kiện sắp tới", "Upcoming Events")
    }
    pub fn no_tasks_yet(&self) -> &'static str {
        self.t("Chưa có nhiệm vụ nào.", "No tasks yet.")
    }
    pub fn no_events_yet(&self) -> &'static str {
        self.t("Chưa có sự kiện nào.", "No events yet.")
    }

    // Tasks
    pub fn tasks_subtitle(&self) -> &'static str {
        self.t(
            "Quản lý công việc cá nhân offline-first trên SQLite",
            "Offline-first personal task manager backed by SQLite",
        )
    }
    pub fn status_todo(&self) -> &'static str {
        self.t("Cần làm", "To Do")
    }
    pub fn status_in_progress(&self) -> &'static str {
        self.t("Đang làm", "In Progress")
    }
    pub fn status_done(&self) -> &'static str {
        self.t("Xong", "Done")
    }
    pub fn priority_urgent(&self) -> &'static str {
        self.t("Khẩn", "Urgent")
    }
    pub fn priority_high(&self) -> &'static str {
        self.t("Cao", "High")
    }
    pub fn priority_medium(&self) -> &'static str {
        self.t("Vừa", "Medium")
    }
    pub fn priority_low(&self) -> &'static str {
        self.t("Thấp", "Low")
    }
    pub fn due_date(&self) -> &'static str {
        self.t("Hạn (YYYY-MM-DD)", "Due (YYYY-MM-DD)")
    }
    pub fn task_title_placeholder(&self) -> &'static str {
        self.t("Tên nhiệm vụ...", "Task title...")
    }

    // Boards
    pub fn boards_subtitle(&self) -> &'static str {
        self.t(
            "Bảng Kanban native với sắp xếp Fractional Indexing",
            "Native Kanban boards with fractional indexing",
        )
    }
    pub fn new_project(&self) -> &'static str {
        self.t("Dự án mới", "New project")
    }
    pub fn new_card_placeholder(&self) -> &'static str {
        self.t("Thêm thẻ mới...", "New card title...")
    }
    pub fn col_todo(&self) -> &'static str {
        self.t("Cần làm", "To Do")
    }
    pub fn col_in_progress(&self) -> &'static str {
        self.t("Đang làm", "In Progress")
    }
    pub fn col_review(&self) -> &'static str {
        self.t("Kiểm thử", "Review")
    }
    pub fn col_done(&self) -> &'static str {
        self.t("Hoàn thành", "Done")
    }

    // Calendar
    pub fn calendar_subtitle(&self) -> &'static str {
        self.t(
            "Lịch tháng và khung thời gian làm việc cục bộ",
            "Monthly calendar & local time-blocking",
        )
    }
    pub fn today_btn(&self) -> &'static str {
        self.t("Hôm nay", "Today")
    }
    pub fn event_title(&self) -> &'static str {
        self.t("Tiêu đề sự kiện...", "Event title...")
    }
    pub fn event_note(&self) -> &'static str {
        self.t("Ghi chú...", "Notes...")
    }
    pub fn events_on_day(&self) -> &'static str {
        self.t("Sự kiện ngày", "Events on")
    }

    // Pomodoro & Audio
    pub fn pomodoro_subtitle(&self) -> &'static str {
        self.t(
            "Đồng hồ Deep Work & trình phát nhạc native bằng Rust (rodio)",
            "Deep Work timer & pure-Rust native audio engine (rodio)",
        )
    }
    pub fn mode_pomodoro(&self) -> &'static str {
        self.t("Pomodoro 25p", "Pomodoro 25m")
    }
    pub fn mode_deep_work(&self) -> &'static str {
        self.t("Deep Work 50p", "Deep Work 50m")
    }
    pub fn mode_short_break(&self) -> &'static str {
        self.t("Nghỉ ngắn 5p", "Short Break 5m")
    }
    pub fn mode_long_break(&self) -> &'static str {
        self.t("Nghỉ dài 15p", "Long Break 15m")
    }
    pub fn mode_flow(&self) -> &'static str {
        self.t("Flow tự do", "Flow")
    }
    pub fn start(&self) -> &'static str {
        self.t("Bắt đầu", "Start")
    }
    pub fn pause(&self) -> &'static str {
        self.t("Tạm dừng", "Pause")
    }
    pub fn resume(&self) -> &'static str {
        self.t("Tiếp tục", "Resume")
    }
    pub fn reset(&self) -> &'static str {
        self.t("Đặt lại", "Reset")
    }
    pub fn intention_placeholder(&self) -> &'static str {
        self.t("Mục tiêu phiên tập trung này...", "One-line goal for this session...")
    }
    pub fn subtask_placeholder(&self) -> &'static str {
        self.t("Thêm bước nhỏ...", "Add a micro-step...")
    }
    pub fn audio_panel_title(&self) -> &'static str {
        self.t("Âm thanh tập trung (Native)", "Focus Audio (Native)")
    }
    pub fn ambient_off(&self) -> &'static str {
        self.t("Tắt", "Off")
    }
    pub fn ambient_rain(&self) -> &'static str {
        self.t("Mưa nhẹ", "Soft Rain")
    }
    pub fn ambient_brown(&self) -> &'static str {
        self.t("Brown Noise", "Brown Noise")
    }
    pub fn ambient_gamma(&self) -> &'static str {
        self.t("Gamma 40Hz", "Gamma 40Hz")
    }
    pub fn ambient_wind(&self) -> &'static str {
        self.t("Gió dịu", "Soft Wind")
    }
    pub fn add_music_files(&self) -> &'static str {
        self.t("+ Chọn nhạc từ máy (MP3/WAV/FLAC/OGG/M4A)", "+ Add local audio (MP3/WAV/FLAC/OGG/M4A)")
    }
    pub fn auto_pause_break(&self) -> &'static str {
        self.t("Tự tạm dừng nhạc khi nghỉ", "Auto-pause audio on break")
    }
    pub fn shuffle(&self) -> &'static str {
        self.t("Ngẫu nhiên", "Shuffle")
    }
    pub fn repeat_one(&self) -> &'static str {
        self.t("Lặp 1 bài", "Repeat 1")
    }
    pub fn no_tracks_yet(&self) -> &'static str {
        self.t(
            "Chưa có nhạc máy. Bấm nút trên để thêm file MP3/WAV/FLAC/OGG/M4A.",
            "No local tracks yet. Click above to add MP3/WAV/FLAC/OGG/M4A files.",
        )
    }
    pub fn audio_unavailable(&self) -> &'static str {
        self.t(
            "Không tìm thấy thiết bị âm thanh đầu ra.",
            "No audio output device available.",
        )
    }

    // Notes
    pub fn notes_subtitle(&self) -> &'static str {
        self.t(
            "Ghi chú tri thức Second Brain với kiểm tra xung đột phiên bản",
            "Second Brain notes with optimistic version conflict copies",
        )
    }
    pub fn new_note(&self) -> &'static str {
        self.t("+ Ghi chú mới", "+ New note")
    }
    pub fn pin(&self) -> &'static str {
        self.t("Ghim", "Pin")
    }
    pub fn unpin(&self) -> &'static str {
        self.t("Bỏ ghim", "Unpin")
    }
    pub fn select_or_create_note(&self) -> &'static str {
        self.t(
            "Chọn một ghi chú hoặc tạo ghi chú mới để bắt đầu viết.",
            "Select a note or create a new one to start writing.",
        )
    }
    pub fn conflict_banner(&self) -> &'static str {
        self.t("Phát hiện bản ghi xung đột:", "Sync conflicts detected:")
    }
    pub fn keep_local(&self) -> &'static str {
        self.t("Giữ bản máy", "Keep local")
    }
    pub fn keep_server(&self) -> &'static str {
        self.t("Giữ bản Cloud", "Keep cloud")
    }

    // Habits
    pub fn habits_subtitle(&self) -> &'static str {
        self.t(
            "Theo dõi chuỗi thói quen 7 ngày gần nhất",
            "Track daily streaks across the last 7 days",
        )
    }
    pub fn new_habit_placeholder(&self) -> &'static str {
        self.t("Tên thói quen mới...", "New habit name...")
    }
    pub fn streak_label(&self) -> &'static str {
        self.t("Chuỗi", "Streak")
    }
    pub fn days_unit(&self) -> &'static str {
        self.t("ngày", "days")
    }

    // Finance & Vault PIN gate
    pub fn pin_setup_title(&self) -> &'static str {
        self.t("Thiết lập mã PIN bảo mật (4–6 số)", "Set up Security PIN (4–6 digits)")
    }
    pub fn pin_unlock_title(&self) -> &'static str {
        self.t("Khu vực được bảo vệ bằng mã PIN", "PIN-Protected Area")
    }
    pub fn pin_placeholder(&self) -> &'static str {
        self.t("Nhập 4–6 chữ số...", "Enter 4–6 digits...")
    }
    pub fn pin_confirm_placeholder(&self) -> &'static str {
        self.t("Nhập lại mã PIN...", "Confirm PIN...")
    }
    pub fn pin_setup_btn(&self) -> &'static str {
        self.t("Tạo mã PIN & Mở khóa", "Create PIN & Unlock")
    }
    pub fn pin_invalid_format(&self) -> &'static str {
        self.t("Mã PIN phải gồm 4 đến 6 chữ số.", "PIN must be 4 to 6 digits.")
    }
    pub fn pin_mismatch(&self) -> &'static str {
        self.t("Hai mã PIN không khớp.", "PINs do not match.")
    }
    pub fn pin_wrong(&self) -> &'static str {
        self.t("Mã PIN không chính xác.", "Incorrect PIN.")
    }
    pub fn finance_subtitle(&self) -> &'static str {
        self.t(
            "Sổ cái bất biến Append-Only chuẩn VND",
            "Append-only VND financial ledger",
        )
    }
    pub fn total_balance(&self) -> &'static str {
        self.t("Tổng số dư", "Total Balance")
    }
    pub fn total_income(&self) -> &'static str {
        self.t("Tổng thu", "Total Income")
    }
    pub fn total_expense(&self) -> &'static str {
        self.t("Tổng chi", "Total Expense")
    }
    pub fn income(&self) -> &'static str {
        self.t("Thu nhập", "Income")
    }
    pub fn expense(&self) -> &'static str {
        self.t("Chi tiêu", "Expense")
    }
    pub fn wallets_title(&self) -> &'static str {
        self.t("Ví tiền", "Wallets")
    }
    pub fn new_wallet_placeholder(&self) -> &'static str {
        self.t("Tên ví mới...", "New wallet name...")
    }
    pub fn transactions_title(&self) -> &'static str {
        self.t("Giao dịch (Append-Only)", "Transactions (Append-Only)")
    }
    pub fn amount_vnd(&self) -> &'static str {
        self.t("Số tiền (VND)", "Amount (VND)")
    }
    pub fn category_label(&self) -> &'static str {
        self.t("Danh mục", "Category")
    }
    pub fn note_label(&self) -> &'static str {
        self.t("Mô tả", "Description")
    }

    // Vault
    pub fn vault_subtitle(&self) -> &'static str {
        self.t(
            "Lưu trữ thông tin đăng nhập & ghi chú mật cục bộ",
            "Local credentials & secret notes vault",
        )
    }
    pub fn vault_title_label(&self) -> &'static str {
        self.t("Tên mục...", "Item title...")
    }
    pub fn vault_user_label(&self) -> &'static str {
        self.t("Tài khoản / Email", "Username / Email")
    }
    pub fn vault_secret_label(&self) -> &'static str {
        self.t("Mật khẩu / Khóa bí mật", "Password / Secret")
    }
    pub fn show(&self) -> &'static str {
        self.t("Hiện", "Show")
    }
    pub fn hide(&self) -> &'static str {
        self.t("Ẩn", "Hide")
    }

    // Settings
    pub fn settings_subtitle(&self) -> &'static str {
        self.t(
            "Cấu hình giao diện, ngôn ngữ, đồng bộ Cloud & SQLite cục bộ",
            "Appearance, language, Cloud Sync & local SQLite diagnostics",
        )
    }
    pub fn appearance_section(&self) -> &'static str {
        self.t("Giao diện & Ngôn ngữ", "Appearance & Language")
    }
    pub fn cloud_sync_section(&self) -> &'static str {
        self.t("Đồng bộ Cloud (Supabase + Rust API)", "Cloud Sync (Supabase + Rust API)")
    }
    pub fn sign_in(&self) -> &'static str {
        self.t("Đăng nhập", "Sign in")
    }
    pub fn sign_out(&self) -> &'static str {
        self.t("Đăng xuất", "Sign out")
    }
    pub fn hydrate_cloud(&self) -> &'static str {
        self.t("Tải dữ liệu từ Cloud về SQLite", "Hydrate Cloud → SQLite")
    }
    pub fn sqlite_diagnostics(&self) -> &'static str {
        self.t("Chẩn đoán SQLite cục bộ", "Local SQLite Diagnostics")
    }
    pub fn security_pin_section(&self) -> &'static str {
        self.t("Bảo mật mã PIN", "PIN Security")
    }
    pub fn open_web_version(&self) -> &'static str {
        self.t("Mở bản Web (kayden-base.vercel.app)", "Open Web App (kayden-base.vercel.app)")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_toggle_and_strings_are_non_empty() {
        assert_eq!(Locale::Vi.toggle(), Locale::En);
        assert_eq!(Locale::En.toggle(), Locale::Vi);

        for locale in [Locale::Vi, Locale::En] {
            let s = Strings::new(locale);
            assert!(!s.nav_dashboard().is_empty());
            assert!(!s.nav_tasks().is_empty());
            assert!(!s.nav_boards().is_empty());
            assert!(!s.nav_calendar().is_empty());
            assert!(!s.nav_pomodoro().is_empty());
            assert!(!s.nav_notes().is_empty());
            assert!(!s.nav_habits().is_empty());
            assert!(!s.nav_finance().is_empty());
            assert!(!s.nav_vault().is_empty());
            assert!(!s.nav_settings().is_empty());
        }
    }
}
