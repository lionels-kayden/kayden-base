"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  CloudRain,
  Wind,
  Waves,
  Brain,
  Coffee,
  Sparkles,
  Plus,
  X,
  EyeOff,
  Eye,
  Music,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  useAmbientSoundMixer,
  AmbientChannel,
  AMBIENT_PRESETS,
} from "../hooks/use-ambient-sound-mixer";
import { useLocalPersistentState } from "@/lib/offline/local-persistence";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

export interface YouTubePresetItem {
  id: string;
  label: string;
  url: string;
  isCustom?: boolean;
}

const DEFAULT_YOUTUBE_PRESETS: YouTubePresetItem[] = [
  {
    id: "yt-jazz-cafe",
    label: "☕ Jazz Quán Cafe",
    url: "https://www.youtube.com/watch?v=Dx5qFachd3A",
  },
  {
    id: "yt-synthwave",
    label: "🌌 Synthwave Coding",
    url: "https://www.youtube.com/watch?v=4xDzrJKXOOY",
  },
];

const REMOVED_LEGACY_PRESET_IDS = new Set(["yt-lofi-girl", "yt-piano-focus"]);
const REMOVED_LEGACY_VIDEO_IDS = ["jfKfPfyJRdk", "4oStw0r33so"];

function isLegacyRemovedPreset(preset: Partial<YouTubePresetItem> | null | undefined): boolean {
  if (!preset) return true;
  if (preset.id && REMOVED_LEGACY_PRESET_IDS.has(preset.id)) return true;
  if (
    preset.url &&
    REMOVED_LEGACY_VIDEO_IDS.some((vid) => preset.url!.includes(vid))
  ) {
    return true;
  }
  if (
    preset.label &&
    (preset.label.includes("Lofi Girl") || preset.label.includes("Piano Tập Trung"))
  ) {
    return true;
  }
  return false;
}

/**
 * Extracts videoId and/or playlist listId from any standard YouTube link format:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 * - https://www.youtube.com/live/VIDEO_ID
 * - https://www.youtube.com/shorts/VIDEO_ID
 * - Playlist URLs containing list=PLAYLIST_ID
 */
export function parseYouTubeUrl(rawInput: string): {
  videoId: string | null;
  listId: string | null;
  embedUrl: string;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let videoId: string | null = null;
  let listId: string | null = null;

  // Check if user pasted a raw 11-char YouTube Video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    videoId = trimmed;
  } else {
    try {
      const normalized =
        trimmed.startsWith("http://") || trimmed.startsWith("https://")
          ? trimmed
          : `https://${trimmed}`;
      const parsedUrl = new URL(normalized);
      const host = parsedUrl.hostname.replace(/^www\./, "").toLowerCase();

      listId = parsedUrl.searchParams.get("list");

      if (host === "youtu.be") {
        const seg = parsedUrl.pathname.split("/").filter(Boolean)[0];
        if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) {
          videoId = seg;
        }
      } else if (
        host === "youtube.com" ||
        host === "m.youtube.com" ||
        host === "music.youtube.com" ||
        host === "youtube-nocookie.com"
      ) {
        const vParam = parsedUrl.searchParams.get("v");
        if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
          videoId = vParam;
        } else {
          const segments = parsedUrl.pathname.split("/").filter(Boolean);
          // Match /embed/VIDEO_ID, /live/VIDEO_ID, /shorts/VIDEO_ID, /v/VIDEO_ID
          if (
            segments.length >= 2 &&
            ["embed", "live", "shorts", "v"].includes(segments[0])
          ) {
            const candidate = segments[1];
            if (candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
              videoId = candidate;
            }
          }
        }
      }
    } catch {
      // Fallback regex extraction if URL constructor fails
      const vMatch = trimmed.match(
        /(?:v=|youtu\.be\/|embed\/|live\/|shorts\/)([a-zA-Z0-9_-]{11})/
      );
      if (vMatch?.[1]) videoId = vMatch[1];

      const listMatch = trimmed.match(/[?&]list=([a-zA-Z0-9_-]+)/);
      if (listMatch?.[1]) listId = listMatch[1];
    }
  }

  if (!videoId && !listId) {
    return null;
  }

  const safeListId =
    listId && /^[a-zA-Z0-9_-]{8,128}$/.test(listId) ? listId : null;
  if (!videoId && !safeListId) {
    return null;
  }

  const originValue =
    typeof window !== "undefined" &&
    window.location?.origin &&
    (window.location.origin.startsWith("http://") ||
      window.location.origin.startsWith("https://"))
      ? window.location.origin
      : "";

  const originParam = originValue
    ? `&origin=${encodeURIComponent(originValue)}&widget_referrer=${encodeURIComponent(originValue)}`
    : "";

  let embedUrl = "";
  if (videoId && safeListId) {
    embedUrl = `https://www.youtube.com/embed/${videoId}?list=${encodeURIComponent(
      safeListId
    )}&enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originParam}`;
  } else if (safeListId) {
    embedUrl = `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(
      safeListId
    )}&enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originParam}`;
  } else {
    embedUrl = `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1${originParam}`;
  }

  return { videoId, listId: safeListId, embedUrl };
}

interface AmbientSoundMixerProps {
  mixer: ReturnType<typeof useAmbientSoundMixer>;
  compact?: boolean;
  isZenMode?: boolean;
  timerMode?: string;
  isTimerRunning?: boolean;
  autoPauseOnBreak?: boolean;
  onToggleAutoPauseOnBreak?: (checked: boolean) => void;
}

export function AmbientSoundMixer({
  mixer,
  compact = false,
  isZenMode = false,
  timerMode,
  isTimerRunning = false,
  autoPauseOnBreak = false,
  onToggleAutoPauseOnBreak,
}: AmbientSoundMixerProps) {
  const {
    isPlaying,
    isMuted,
    volumes,
    activePresetKey,
    togglePlay,
    toggleMute,
    setChannelVolume,
    applyPreset,
  } = mixer;

  const [activeTab, setActiveTab] = useState<"synth" | "youtube">("synth");
  const [ytInputUrl, setYtInputUrl] = useState(DEFAULT_YOUTUBE_PRESETS[0].url);
  const [customTitleInput, setCustomTitleInput] = useState("");
  const [isAddingCustom, setIsAddingCustom] = useState(false);

  // Active YouTube stream state
  const [activeYtTrack, setActiveYtTrack] = useState<{
    label: string;
    url: string;
    embedUrl: string;
  } | null>(null);

  // Audio-only / Compact bar toggle & IFrame JS API controls
  const [isCompactAudioOnly, setIsCompactAudioOnly] = useState<boolean>(false);
  const [isYtPaused, setIsYtPaused] = useState<boolean>(false);
  const [ytVolume, setYtVolume] = useState<number>(80);
  const ytVolumeRef = useRef<number>(80);
  ytVolumeRef.current = ytVolume;
  const ytAutoPausedForBreakRef = useRef<boolean>(false);
  const prevTimerModeRef = useRef<string | undefined>(timerMode);
  const [ytErrorMessage, setYtErrorMessage] = useState<string | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);

  // Persistent YouTube presets (seeded with the 2 defaults: Jazz Quán Cafe & Synthwave Coding)
  const [savedPresets, setSavedPresets] = useLocalPersistentState<YouTubePresetItem[]>(
    "workspace_os_youtube_presets",
    DEFAULT_YOUTUBE_PRESETS
  );

  // One-time migration for legacy removed YouTube presets (never resurrects user-deleted presets on reload)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const MIGRATION_KEY = "workspace_os_youtube_presets_migrated_v1";
    const alreadyMigrated = localStorage.getItem(MIGRATION_KEY) === "true";

    if (!alreadyMigrated) {
      setSavedPresets((prev) => {
        const currentList = Array.isArray(prev) ? prev : [];
        const filtered = currentList.filter((item) => !isLegacyRemovedPreset(item));
        if (filtered.length === 0) {
          return DEFAULT_YOUTUBE_PRESETS;
        }
        return filtered;
      });
      try {
        localStorage.setItem(MIGRATION_KEY, "true");
      } catch {
        // ignore
      }
    }

    setYtInputUrl((prevUrl) => {
      if (
        !prevUrl ||
        REMOVED_LEGACY_VIDEO_IDS.some((vid) => prevUrl.includes(vid))
      ) {
        return DEFAULT_YOUTUBE_PRESETS[0].url;
      }
      return prevUrl;
    });

    setActiveYtTrack((prevTrack) => {
      if (
        prevTrack &&
        REMOVED_LEGACY_VIDEO_IDS.some((vid) => prevTrack.url.includes(vid))
      ) {
        const fallback = DEFAULT_YOUTUBE_PRESETS[0];
        const parsed = parseYouTubeUrl(fallback.url);
        if (parsed) {
          return {
            label: fallback.label,
            url: fallback.url,
            embedUrl: parsed.embedUrl,
          };
        }
      }
      return prevTrack;
    });
  }, [setSavedPresets]);

  const mapYouTubeErrorCode = (code: unknown): string | null => {
    const num = typeof code === "number" ? code : Number(code);
    if (!Number.isFinite(num)) return null;
    if (num === 101 || num === 150) {
      return "Chủ video không cho phép phát nhúng ngoài YouTube (Mã 101/150). Hãy thử kênh khác hoặc mở trực tiếp trên YouTube.";
    }
    if (num === 100) {
      return "Video không tồn tại, đã bị xóa hoặc đang ở chế độ Riêng tư (Mã 100).";
    }
    if (num === 153) {
      return "Cấu hình trình phát nhúng bị từ chối (Mã 153). Vui lòng tải lại hoặc mở trực tiếp trên YouTube.";
    }
    if (num === 2 || num === 5) {
      return `Trình phát YouTube gặp lỗi tải video (Mã ${num}).`;
    }
    return `Không thể phát video YouTube này (Mã lỗi ${num}).`;
  };

  // Listen to YouTube IFrame API state & error messages so play/pause and errors stay synchronized
  useEffect(() => {
    if (!activeYtTrack) return;
    const handleMessage = (event: MessageEvent) => {
      if (
        event.origin !== "https://www.youtube.com" &&
        event.origin !== "https://www.youtube-nocookie.com"
      ) {
        return;
      }
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (data?.event === "onReady" || data?.event === "initialDelivery") {
          setYtErrorMessage(null);
          ytIframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: "command", func: "setVolume", args: [ytVolumeRef.current] }),
            "https://www.youtube.com"
          );
        }
        if (data?.event === "infoDelivery" && data?.info) {
          if (typeof data.info.playerState === "number") {
            // 1 = playing, 2 = paused, 0 = ended
            if (data.info.playerState === 1) {
              setIsYtPaused(false);
              setYtErrorMessage(null);
            }
            if (data.info.playerState === 2 || data.info.playerState === 0) {
              setIsYtPaused(true);
            }
          }
          if (data.info.error !== undefined) {
            const msg = mapYouTubeErrorCode(data.info.error);
            if (msg) setYtErrorMessage(msg);
          }
        } else if (data?.event === "onStateChange" && typeof data?.info === "number") {
          if (data.info === 1) {
            setIsYtPaused(false);
            setYtErrorMessage(null);
          }
          if (data.info === 2 || data.info === 0) setIsYtPaused(true);
        } else if (data?.event === "onError") {
          const msg = mapYouTubeErrorCode(data?.info);
          if (msg) setYtErrorMessage(msg);
        }
      } catch {
        // ignore non-JSON postMessage
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [activeYtTrack]);

  const sendYtCommand = useCallback((func: string, args: unknown[] = []) => {
    if (!ytIframeRef.current?.contentWindow) return;
    ytIframeRef.current.contentWindow.postMessage(
      JSON.stringify({
        event: "command",
        func,
        args,
      }),
      "https://www.youtube.com"
    );
  }, []);

  // Auto-pause YouTube during break sessions when autoPauseOnBreak is enabled
  useEffect(() => {
    const prevMode = prevTimerModeRef.current;
    prevTimerModeRef.current = timerMode;

    if (!activeYtTrack || !autoPauseOnBreak || !timerMode) {
      if (!autoPauseOnBreak) ytAutoPausedForBreakRef.current = false;
      return;
    }

    const isBreak = timerMode === "short_break" || timerMode === "long_break";
    const wasBreak = prevMode === "short_break" || prevMode === "long_break";

    if (isBreak && !isYtPaused) {
      sendYtCommand("pauseVideo");
      setIsYtPaused(true);
      ytAutoPausedForBreakRef.current = true;
    } else if (!isBreak && wasBreak && isTimerRunning && ytAutoPausedForBreakRef.current) {
      sendYtCommand("playVideo");
      setIsYtPaused(false);
      ytAutoPausedForBreakRef.current = false;
    }
  }, [timerMode, isTimerRunning, autoPauseOnBreak, activeYtTrack, isYtPaused, sendYtCommand]);

  const handleToggleYtPlayPause = () => {
    if (isYtPaused) {
      sendYtCommand("playVideo");
      setIsYtPaused(false);
    } else {
      sendYtCommand("pauseVideo");
      setIsYtPaused(true);
    }
  };

  const handleYtVolumeChange = (newVol: number) => {
    const clamped = Math.max(0, Math.min(100, newVol));
    setYtVolume(clamped);
    sendYtCommand("setVolume", [clamped]);
    if (clamped > 0) {
      sendYtCommand("unMute");
    }
  };

  const channelInfo: Record<
    AmbientChannel,
    { label: string; icon: React.ReactNode; color: string }
  > = {
    rain: { label: "Mưa Rơi", icon: <CloudRain className="h-4 w-4" />, color: "text-blue-500" },
    wind: { label: "Gió Rừng", icon: <Wind className="h-4 w-4" />, color: "text-teal-500" },
    stream: { label: "Sóng Trầm", icon: <Waves className="h-4 w-4" />, color: "text-cyan-500" },
    binaural: { label: "Sóng Não 40Hz", icon: <Brain className="h-4 w-4" />, color: "text-purple-500" },
    lofi: { label: "Quán Tĩnh", icon: <Coffee className="h-4 w-4" />, color: "text-amber-500" },
  };

  const handlePlayUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseYouTubeUrl(ytInputUrl);
    if (!parsed) {
      toast.error("Link YouTube không hợp lệ. Vui lòng dán link watch, youtu.be, shorts hoặc playlist.");
      return;
    }

    const matchedPreset = (savedPresets || []).find((p) => p.url === ytInputUrl.trim());
    setYtErrorMessage(null);
    setIsYtPaused(false);
    setActiveYtTrack({
      label:
        customTitleInput.trim() ||
        matchedPreset?.label ||
        "Nhạc YouTube Tập Trung",
      url: ytInputUrl.trim(),
      embedUrl: parsed.embedUrl,
    });
    toast.success("Đang phát nhạc từ YouTube!");
  };

  const handleSelectPreset = (preset: YouTubePresetItem) => {
    const parsed = parseYouTubeUrl(preset.url);
    if (!parsed) return;
    setYtInputUrl(preset.url);
    setYtErrorMessage(null);
    setIsYtPaused(false);
    setActiveYtTrack({
      label: preset.label,
      url: preset.url,
      embedUrl: parsed.embedUrl,
    });
  };

  const handleSaveCustomPreset = () => {
    const targetUrl = ytInputUrl.trim() || activeYtTrack?.url || "";
    const parsed = parseYouTubeUrl(targetUrl);
    if (!parsed) {
      toast.error("Vui lòng nhập hoặc phát một link YouTube hợp lệ trước khi lưu.");
      return;
    }

    const label =
      customTitleInput.trim() ||
      `🎵 Kênh tự lưu #${(savedPresets?.length || 0) + 1}`;

    const newPreset: YouTubePresetItem = {
      id: `yt-custom-${Date.now()}`,
      label,
      url: targetUrl,
      isCustom: true,
    };

    setSavedPresets((prev) => [...(prev || []), newPreset]);
    setCustomTitleInput("");
    setIsAddingCustom(false);
    toast.success(`Đã lưu "${label}" vào danh sách kênh yêu thích!`);
  };

  const handleDeletePreset = (id: string, label: string) => {
    setSavedPresets((prev) => (prev || []).filter((item) => item.id !== id));
    toast.success(`Đã xóa kênh "${label}"`);
  };

  return (
    <div className={cn("rounded-xl border bg-card/60 p-4 shadow-xs space-y-3.5", compact && "p-3")}>
      {/* Header & Master Controls */}
      <div className="flex items-center justify-between pb-2 border-b">
        <div className="flex items-center gap-2 min-w-0">
          <Volume2 className="h-4 w-4 text-primary shrink-0" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground truncate">
            Âm thanh Môi trường
          </h3>
          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full border text-[10px] font-medium text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10 shrink-0">
            Synth chạy xuyên trang
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleMute}
            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            title={isMuted ? "Bật âm thanh tự nhiên" : "Tắt tiếng âm thanh tự nhiên"}
            aria-label={isMuted ? "Bật âm thanh tự nhiên" : "Tắt tiếng âm thanh tự nhiên"}
          >
            {isMuted ? (
              <VolumeX className="h-3.5 w-3.5 text-destructive" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </Button>

          <Button
            size="sm"
            variant={isPlaying ? "destructive" : "default"}
            onClick={togglePlay}
            className="h-7 text-xs px-2.5 gap-1.5"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3 w-3" />
                <span>Tạm dừng Synth</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3" />
                <span>Bật âm thanh</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Mode Switcher Tabs: Synthesizer vs YouTube Link/Lofi */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted/60 border text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setActiveTab("synth")}
          className={cn(
            "min-w-0 py-1.5 px-2 rounded-md transition-all flex items-center justify-center gap-1.5",
            activeTab === "synth"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="truncate">🎛️ Âm thanh tự nhiên (Synthesizer)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("youtube")}
          className={cn(
            "min-w-0 py-1.5 px-2 rounded-md transition-all flex items-center justify-center gap-1.5",
            activeTab === "youtube"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="truncate">▶️ Nhạc YouTube (Link / Lofi)</span>
          {activeYtTrack && (
            <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
          )}
        </button>
      </div>

      {/* TAB 1: NATIVE WEB AUDIO SYNTHESIZER */}
      <div className={cn("space-y-3", activeTab !== "synth" && "hidden")}>
        {/* Presets Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.entries(AMBIENT_PRESETS).map(([key, preset]) => {
            const isSelected = activePresetKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={cn(
                  "px-2 py-1 rounded-md text-[11px] font-medium border transition-colors flex items-center gap-1",
                  isSelected
                    ? "bg-primary/15 border-primary/40 text-primary font-semibold"
                    : "bg-background hover:bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                <Sparkles className="h-3 w-3 text-primary" />
                <span>{preset.name}</span>
              </button>
            );
          })}
        </div>

        {/* 5 Channels Volume Sliders */}
        <div className="space-y-2 pt-1">
          {(Object.keys(channelInfo) as AmbientChannel[]).map((ch) => {
            const info = channelInfo[ch];
            const val = volumes[ch];
            const percent = Math.round(val * 100);

            return (
              <div key={ch} className="flex items-center gap-2 text-xs">
                <span className={cn("shrink-0", info.color)}>{info.icon}</span>
                <span className="w-24 truncate font-medium text-foreground text-[11px]">
                  {info.label}
                </span>

                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={percent}
                  aria-label={`Âm lượng ${info.label}`}
                  onChange={(e) => setChannelVolume(ch, parseFloat(e.target.value) / 100)}
                  className="flex-1 h-1.5 bg-secondary rounded-lg appearance-none cursor-pointer accent-primary"
                />

                <span className="w-8 text-right font-mono text-[10px] text-muted-foreground">
                  {percent}%
                </span>
              </div>
            );
          })}
        </div>

        {onToggleAutoPauseOnBreak && (
          <div className="flex items-center justify-between pt-2 border-t text-xs">
            <label
              htmlFor="synth-auto-pause-break"
              className="text-[11px] text-muted-foreground cursor-pointer select-none"
            >
              Tự tạm dừng nhạc nền khi sang giờ nghỉ
            </label>
            <Switch
              id="synth-auto-pause-break"
              aria-label="Tự tạm dừng nhạc nền khi sang giờ nghỉ"
              checked={autoPauseOnBreak}
              onCheckedChange={onToggleAutoPauseOnBreak}
            />
          </div>
        )}
      </div>

      {/* TAB 2: YOUTUBE MUSIC / VIDEO EMBED CONTROLS */}
      <div className={cn("space-y-3", activeTab !== "youtube" && "hidden")}>
        <p className="text-[11px] text-muted-foreground">
          Nhạc YouTube phát trong Focus Studio (chỉ Synthesizer chạy nền xuyên trang khi rời Studio).
        </p>
        {/* 1. URL Input Bar */}
        <form onSubmit={handlePlayUrl} className="flex items-center gap-1.5">
          <Input
            value={ytInputUrl}
            onChange={(e) => setYtInputUrl(e.target.value)}
            placeholder="Dán link YouTube (watch, youtu.be, shorts, playlist)..."
            spellCheck={false}
            className="h-8 text-xs bg-background flex-1"
          />
          <Button
            type="submit"
            size="sm"
            className="h-8 text-xs px-3 gap-1.5 shrink-0 bg-rose-600 hover:bg-rose-700 text-white"
          >
            <Play className="h-3 w-3 fill-white" />
            <span>Phát nhạc</span>
          </Button>
        </form>

        {/* 2. Quick Preset Lofi / Study Channels + Custom Saved Presets */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-medium">Kênh Lofi / Nhạc tập trung gợi ý:</span>
            <button
              type="button"
              onClick={() => setIsAddingCustom((prev) => !prev)}
              className="text-primary hover:underline font-semibold flex items-center gap-0.5"
            >
              <Plus className="h-3 w-3" />
              <span>Lưu link hiện tại</span>
            </button>
          </div>

          {isAddingCustom && (
            <div className="flex items-center gap-1.5 p-2 rounded-lg border bg-background/80">
              <Input
                value={customTitleInput}
                onChange={(e) => setCustomTitleInput(e.target.value)}
                placeholder="Tên kênh (VD: Nhạc Baroque đọc sách)..."
                className="h-7 text-xs flex-1"
              />
              <Button
                type="button"
                size="sm"
                onClick={handleSaveCustomPreset}
                className="h-7 text-[11px] px-2.5"
              >
                Lưu
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {Array.isArray(savedPresets) &&
              savedPresets
                .filter((preset) => !isLegacyRemovedPreset(preset))
                .map((preset) => {
                  const isSelected = activeYtTrack?.url === preset.url;
                  return (
                    <div
                      key={preset.id}
                      className={cn(
                        "inline-flex items-center rounded-md text-[11px] font-medium border transition-colors overflow-hidden",
                        isSelected
                          ? "bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400 font-semibold"
                          : "bg-background hover:bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className="px-2.5 py-1 text-left truncate max-w-[165px]"
                      >
                        {preset.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(preset.id, preset.label)}
                        className="px-1.5 py-1 hover:bg-destructive/15 hover:text-destructive transition-colors border-l"
                        title="Xóa kênh này"
                        aria-label={`Xóa kênh ${preset.label}`}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
          </div>
        </div>

        {/* 3. Audio-Only / Compact Mode Toggle Switch */}
        <div className="flex items-center justify-between pt-1 border-t text-xs">
          <label
            htmlFor="yt-compact-mode-toggle"
            className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none"
          >
            {isCompactAudioOnly ? (
              <EyeOff className="h-3.5 w-3.5 text-primary" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span>Ẩn hình video (Chỉ hiện thanh điều khiển nhỏ)</span>
          </label>
          <Switch
            id="yt-compact-mode-toggle"
            aria-label="Ẩn hình video YouTube"
            checked={isCompactAudioOnly}
            onCheckedChange={setIsCompactAudioOnly}
          />
        </div>
      </div>

      {/* PERSISTENT YOUTUBE EMBED PLAYER (kept in stable DOM slot without portal remounting when toggling Zen Mode) */}
      {activeYtTrack && (
        <div
          className={cn(
            "rounded-xl border bg-background/95 overflow-hidden transition-all",
            isZenMode
              ? "fixed inset-x-3 bottom-16 w-auto sm:left-auto sm:right-6 sm:w-80 z-[46] shadow-2xl border-primary/30 backdrop-blur-md"
              : "relative mt-2 shadow-xs"
          )}
        >
              {isCompactAudioOnly ? (
                /* Clean Custom Compact Audio Control Bar (when "Ẩn hình video" is ON) */
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-card/90 text-xs">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={handleToggleYtPlayPause}
                      className="h-7 w-7 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shrink-0 transition-colors shadow-xs"
                      title={isYtPaused ? "Tiếp tục phát" : "Tạm dừng"}
                      aria-label={isYtPaused ? "Tiếp tục phát nhạc YouTube" : "Tạm dừng nhạc YouTube"}
                    >
                      {isYtPaused ? (
                        <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
                      ) : (
                        <Pause className="h-3.5 w-3.5 fill-white" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Music
                          className={cn(
                            "h-3 w-3 text-rose-500 shrink-0",
                            !isYtPaused && "animate-pulse"
                          )}
                        />
                        <span className="font-semibold text-[11px] text-foreground truncate">
                          {activeYtTrack.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <Volume2 className="h-3 w-3 text-muted-foreground shrink-0" />
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="5"
                          value={ytVolume}
                          aria-label="Âm lượng nhạc YouTube"
                          onChange={(e) => handleYtVolumeChange(Number(e.target.value))}
                          className="w-20 sm:w-24 h-1 bg-secondary rounded-lg appearance-none cursor-pointer accent-rose-600"
                          title={`Âm lượng YouTube: ${ytVolume}%`}
                        />
                        <span className="text-[10px] font-mono text-muted-foreground w-7">
                          {ytVolume}%
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsCompactAudioOnly(false)}
                      className="px-2 py-1 rounded-md border bg-background hover:bg-muted text-[10px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                      title="Hiện khung hình video"
                    >
                      Hiện video
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveYtTrack(null)}
                      className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                      title="Dừng phát nhạc YouTube"
                      aria-label="Dừng phát nhạc YouTube"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                /* Standard Mini Header Bar when Video is visible */
                <div className="flex items-center justify-between px-3 py-1.5 border-b bg-muted/40 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Music className="h-3.5 w-3.5 text-rose-500 animate-pulse shrink-0" />
                    <span className="font-semibold text-foreground truncate">
                      {activeYtTrack.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={activeYtTrack.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      title="Mở trực tiếp trên YouTube"
                      aria-label="Mở trực tiếp trên YouTube"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setIsCompactAudioOnly(true)}
                      className="px-1.5 py-0.5 rounded text-[10px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      title="Ẩn hình video (Chỉ hiện thanh điều khiển nhỏ)"
                    >
                      Thu nhỏ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setYtErrorMessage(null);
                        setActiveYtTrack(null);
                      }}
                      className="p-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                      title="Dừng phát nhạc YouTube"
                      aria-label="Dừng phát nhạc YouTube"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {ytErrorMessage && (
                <div
                  role="alert"
                  className="flex flex-col gap-1.5 px-3 py-2 bg-destructive/10 border-b border-destructive/20 text-[11px] text-destructive"
                >
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span className="leading-snug">{ytErrorMessage}</span>
                  </div>
                  <a
                    href={activeYtTrack.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold underline w-fit hover:opacity-80"
                  >
                    <span>Mở trực tiếp trên YouTube</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              <div
                className={cn(
                  "bg-black transition-all duration-200 overflow-hidden",
                  isCompactAudioOnly
                    ? "h-0 opacity-0 pointer-events-none"
                    : "w-full aspect-video"
                )}
              >
                <iframe
                  key={activeYtTrack.embedUrl}
                  ref={ytIframeRef}
                  src={activeYtTrack.embedUrl}
                  title={activeYtTrack.label}
                  referrerPolicy="strict-origin-when-cross-origin"
                  className={cn(
                    "border-0",
                    isCompactAudioOnly ? "w-[320px] h-[180px]" : "w-full h-full"
                  )}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  onLoad={() => {
                    const cw = ytIframeRef.current?.contentWindow;
                    if (!cw) return;
                    try {
                      cw.postMessage(
                        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
                        "https://www.youtube.com"
                      );
                      ["onReady", "onStateChange", "onError"].forEach((evt) => {
                        cw.postMessage(
                          JSON.stringify({
                            event: "command",
                            func: "addEventListener",
                            args: [evt],
                            id: 1,
                            channel: "widget",
                          }),
                          "https://www.youtube.com"
                        );
                      });
                    } catch {
                      // ignore cross-origin postMessage errors
                    }
                  }}
                />
              </div>
            </div>
      )}
    </div>
  );
}
