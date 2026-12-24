export type AppLocale = "vi" | "en";

export interface AppDictionary {
  nav: {
    groups: {
      workspace: string;
      personal: string;
      system: string;
    };
    items: {
      dashboard: { full: string; short: string };
      boards: { full: string; short: string };
      calendar: { full: string; short: string };
      tasks: { full: string; short: string };
      pomodoro: { full: string; short: string };
      sheets: { full: string; short: string };
      finance: { full: string; short: string };
      habits: { full: string; short: string };
      network: { full: string; short: string };
      notes: { full: string; short: string };
      vault: { full: string; short: string };
      settings: { full: string; short: string };
    };
    more: string;
    quickSearch: string;
    quickCreate: string;
    quickCreateTitle: string;
    collapseSidebar: string;
    expandSidebar: string;
    downloadApp: string;
    downloadAppMobile: string;
    locked: string;
    unlocked: string;
    lockSecurity: string;
    online: string;
    offline: string;
    logout: string;
    loggingOut: string;
    logoutSuccess: string;
    logoutFailed: string;
    lockSuccess: string;
    voiceCommand: string;
    closeMenu: string;
    navigationMenu: string;
    switchLanguage: string;
    languageLabel: string;
    vietnamese: string;
    english: string;
  };
  common: {
    save: string;
    cancel: string;
    close: string;
    delete: string;
    loading: string;
    syncNow: string;
    retry: string;
    back: string;
  };
  offlineBanner: {
    failedChanges: string;
    conflictDetected: string;
    pendingOnline: string;
    pendingOffline: string;
    offlineMode: string;
    syncNow: string;
    retry: string;
  };
  pomodoroPill: {
    ambientPlaying: string;
    muted: string;
    playingAcrossTabs: string;
    openFocusStudio: string;
    pauseAmbient: string;
    muteAmbient: string;
    unmuteAmbient: string;
    breakMode: string;
    flowMode: string;
    focusMode: string;
    pausedPrefix: string;
    pause: string;
    resume: string;
    reset: string;
  };
  media: {
    sectionTitle: string;
    crossTabBadge: string;
    muteSynth: string;
    unmuteSynth: string;
    startSynth: string;
    stopSynth: string;
    tabs: {
      synth: string;
      youtube: string;
      soundcloud: string;
      uploads: string;
    };
    ytHint: string;
    ytPlaceholder: string;
    ytFavorites: string;
    ytInputLabel: string;
    scHint: string;
    scPlaceholder: string;
    scFavorites: string;
    scEmpty: string;
    saveCurrentLink: string;
    playBtn: string;
    saveBtn: string;
    uploadTitle: string;
    uploadSubtitle: string;
    chooseFiles: string;
    saving: string;
    libraryTitle: string;
    libraryEmpty: string;
    autoPauseBreak: string;
    prevTrack: string;
    nextTrack: string;
    shuffle: string;
    repeatOne: string;
    showFrame: string;
    hideFrame: string;
    stopTrack: string;
    openOriginal: string;
    dragHint: string;
    openOnYouTube: string;
    openOnSoundCloud: string;
    regionLabel: string;
  };
  downloadDialog: {
    title: string;
    description: string;
    yourDevice: string;
    windowsTitle: string;
    windowsDesc: string;
    windowsBtn: string;
    androidTitle: string;
    androidDesc: string;
    androidBtn: string;
    iosTitle: string;
    iosReadyDesc: string;
    iosFallbackDesc: string;
    iosBtn: string;
    iosSafariTitle: string;
    iosSafariStep1: string;
    iosSafariStep2: string;
    quickPwaBtn: string;
    autoReleaseNote: string;
    allVersions: string;
  };
  commandPalette: {
    placeholder: string;
    empty: string;
    groupNavigate: string;
    groupQuickActions: string;
    groupTheme: string;
    actionQuickCreate: string;
    actionToggleSidebar: string;
    actionSyncCalendar: string;
    actionSwitchLanguage: string;
    themeLight: string;
    themeDark: string;
    themeSystem: string;
  };
  pages: {
    dashboard: {
      syncCalendar: string;
      customize: string;
      notesCountSuffix: string;
    };
    boards: {
      loadingTable: string;
      emptyTitle: string;
      emptyDesc: string;
      switchingBoard: string;
    };
    tasks: {
      title: string;
      subtitle: string;
      tabs: {
        open: string;
        today: string;
        inbox: string;
        upcoming: string;
        overdue: string;
        done: string;
      };
    };
    pomodoro: {
      title: string;
      subtitle: string;
      badge: string;
      tabStudio: string;
      tabAnalytics: string;
    };
    sheets: {
      title: string;
      subtitle: string;
    };
    finance: {
      title: string;
      subtitle: string;
      badge: string;
      tabs: {
        overview: string;
        transactions: string;
        wallets: string;
        splits: string;
        subscriptions: string;
        goals: string;
      };
    };
    habits: {
      title: string;
      subtitle: string;
      createBtn: string;
    };
    network: {
      title: string;
      subtitle: string;
      createBtn: string;
    };
    notes: {
      title: string;
      graphLoading: string;
    };
    vault: {
      title: string;
      subtitle: string;
      badge: string;
    };
    settings: {
      title: string;
      subtitle: string;
      languageRowTitle: string;
      languageRowDesc: string;
      installRowTitle: string;
      installBtn: string;
      quickPwaBtn: string;
    };
  };
}

export const DICTIONARIES: Record<AppLocale, AppDictionary> = {
  vi: {
    nav: {
      groups: {
        workspace: "Không gian làm việc",
        personal: "Cá nhân & Tri thức",
        system: "Hệ thống",
      },
      items: {
        dashboard: { full: "Tổng quan", short: "Tổng quan" },
        boards: { full: "Dự án & Bảng việc", short: "Dự án" },
        calendar: { full: "Lịch & Chia giờ", short: "Lịch" },
        tasks: { full: "Nhiệm vụ cá nhân", short: "Nhiệm vụ" },
        pomodoro: { full: "Tập trung", short: "Tập trung" },
        sheets: { full: "Quản lý Sheet", short: "Sheet" },
        finance: { full: "Tài chính", short: "Tài chính" },
        habits: { full: "Thói quen", short: "Thói quen" },
        network: { full: "Mạng lưới & Đối tác", short: "Đối tác" },
        notes: { full: "Ghi chú & Tri thức", short: "Ghi chú" },
        vault: { full: "Két bảo mật", short: "Bảo mật" },
        settings: { full: "Cài đặt", short: "Cài đặt" },
      },
      more: "Thêm",
      quickSearch: "Tìm kiếm nhanh...",
      quickCreate: "Tạo nhanh",
      quickCreateTitle: "Tạo nhanh (Alt+N)",
      collapseSidebar: "Thu gọn thanh bên (Ctrl+B)",
      expandSidebar: "Mở rộng thanh bên (Ctrl+B)",
      downloadApp: "Tải ứng dụng",
      downloadAppMobile: "Tải ứng dụng (PC / APK / iOS)",
      locked: "Đã khóa",
      unlocked: "Đang mở khóa",
      lockSecurity: "Khóa bảo mật",
      online: "Trực tuyến",
      offline: "Ngoại tuyến",
      logout: "Đăng xuất",
      loggingOut: "Đang đăng xuất...",
      logoutSuccess: "Đã đăng xuất khỏi tài khoản.",
      logoutFailed: "Đăng xuất thất bại.",
      lockSuccess: "Đã khóa các mục bảo mật (Tài chính & Két bảo mật).",
      voiceCommand: "Khẩu lệnh thông minh",
      closeMenu: "Đóng menu",
      navigationMenu: "Danh mục",
      switchLanguage: "Chuyển sang tiếng Anh",
      languageLabel: "Ngôn ngữ",
      vietnamese: "Tiếng Việt",
      english: "English",
    },
    common: {
      save: "Lưu",
      cancel: "Hủy",
      close: "Đóng",
      delete: "Xóa",
      loading: "Đang tải...",
      syncNow: "Đồng bộ ngay",
      retry: "Thử lại",
      back: "Quay lại",
    },
    offlineBanner: {
      failedChanges: "thay đổi đồng bộ thất bại.",
      conflictDetected: "bản sao xung đột cần xem lại (không mất dữ liệu).",
      pendingOnline: "thay đổi cục bộ chờ đồng bộ lên máy chủ.",
      pendingOffline: "thay đổi đang lưu tạm trong máy.",
      offlineMode: "Đang làm việc ngoại tuyến.",
      syncNow: "Đồng bộ ngay",
      retry: "Thử lại",
    },
    pomodoroPill: {
      ambientPlaying: "Âm thanh nền",
      muted: "Đang tắt tiếng",
      playingAcrossTabs: "Đang phát xuyên trang",
      openFocusStudio: "Mở không gian Tập trung",
      pauseAmbient: "Tạm dừng âm thanh nền",
      muteAmbient: "Tắt tiếng âm thanh nền",
      unmuteAmbient: "Bật tiếng âm thanh nền",
      breakMode: "Nghỉ ngơi",
      flowMode: "Tập trung tự do",
      focusMode: "Tập trung",
      pausedPrefix: "Tạm dừng",
      pause: "Tạm dừng",
      resume: "Tiếp tục",
      reset: "Dừng & Đặt lại",
    },
    media: {
      sectionTitle: "Âm thanh tập trung",
      crossTabBadge: "Chạy xuyên trang",
      muteSynth: "Tắt tiếng âm thanh tự nhiên",
      unmuteSynth: "Bật tiếng âm thanh tự nhiên",
      startSynth: "Bật âm nền",
      stopSynth: "Dừng âm nền",
      tabs: {
        synth: "Tự nhiên",
        youtube: "YouTube",
        soundcloud: "SoundCloud",
        uploads: "Nhạc máy",
      },
      ytHint:
        "Nhạc YouTube phát xuyên trang khi đổi tab — hết bài sẽ tự chuyển sang kênh kế tiếp trong danh sách đã lưu.",
      ytPlaceholder: "Dán link YouTube (video, youtu.be, shorts, danh sách phát)...",
      ytFavorites: "Kênh YouTube yêu thích:",
      ytInputLabel: "Tên kênh (VD: Nhạc Baroque đọc sách)...",
      scHint:
        "Dán link bài hát hoặc danh sách phát từ SoundCloud — phát xuyên trang & tự chuyển bài kế tiếp.",
      scPlaceholder: "https://soundcloud.com/artist/track hoặc .../sets/playlist...",
      scFavorites: "Danh sách SoundCloud đã lưu:",
      scEmpty: "Chưa lưu link nào. Dán link SoundCloud phía trên rồi bấm “Lưu link hiện tại”.",
      saveCurrentLink: "Lưu link hiện tại",
      playBtn: "Phát",
      saveBtn: "Lưu",
      uploadTitle: "Tải nhạc từ máy (MP3, WAV, M4A, OGG, FLAC)",
      uploadSubtitle: "Tối đa 50 MB/tệp • Lưu ngoại tuyến trên trình duyệt, phát cả khi mất mạng",
      chooseFiles: "Chọn tệp nhạc",
      saving: "Đang lưu...",
      libraryTitle: "Kho nhạc trên máy",
      libraryEmpty: "Chưa có bài nhạc nào. Kéo thả hoặc bấm “Chọn tệp nhạc” để thêm nhạc riêng.",
      autoPauseBreak: "Tự tạm dừng nhạc nền khi sang giờ nghỉ",
      prevTrack: "Bài trước",
      nextTrack: "Bài tiếp theo",
      shuffle: "Trộn bài ngẫu nhiên",
      repeatOne: "Lặp 1 bài",
      showFrame: "Hiện khung",
      hideFrame: "Ẩn khung",
      stopTrack: "Dừng phát nhạc",
      openOriginal: "Mở liên kết gốc",
      dragHint: "Kéo để di chuyển (Nhấp đúp để đặt lại vị trí)",
      openOnYouTube: "Mở trên YouTube",
      openOnSoundCloud: "Mở trên SoundCloud",
      regionLabel: "Trình phát nhạc tập trung xuyên trang",
    },
    downloadDialog: {
      title: "Tải ứng dụng Kayden Base",
      description:
        "Cài đặt trực tiếp trên từng thiết bị để mở nhanh từ màn hình chính, có bộ nhớ ngoại tuyến và trải nghiệm mượt hơn.",
      yourDevice: "Thiết bị của bạn",
      windowsTitle: "Windows PC (.exe)",
      windowsDesc:
        "Bộ cài tự tạo lối tắt Kayden Base ngoài màn hình Desktop & Start Menu, tích hợp SQLite ngoại tuyến.",
      windowsBtn: "Tải bộ cài .exe (Windows)",
      androidTitle: "Android (.apk)",
      androidDesc:
        "Tải tệp Kayden-Base-Android.apk → mở tệp → cho phép “Cài ứng dụng không rõ nguồn gốc” → Cài đặt.",
      androidBtn: "Tải tệp .apk (Android)",
      iosTitle: "iOS (TestFlight)",
      iosReadyDesc: "Cài trực tiếp qua ứng dụng TestFlight của Apple để nhận bản cập nhật tự động.",
      iosFallbackDesc:
        "Quy trình TestFlight đã sẵn sàng (cần tài khoản Apple Developer). Tạm thời có thể cài miễn phí qua Safari:",
      iosBtn: "Mở TestFlight để cài đặt",
      iosSafariTitle: "Cài miễn phí ngay trên iPhone/iPad (Safari):",
      iosSafariStep1: "1. Mở web bằng Safari → chạm nút Chia sẻ.",
      iosSafariStep2: "2. Chọn Thêm vào Màn hình chính → Thêm.",
      quickPwaBtn: "Cài nhanh trên trình duyệt",
      autoReleaseNote: "Tự động đóng gói qua GitHub Releases",
      allVersions: "Tất cả phiên bản",
    },
    commandPalette: {
      placeholder: "Tìm kiếm hoặc nhập lệnh nhanh...",
      empty: "Không tìm thấy kết quả phù hợp.",
      groupNavigate: "Điều hướng nhanh",
      groupQuickActions: "Thao tác nhanh",
      groupTheme: "Giao diện & Ngôn ngữ",
      actionQuickCreate: "Tạo nhanh nhiệm vụ / lịch hẹn",
      actionToggleSidebar: "Thu gọn / mở rộng thanh bên",
      actionSyncCalendar: "Đồng bộ Lịch Google",
      actionSwitchLanguage: "Đổi ngôn ngữ (Tiếng Việt ↔ English)",
      themeLight: "Giao diện Sáng",
      themeDark: "Giao diện Tối",
      themeSystem: "Theo hệ thống",
    },
    pages: {
      dashboard: {
        syncCalendar: "Đồng bộ Lịch",
        customize: "Tùy chỉnh",
        notesCountSuffix: "ghi chú",
      },
      boards: {
        loadingTable: "Đang tải chế độ Bảng...",
        emptyTitle: "Chưa có dự án nào",
        emptyDesc:
          "Khởi tạo dự án đầu tiên để bắt đầu quản lý công việc và quy trình bảng việc.",
        switchingBoard: "Đang chuyển bảng việc...",
      },
      tasks: {
        title: "Nhiệm vụ cá nhân",
        subtitle: "Quản lý công việc hằng ngày, ưu tiên, lặp định kỳ và liên kết trực tiếp lịch hẹn.",
        tabs: {
          open: "Đang mở",
          today: "Hôm nay",
          inbox: "Chờ xử lý",
          upcoming: "Sắp tới",
          overdue: "Quá hạn",
          done: "Hoàn thành",
        },
      },
      pomodoro: {
        title: "Không gian tập trung",
        subtitle: "Đồng hồ Pomodoro, âm thanh môi trường và thống kê phiên làm việc sâu.",
        badge: "Tập trung sâu",
        tabStudio: "Phòng tập trung",
        tabAnalytics: "Thống kê",
      },
      sheets: {
        title: "Quản lý Sheet",
        subtitle: "Đồng bộ bảng tính quản lý dự án, khách hàng và trạng thái gia hạn.",
      },
      finance: {
        title: "Tài chính",
        subtitle: "Theo dõi thu chi, đa ví, chia tiền nhóm và mục tiêu tiết kiệm.",
        badge: "Đã mã hóa",
        tabs: {
          overview: "Tổng quan",
          transactions: "Giao dịch",
          wallets: "Ví tiền",
          splits: "Chia tiền",
          subscriptions: "Định kỳ",
          goals: "Mục tiêu",
        },
      },
      habits: {
        title: "Thói quen",
        subtitle: "Nuôi dưỡng chuỗi thói quen kỷ luật và theo dõi biểu đồ kiên trì mỗi ngày.",
        createBtn: "Thêm thói quen",
      },
      network: {
        title: "Mạng lưới & Đối tác",
        subtitle: "Quản lý mạng lưới đối tác chiến lược, nhịp chăm sóc định kỳ và nhật ký tương tác.",
        createBtn: "Thêm liên hệ",
      },
      notes: {
        title: "Ghi chú & Tri thức",
        graphLoading: "Đang dựng bản đồ tri thức...",
      },
      vault: {
        title: "Két bảo mật",
        subtitle: "Lưu trữ mật khẩu, khóa bí mật và giấy tờ quan trọng với mã hóa hai lớp.",
        badge: "Mã hóa AES-256",
      },
      settings: {
        title: "Cài đặt",
        subtitle: "Quản lý tài khoản, ngôn ngữ, khóa trí tuệ nhân tạo, kết nối Google và bảo mật hai lớp.",
        languageRowTitle: "Ngôn ngữ hiển thị",
        languageRowDesc: "Đồng bộ toàn bộ tên mục, thanh bên và tiêu đề trang theo một ngôn ngữ duy nhất.",
        installRowTitle: "Cài đặt ứng dụng (PC / Android / iOS)",
        installBtn: "Tải bản PC / APK / TestFlight",
        quickPwaBtn: "Cài nhanh trên trình duyệt",
      },
    },
  },
  en: {
    nav: {
      groups: {
        workspace: "Workspace",
        personal: "Personal & Knowledge",
        system: "System",
      },
      items: {
        dashboard: { full: "Dashboard", short: "Dashboard" },
        boards: { full: "Projects & Boards", short: "Projects" },
        calendar: { full: "Calendar", short: "Calendar" },
        tasks: { full: "Personal Tasks", short: "Tasks" },
        pomodoro: { full: "Focus Studio", short: "Focus" },
        sheets: { full: "Sheets Manager", short: "Sheets" },
        finance: { full: "Finance", short: "Finance" },
        habits: { full: "Daily Habits", short: "Habits" },
        network: { full: "Network & CRM", short: "Network" },
        notes: { full: "Notes & Knowledge", short: "Notes" },
        vault: { full: "Encrypted Vault", short: "Vault" },
        settings: { full: "Settings", short: "Settings" },
      },
      more: "More",
      quickSearch: "Quick search...",
      quickCreate: "Quick create",
      quickCreateTitle: "Quick create (Alt+N)",
      collapseSidebar: "Collapse sidebar (Ctrl+B)",
      expandSidebar: "Expand sidebar (Ctrl+B)",
      downloadApp: "Download app",
      downloadAppMobile: "Download app (PC / APK / iOS)",
      locked: "Locked",
      unlocked: "Unlocked",
      lockSecurity: "Lock security",
      online: "Online",
      offline: "Offline",
      logout: "Sign out",
      loggingOut: "Signing out...",
      logoutSuccess: "Signed out successfully.",
      logoutFailed: "Failed to sign out.",
      lockSuccess: "Locked protected modules (Finance & Vault).",
      voiceCommand: "Voice command",
      closeMenu: "Close menu",
      navigationMenu: "Menu",
      switchLanguage: "Switch to Vietnamese",
      languageLabel: "Language",
      vietnamese: "Tiếng Việt",
      english: "English",
    },
    common: {
      save: "Save",
      cancel: "Cancel",
      close: "Close",
      delete: "Delete",
      loading: "Loading...",
      syncNow: "Sync now",
      retry: "Retry",
      back: "Back",
    },
    offlineBanner: {
      failedChanges: "changes failed to sync.",
      conflictDetected: "conflict copies need review (no data lost).",
      pendingOnline: "local changes waiting to sync.",
      pendingOffline: "changes saved locally on this device.",
      offlineMode: "Working offline.",
      syncNow: "Sync now",
      retry: "Retry",
    },
    pomodoroPill: {
      ambientPlaying: "Ambient audio",
      muted: "Muted",
      playingAcrossTabs: "Playing across tabs",
      openFocusStudio: "Open Focus Studio",
      pauseAmbient: "Pause ambient audio",
      muteAmbient: "Mute ambient audio",
      unmuteAmbient: "Unmute ambient audio",
      breakMode: "Break",
      flowMode: "Flow Stopwatch",
      focusMode: "Focus",
      pausedPrefix: "Paused",
      pause: "Pause",
      resume: "Resume",
      reset: "Stop & Reset",
    },
    media: {
      sectionTitle: "Focus Audio",
      crossTabBadge: "Cross-tab",
      muteSynth: "Mute natural sounds",
      unmuteSynth: "Unmute natural sounds",
      startSynth: "Play Synth",
      stopSynth: "Stop Synth",
      tabs: {
        synth: "Synth",
        youtube: "YouTube",
        soundcloud: "SoundCloud",
        uploads: "My Music",
      },
      ytHint:
        "YouTube plays across tabs — saved links automatically advance to the next track like a playlist.",
      ytPlaceholder: "Paste YouTube link (watch, youtu.be, shorts, playlist)...",
      ytFavorites: "Saved YouTube channels:",
      ytInputLabel: "Channel name (e.g. Baroque study mix)...",
      scHint:
        "Paste a SoundCloud track or playlist (sets) — plays across tabs and auto-advances through your saved list.",
      scPlaceholder: "https://soundcloud.com/artist/track or .../sets/playlist...",
      scFavorites: "Saved SoundCloud links:",
      scEmpty: "No saved links yet. Paste a SoundCloud URL above and click “Save current link”.",
      saveCurrentLink: "Save current link",
      playBtn: "Play",
      saveBtn: "Save",
      uploadTitle: "Upload local audio (MP3, WAV, M4A, OGG, FLAC)",
      uploadSubtitle: "Max 50 MB/file • Stored offline in browser, plays even without internet",
      chooseFiles: "Choose audio",
      saving: "Saving...",
      libraryTitle: "Local library",
      libraryEmpty: "No uploaded tracks yet. Drag & drop or click “Choose audio” to add your music.",
      autoPauseBreak: "Auto-pause background audio during breaks",
      prevTrack: "Previous track",
      nextTrack: "Next track",
      shuffle: "Shuffle",
      repeatOne: "Repeat one",
      showFrame: "Show frame",
      hideFrame: "Hide frame",
      stopTrack: "Stop audio",
      openOriginal: "Open original link",
      dragHint: "Drag to move (Double-click to reset position)",
      openOnYouTube: "Open on YouTube",
      openOnSoundCloud: "Open on SoundCloud",
      regionLabel: "Persistent focus audio player",
    },
    downloadDialog: {
      title: "Download Kayden Base",
      description:
        "Install natively on each device for instant home-screen launch, offline storage, and smoother performance.",
      yourDevice: "Your device",
      windowsTitle: "Windows PC (.exe)",
      windowsDesc:
        "NSIS installer creates a Kayden Base Desktop & Start Menu shortcut with built-in offline SQLite.",
      windowsBtn: "Download .exe (Windows)",
      androidTitle: "Android (.apk)",
      androidDesc:
        "Download Kayden-Base-Android.apk → open file → allow “Install unknown apps” → Install.",
      androidBtn: "Download .apk (Android)",
      iosTitle: "iOS (TestFlight)",
      iosReadyDesc: "Install directly via Apple TestFlight for automatic beta updates.",
      iosFallbackDesc:
        "TestFlight pipeline is ready (requires an Apple Developer account). For now, install free via Safari:",
      iosBtn: "Open TestFlight",
      iosSafariTitle: "Install free on iPhone/iPad (Safari):",
      iosSafariStep1: "1. Open this site in Safari → tap Share.",
      iosSafariStep2: "2. Choose Add to Home Screen → Add.",
      quickPwaBtn: "Install via browser",
      autoReleaseNote: "Automated builds via GitHub Releases",
      allVersions: "All versions",
    },
    commandPalette: {
      placeholder: "Search or type a quick command...",
      empty: "No matching results found.",
      groupNavigate: "Quick navigation",
      groupQuickActions: "Quick actions",
      groupTheme: "Appearance & Language",
      actionQuickCreate: "Quick create task / event",
      actionToggleSidebar: "Toggle sidebar",
      actionSyncCalendar: "Sync Google Calendar",
      actionSwitchLanguage: "Switch language (English ↔ Tiếng Việt)",
      themeLight: "Light theme",
      themeDark: "Dark theme",
      themeSystem: "System theme",
    },
    pages: {
      dashboard: {
        syncCalendar: "Sync Calendar",
        customize: "Customize",
        notesCountSuffix: "notes",
      },
      boards: {
        loadingTable: "Loading table view...",
        emptyTitle: "No projects yet",
        emptyDesc: "Create your first project to start managing tasks and Kanban workflows.",
        switchingBoard: "Switching board...",
      },
      tasks: {
        title: "Personal Tasks",
        subtitle: "Organize daily todos, priorities, recurring rules, and linked calendar events.",
        tabs: {
          open: "Open",
          today: "Today",
          inbox: "Inbox",
          upcoming: "Upcoming",
          overdue: "Overdue",
          done: "Done",
        },
      },
      pomodoro: {
        title: "Focus Studio",
        subtitle: "Pomodoro timer, ambient soundscapes, and deep-work analytics.",
        badge: "Deep Work",
        tabStudio: "Studio",
        tabAnalytics: "Analytics",
      },
      sheets: {
        title: "Sheets Manager",
        subtitle: "Sync project spreadsheets, client lists, and renewal statuses.",
      },
      finance: {
        title: "Finance",
        subtitle: "Track income, expenses, multi-currency wallets, splits, and savings goals.",
        badge: "Encrypted",
        tabs: {
          overview: "Overview",
          transactions: "Transactions",
          wallets: "Wallets",
          splits: "Splits",
          subscriptions: "Recurring",
          goals: "Goals",
        },
      },
      habits: {
        title: "Daily Habits",
        subtitle: "Build daily discipline streaks and track consistency heatmaps.",
        createBtn: "New Habit",
      },
      network: {
        title: "Network & CRM",
        subtitle: "Manage key contacts, follow-up cadences, and interaction logs.",
        createBtn: "Add Contact",
      },
      notes: {
        title: "Notes & Knowledge",
        graphLoading: "Building knowledge graph...",
      },
      vault: {
        title: "Encrypted Vault",
        subtitle: "Store passwords, keys, and sensitive records protected by two-layer encryption.",
        badge: "AES-256 Encrypted",
      },
      settings: {
        title: "Settings",
        subtitle: "Manage account, language, AI keys, Google integrations, and two-layer security.",
        languageRowTitle: "Display Language",
        languageRowDesc: "Unify all navigation labels, menus, and page titles in a single language.",
        installRowTitle: "Install App (PC / Android / iOS)",
        installBtn: "Download PC / APK / TestFlight",
        quickPwaBtn: "Install via browser",
      },
    },
  },
};
