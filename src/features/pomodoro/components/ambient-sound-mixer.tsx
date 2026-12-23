"use client";

import React, { useState, useRef, useEffect } from "react";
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
  Cloud,
  Upload,
  Trash2,
  SkipBack,
  SkipForward,
  Repeat1,
  HardDrive,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  useAmbientSoundMixer,
  AmbientChannel,
  AMBIENT_PRESETS,
} from "../hooks/use-ambient-sound-mixer";
import { useFocusMediaStore } from "../store/use-focus-media-store";
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  formatAudioDuration,
  formatFileSize,
} from "../lib/local-audio-library";
import {
  parseSoundCloudUrl,
  parseYouTubeUrl,
} from "../lib/media-url-parser";
import { useLocalPersistentState } from "@/lib/offline/local-persistence";
import { toast } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

export { parseYouTubeUrl, parseSoundCloudUrl };

export interface MediaPresetItem {
  id: string;
  label: string;
  url: string;
  isCustom?: boolean;
}

export type YouTubePresetItem = MediaPresetItem;

const DEFAULT_YOUTUBE_PRESETS: MediaPresetItem[] = [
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

const DEFAULT_SOUNDCLOUD_PRESETS: MediaPresetItem[] = [];

const REMOVED_LEGACY_PRESET_IDS = new Set(["yt-lofi-girl", "yt-piano-focus"]);
const REMOVED_LEGACY_VIDEO_IDS = ["jfKfPfyJRdk", "4oStw0r33so"];

function isLegacyRemovedPreset(preset: Partial<MediaPresetItem> | null | undefined): boolean {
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

interface AmbientSoundMixerProps {
  mixer: ReturnType<typeof useAmbientSoundMixer>;
  compact?: boolean;
  isZenMode?: boolean;
  timerMode?: string;
  isTimerRunning?: boolean;
  autoPauseOnBreak?: boolean;
  onToggleAutoPauseOnBreak?: (checked: boolean) => void;
}

type MixerTab = "synth" | "youtube" | "soundcloud" | "uploads";

export function AmbientSoundMixer({
  mixer,
  compact = false,
  autoPauseOnBreak = false,
  onToggleAutoPauseOnBreak,
}: AmbientSoundMixerProps) {
  const {
    isPlaying,
    isMuted: synthMuted,
    volumes,
    activePresetKey,
    togglePlay,
    toggleMute: toggleSynthMute,
    setChannelVolume,
    applyPreset,
  } = mixer;

  const activeTrack = useFocusMediaStore((s) => s.activeTrack);
  const isPaused = useFocusMediaStore((s) => s.isPaused);
  const mediaVolume = useFocusMediaStore((s) => s.volume);
  const mediaMuted = useFocusMediaStore((s) => s.isMuted);
  const isExpanded = useFocusMediaStore((s) => s.isExpanded);
  const repeatOne = useFocusMediaStore((s) => s.repeatOne);
  const currentTimeSec = useFocusMediaStore((s) => s.currentTimeSec);
  const durationSec = useFocusMediaStore((s) => s.durationSec);
  const errorMessage = useFocusMediaStore((s) => s.errorMessage);
  const uploadedTracks = useFocusMediaStore((s) => s.uploadedTracks);
  const uploadsHydrated = useFocusMediaStore((s) => s.uploadsHydrated);

  const hydratePrefs = useFocusMediaStore((s) => s.hydratePrefs);
  const hydrateUploads = useFocusMediaStore((s) => s.hydrateUploads);
  const playYouTubeTrack = useFocusMediaStore((s) => s.playYouTubeTrack);
  const playSoundCloudTrack = useFocusMediaStore((s) => s.playSoundCloudTrack);
  const playUploadedTrack = useFocusMediaStore((s) => s.playUploadedTrack);
  const playNextUploaded = useFocusMediaStore((s) => s.playNextUploaded);
  const playPrevUploaded = useFocusMediaStore((s) => s.playPrevUploaded);
  const togglePlayPause = useFocusMediaStore((s) => s.togglePlayPause);
  const setMediaVolume = useFocusMediaStore((s) => s.setVolume);
  const toggleMediaMute = useFocusMediaStore((s) => s.toggleMute);
  const seekTo = useFocusMediaStore((s) => s.seekTo);
  const setIsExpanded = useFocusMediaStore((s) => s.setIsExpanded);
  const toggleRepeatOne = useFocusMediaStore((s) => s.toggleRepeatOne);
  const stopTrack = useFocusMediaStore((s) => s.stopTrack);
  const addUploadedFiles = useFocusMediaStore((s) => s.addUploadedFiles);
  const removeUploadedTrack = useFocusMediaStore((s) => s.removeUploadedTrack);

  const [activeTab, setActiveTab] = useState<MixerTab>("synth");
  const [ytInputUrl, setYtInputUrl] = useState(DEFAULT_YOUTUBE_PRESETS[0].url);
  const [ytCustomTitle, setYtCustomTitle] = useState("");
  const [isAddingYtCustom, setIsAddingYtCustom] = useState(false);

  const [scInputUrl, setScInputUrl] = useState("");
  const [scCustomTitle, setScCustomTitle] = useState("");
  const [isAddingScCustom, setIsAddingScCustom] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [savedYtPresets, setSavedYtPresets] = useLocalPersistentState<MediaPresetItem[]>(
    "workspace_os_youtube_presets",
    DEFAULT_YOUTUBE_PRESETS
  );
  const [savedScPresets, setSavedScPresets] = useLocalPersistentState<MediaPresetItem[]>(
    "workspace_os_soundcloud_presets",
    DEFAULT_SOUNDCLOUD_PRESETS
  );

  useEffect(() => {
    hydratePrefs();
    if (!uploadsHydrated) {
      void hydrateUploads();
    }
  }, [hydratePrefs, hydrateUploads, uploadsHydrated]);

  // One-time migration for legacy removed YouTube presets
  useEffect(() => {
    if (typeof window === "undefined") return;
    const MIGRATION_KEY = "workspace_os_youtube_presets_migrated_v1";
    if (localStorage.getItem(MIGRATION_KEY) === "true") return;
    setSavedYtPresets((prev) => {
      const filtered = (Array.isArray(prev) ? prev : []).filter(
        (item) => !isLegacyRemovedPreset(item)
      );
      return filtered.length === 0 ? DEFAULT_YOUTUBE_PRESETS : filtered;
    });
    try {
      localStorage.setItem(MIGRATION_KEY, "true");
    } catch {
      // ignore
    }
  }, [setSavedYtPresets]);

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

  // YouTube handlers
  const handlePlayYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = ytInputUrl.trim();
    if (parseSoundCloudUrl(raw)) {
      const matchedSc = (savedScPresets || []).find((p) => p.url === raw);
      const ok = playSoundCloudTrack(raw, scCustomTitle.trim() || matchedSc?.label);
      if (ok) {
        setActiveTab("soundcloud");
        toast.success("Phát hiện link SoundCloud — đang phát xuyên trang!");
      }
      return;
    }

    const matched = (savedYtPresets || []).find((p) => p.url === raw);
    const ok = playYouTubeTrack(raw, ytCustomTitle.trim() || matched?.label);
    if (!ok) {
      toast.error(
        "Link YouTube không hợp lệ. Vui lòng dán link watch, youtu.be, shorts hoặc playlist."
      );
      return;
    }
    toast.success("Đang phát nhạc YouTube xuyên trang!");
  };

  const handleSaveYtPreset = () => {
    const targetUrl =
      ytInputUrl.trim() ||
      (activeTrack?.source === "youtube" ? activeTrack.url || "" : "");
    if (!parseYouTubeUrl(targetUrl)) {
      toast.error("Vui lòng nhập link YouTube hợp lệ trước khi lưu.");
      return;
    }
    const label =
      ytCustomTitle.trim() || `🎵 Kênh YT #${(savedYtPresets?.length || 0) + 1}`;
    setSavedYtPresets((prev) => [
      ...(prev || []),
      { id: `yt-custom-${Date.now()}`, label, url: targetUrl, isCustom: true },
    ]);
    setYtCustomTitle("");
    setIsAddingYtCustom(false);
    toast.success(`Đã lưu "${label}"!`);
  };

  // SoundCloud handlers
  const handlePlaySoundCloud = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = scInputUrl.trim();
    if (parseYouTubeUrl(raw)) {
      const matchedYt = (savedYtPresets || []).find((p) => p.url === raw);
      const ok = playYouTubeTrack(raw, ytCustomTitle.trim() || matchedYt?.label);
      if (ok) {
        setActiveTab("youtube");
        toast.success("Phát hiện link YouTube — đang phát xuyên trang!");
      }
      return;
    }

    const matched = (savedScPresets || []).find((p) => p.url === raw);
    const ok = playSoundCloudTrack(raw, scCustomTitle.trim() || matched?.label);
    if (!ok) {
      toast.error(
        "Link SoundCloud không hợp lệ. Vui lòng dán link bài hát, playlist (sets) hoặc on.soundcloud.com."
      );
      return;
    }
    toast.success("Đang phát nhạc SoundCloud xuyên trang!");
  };

  const handleSaveScPreset = () => {
    const targetUrl =
      scInputUrl.trim() ||
      (activeTrack?.source === "soundcloud" ? activeTrack.url || "" : "");
    const parsed = parseSoundCloudUrl(targetUrl);
    if (!parsed) {
      toast.error("Vui lòng nhập link SoundCloud hợp lệ trước khi lưu.");
      return;
    }
    const label =
      scCustomTitle.trim() || `☁️ SoundCloud #${(savedScPresets?.length || 0) + 1}`;
    setSavedScPresets((prev) => [
      ...(prev || []),
      {
        id: `sc-custom-${Date.now()}`,
        label,
        url: parsed.canonicalUrl,
        isCustom: true,
      },
    ]);
    setScCustomTitle("");
    setIsAddingScCustom(false);
    toast.success(`Đã lưu "${label}"!`);
  };

  // Local Upload handlers
  const handleFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsUploading(true);
    try {
      const { saved, errors } = await addUploadedFiles(files);
      if (saved.length > 0) {
        toast.success(
          saved.length === 1
            ? `Đã lưu "${saved[0].title}" vào kho nhạc máy!`
            : `Đã lưu ${saved.length} bài nhạc vào kho nhạc máy!`
        );
        if (!activeTrack) {
          playUploadedTrack(saved[0]);
        }
      }
      if (errors.length > 0) {
        toast.error(errors[0]);
      }
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const totalUploadBytes = uploadedTracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);

  return (
    <div className={cn("rounded-xl border bg-card/60 p-4 shadow-xs space-y-3.5", compact && "p-3")}>
      {/* Header & Master Synth Controls */}
      <div className="flex items-center justify-between pb-2 border-b gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Volume2 className="h-4 w-4 text-primary shrink-0" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground truncate">
            Âm thanh Focus
          </h3>
          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full border text-[10px] font-medium text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10 shrink-0">
            Chạy xuyên trang
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleSynthMute}
            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            title={synthMuted ? "Bật tiếng Synth" : "Tắt tiếng Synth"}
            aria-label={synthMuted ? "Bật tiếng Synth" : "Tắt tiếng Synth"}
          >
            {synthMuted ? (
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
                <span>Dừng Synth</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3" />
                <span>Bật Synth</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* 4-Source Switcher Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-muted/60 border text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setActiveTab("synth")}
          className={cn(
            "min-w-0 py-1.5 px-2 rounded-md transition-all flex items-center justify-center gap-1",
            activeTab === "synth"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="truncate">🎛️ Synth</span>
          {isPlaying && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("youtube")}
          className={cn(
            "min-w-0 py-1.5 px-2 rounded-md transition-all flex items-center justify-center gap-1",
            activeTab === "youtube"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="truncate">▶️ YouTube</span>
          {activeTrack?.source === "youtube" && (
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("soundcloud")}
          className={cn(
            "min-w-0 py-1.5 px-2 rounded-md transition-all flex items-center justify-center gap-1",
            activeTab === "soundcloud"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="truncate">☁️ SoundCloud</span>
          {activeTrack?.source === "soundcloud" && (
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 animate-pulse shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("uploads")}
          className={cn(
            "min-w-0 py-1.5 px-2 rounded-md transition-all flex items-center justify-center gap-1",
            activeTab === "uploads"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <span className="truncate">📁 Nhạc máy</span>
          {activeTrack?.source === "upload" ? (
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse shrink-0" />
          ) : uploadedTracks.length > 0 ? (
            <span className="text-[9px] font-mono text-muted-foreground shrink-0">
              {uploadedTracks.length}
            </span>
          ) : null}
        </button>
      </div>

      {/* TAB 1: NATIVE WEB AUDIO SYNTHESIZER */}
      <div className={cn("space-y-3", activeTab !== "synth" && "hidden")}>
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
      </div>

      {/* TAB 2: YOUTUBE */}
      <div className={cn("space-y-3", activeTab !== "youtube" && "hidden")}>
        <p className="text-[11px] text-muted-foreground">
          Nhạc YouTube tiếp tục phát nền khi bạn chuyển sang Dashboard, Tasks, Boards hay Notes.
        </p>

        <form onSubmit={handlePlayYouTube} className="flex items-center gap-1.5">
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
            <span>Phát</span>
          </Button>
        </form>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-medium">Kênh YouTube yêu thích:</span>
            <button
              type="button"
              onClick={() => setIsAddingYtCustom((prev) => !prev)}
              className="text-primary hover:underline font-semibold flex items-center gap-0.5"
            >
              <Plus className="h-3 w-3" />
              <span>Lưu link hiện tại</span>
            </button>
          </div>

          {isAddingYtCustom && (
            <div className="flex items-center gap-1.5 p-2 rounded-lg border bg-background/80">
              <Input
                value={ytCustomTitle}
                onChange={(e) => setYtCustomTitle(e.target.value)}
                placeholder="Tên kênh (VD: Nhạc Baroque đọc sách)..."
                className="h-7 text-xs flex-1"
              />
              <Button type="button" size="sm" onClick={handleSaveYtPreset} className="h-7 text-[11px] px-2.5">
                Lưu
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {Array.isArray(savedYtPresets) &&
              savedYtPresets
                .filter((preset) => !isLegacyRemovedPreset(preset))
                .map((preset) => {
                  const isSelected =
                    activeTrack?.source === "youtube" && activeTrack.url === preset.url;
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
                        onClick={() => {
                          setYtInputUrl(preset.url);
                          playYouTubeTrack(preset.url, preset.label);
                        }}
                        className="px-2.5 py-1 text-left truncate max-w-[165px]"
                      >
                        {preset.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedYtPresets((prev) =>
                            (prev || []).filter((item) => item.id !== preset.id)
                          );
                          toast.success(`Đã xóa kênh "${preset.label}"`);
                        }}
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
      </div>

      {/* TAB 3: SOUNDCLOUD */}
      <div className={cn("space-y-3", activeTab !== "soundcloud" && "hidden")}>
        <p className="text-[11px] text-muted-foreground">
          Dán link bài hát hoặc playlist (sets) từ SoundCloud — tự chạy xuyên trang khi chuyển tab.
        </p>

        <form onSubmit={handlePlaySoundCloud} className="flex items-center gap-1.5">
          <Input
            value={scInputUrl}
            onChange={(e) => setScInputUrl(e.target.value)}
            placeholder="https://soundcloud.com/artist/track hoặc .../sets/playlist..."
            spellCheck={false}
            className="h-8 text-xs bg-background flex-1"
          />
          <Button
            type="submit"
            size="sm"
            className="h-8 text-xs px-3 gap-1.5 shrink-0 bg-orange-500 hover:bg-orange-600 text-white"
          >
            <Play className="h-3 w-3 fill-white" />
            <span>Phát</span>
          </Button>
        </form>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-medium">Danh sách SoundCloud đã lưu:</span>
            <button
              type="button"
              onClick={() => setIsAddingScCustom((prev) => !prev)}
              className="text-primary hover:underline font-semibold flex items-center gap-0.5"
            >
              <Plus className="h-3 w-3" />
              <span>Lưu link hiện tại</span>
            </button>
          </div>

          {isAddingScCustom && (
            <div className="flex items-center gap-1.5 p-2 rounded-lg border bg-background/80">
              <Input
                value={scCustomTitle}
                onChange={(e) => setScCustomTitle(e.target.value)}
                placeholder="Tên bài / playlist SoundCloud..."
                className="h-7 text-xs flex-1"
              />
              <Button type="button" size="sm" onClick={handleSaveScPreset} className="h-7 text-[11px] px-2.5">
                Lưu
              </Button>
            </div>
          )}

          {Array.isArray(savedScPresets) && savedScPresets.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {savedScPresets.map((preset) => {
                const isSelected =
                  activeTrack?.source === "soundcloud" && activeTrack.url === preset.url;
                return (
                  <div
                    key={preset.id}
                    className={cn(
                      "inline-flex items-center rounded-md text-[11px] font-medium border transition-colors overflow-hidden",
                      isSelected
                        ? "bg-orange-500/15 border-orange-500/40 text-orange-600 dark:text-orange-400 font-semibold"
                        : "bg-background hover:bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setScInputUrl(preset.url);
                        playSoundCloudTrack(preset.url, preset.label);
                      }}
                      className="px-2.5 py-1 text-left truncate max-w-[175px]"
                    >
                      {preset.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSavedScPresets((prev) =>
                          (prev || []).filter((item) => item.id !== preset.id)
                        );
                        toast.success(`Đã xóa "${preset.label}"`);
                      }}
                      className="px-1.5 py-1 hover:bg-destructive/15 hover:text-destructive transition-colors border-l"
                      title="Xóa"
                      aria-label={`Xóa ${preset.label}`}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground/80 italic">
              Chưa lưu link nào. Dán link SoundCloud phía trên rồi bấm “Lưu link hiện tại”.
            </p>
          )}
        </div>
      </div>

      {/* TAB 4: LOCAL UPLOADED AUDIO LIBRARY (IndexedDB) */}
      <div className={cn("space-y-3", activeTab !== "uploads" && "hidden")}>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            void handleFilesSelected(e.dataTransfer.files);
          }}
          className={cn(
            "rounded-lg border border-dashed p-3 text-center transition-colors",
            isDraggingFile
              ? "border-primary bg-primary/10"
              : "border-border/80 bg-background/50 hover:bg-muted/40"
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={`audio/*,${ACCEPTED_AUDIO_EXTENSIONS.join(",")}`}
            onChange={(e) => void handleFilesSelected(e.target.files)}
            className="hidden"
          />
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-left min-w-0">
              <div className="h-8 w-8 rounded-lg bg-indigo-500/15 text-indigo-500 flex items-center justify-center shrink-0">
                {isUploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">
                  Tải nhạc từ máy (MP3, WAV, M4A, OGG, FLAC)
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Tối đa 50 MB/tệp • Lưu ngoại tuyến trên trình duyệt, phát cả khi mất mạng
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="h-7 text-[11px] px-2.5 shrink-0"
            >
              {isUploading ? "Đang lưu..." : "Chọn tệp nhạc"}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="font-medium flex items-center gap-1">
            <HardDrive className="h-3.5 w-3.5" />
            <span>Kho nhạc trên máy ({uploadedTracks.length} bài)</span>
          </span>
          <span className="font-mono text-[10px]">{formatFileSize(totalUploadBytes)}</span>
        </div>

        {uploadedTracks.length > 0 ? (
          <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
            {uploadedTracks.map((track) => {
              const isCurrent =
                activeTrack?.source === "upload" && activeTrack.uploadId === track.id;
              return (
                <div
                  key={track.id}
                  className={cn(
                    "flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors",
                    isCurrent
                      ? "bg-indigo-500/10 border-indigo-500/40"
                      : "bg-background/70 hover:bg-muted/60"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isCurrent) {
                        togglePlayPause();
                      } else {
                        playUploadedTrack(track);
                      }
                    }}
                    className={cn(
                      "h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition-colors",
                      isCurrent
                        ? "bg-indigo-600 text-white"
                        : "bg-muted text-foreground hover:bg-indigo-600 hover:text-white"
                    )}
                    aria-label={isCurrent && !isPaused ? `Tạm dừng ${track.title}` : `Phát ${track.title}`}
                  >
                    {isCurrent && !isPaused ? (
                      <Pause className="h-3 w-3 fill-current" />
                    ) : (
                      <Play className="h-3 w-3 fill-current ml-0.5" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "truncate text-[11px] font-medium",
                        isCurrent ? "text-indigo-600 dark:text-indigo-400 font-semibold" : "text-foreground"
                      )}
                    >
                      {track.title}
                    </p>
                    <p className="text-[10px] text-muted-foreground font-mono">
                      {formatAudioDuration(track.durationSec)} • {formatFileSize(track.sizeBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void removeUploadedTrack(track.id);
                      toast.success(`Đã xóa "${track.title}"`);
                    }}
                    className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                    title="Xóa bài này"
                    aria-label={`Xóa ${track.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground/80 italic text-center py-2">
            Chưa có bài nhạc nào. Kéo thả hoặc bấm “Chọn tệp nhạc” để thêm nhạc riêng của bạn.
          </p>
        )}
      </div>

      {/* Shared Auto-Pause on Break Toggle */}
      {onToggleAutoPauseOnBreak && (
        <div className="flex items-center justify-between pt-2 border-t text-xs">
          <label
            htmlFor="focus-audio-auto-pause-break"
            className="text-[11px] text-muted-foreground cursor-pointer select-none"
          >
            Tự tạm dừng nhạc nền (Synth & Media) khi sang giờ nghỉ
          </label>
          <Switch
            id="focus-audio-auto-pause-break"
            aria-label="Tự tạm dừng nhạc nền khi sang giờ nghỉ"
            checked={autoPauseOnBreak}
            onCheckedChange={onToggleAutoPauseOnBreak}
          />
        </div>
      )}

      {/* INLINE NOW-PLAYING CONTROLLER (actual iframe/<audio> lives inside GlobalFocusMediaHost so it never unmounts!) */}
      {activeTrack && (
        <div className="rounded-xl border bg-background/95 overflow-hidden shadow-xs">
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {activeTrack.source === "upload" && uploadedTracks.length > 1 && (
                <button
                  type="button"
                  onClick={playPrevUploaded}
                  className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  title="Bài trước"
                  aria-label="Bài trước"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={togglePlayPause}
                className={cn(
                  "h-7 w-7 rounded-full text-white flex items-center justify-center shrink-0 transition-colors shadow-xs",
                  activeTrack.source === "youtube"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : activeTrack.source === "soundcloud"
                      ? "bg-orange-500 hover:bg-orange-600"
                      : "bg-indigo-600 hover:bg-indigo-700"
                )}
                aria-label={isPaused ? "Tiếp tục phát" : "Tạm dừng"}
              >
                {isPaused ? (
                  <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5 fill-white" />
                )}
              </button>

              {activeTrack.source === "upload" && uploadedTracks.length > 1 && (
                <button
                  type="button"
                  onClick={playNextUploaded}
                  className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  title="Bài tiếp"
                  aria-label="Bài tiếp"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  {activeTrack.source === "youtube" ? (
                    <Music className={cn("h-3 w-3 text-rose-500 shrink-0", !isPaused && "animate-pulse")} />
                  ) : activeTrack.source === "soundcloud" ? (
                    <Cloud className={cn("h-3 w-3 text-orange-500 shrink-0", !isPaused && "animate-pulse")} />
                  ) : (
                    <HardDrive className={cn("h-3 w-3 text-indigo-500 shrink-0", !isPaused && "animate-pulse")} />
                  )}
                  <span className="font-semibold text-[11px] text-foreground truncate">
                    {activeTrack.label}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 mt-1">
                  <button
                    type="button"
                    onClick={toggleMediaMute}
                    className="text-muted-foreground hover:text-foreground shrink-0"
                    aria-label={mediaMuted ? "Bật tiếng" : "Tắt tiếng"}
                  >
                    {mediaMuted || mediaVolume === 0 ? (
                      <VolumeX className="h-3 w-3 text-destructive" />
                    ) : (
                      <Volume2 className="h-3 w-3" />
                    )}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={mediaMuted ? 0 : mediaVolume}
                    aria-label="Âm lượng nhạc"
                    onChange={(e) => setMediaVolume(Number(e.target.value))}
                    className="w-20 sm:w-24 h-1 bg-secondary rounded-lg appearance-none cursor-pointer accent-primary"
                  />
                  <span className="text-[10px] font-mono text-muted-foreground w-7">
                    {mediaMuted ? 0 : mediaVolume}%
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {activeTrack.source === "upload" && (
                <button
                  type="button"
                  onClick={toggleRepeatOne}
                  className={cn(
                    "p-1 rounded-md transition-colors",
                    repeatOne
                      ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  )}
                  title={repeatOne ? "Đang lặp 1 bài" : "Lặp 1 bài"}
                  aria-label="Lặp 1 bài"
                >
                  <Repeat1 className="h-3.5 w-3.5" />
                </button>
              )}
              {activeTrack.url && (
                <a
                  href={activeTrack.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  title="Mở liên kết gốc"
                  aria-label="Mở liên kết gốc"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {(activeTrack.source === "youtube" || activeTrack.source === "soundcloud") && (
                <button
                  type="button"
                  onClick={() => setIsExpanded(!isExpanded)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border bg-background hover:bg-muted text-[10px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                  title={isExpanded ? "Ẩn khung phát" : "Hiện khung phát"}
                >
                  {isExpanded ? (
                    <>
                      <EyeOff className="h-3 w-3" />
                      <span>Ẩn khung</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>Hiện khung</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={stopTrack}
                className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                title="Dừng phát nhạc"
                aria-label="Dừng phát nhạc"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Seek Bar for Uploaded Local Audio */}
          {activeTrack.source === "upload" && (
            <div className="flex items-center gap-2 px-3 pb-2 text-[10px] font-mono text-muted-foreground">
              <span className="w-8 text-right tabular-nums">
                {formatAudioDuration(currentTimeSec)}
              </span>
              <input
                type="range"
                min="0"
                max={Math.max(1, Math.floor(durationSec || 1))}
                step="1"
                value={Math.min(Math.floor(currentTimeSec), Math.floor(durationSec || 1))}
                aria-label="Tua thời gian bài hát"
                onChange={(e) => seekTo(Number(e.target.value))}
                className="flex-1 h-1 bg-secondary rounded-lg appearance-none cursor-pointer accent-indigo-600"
              />
              <span className="w-8 tabular-nums">{formatAudioDuration(durationSec)}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-1.5 px-3 py-2 bg-destructive/10 border-t border-destructive/20 text-[11px] text-destructive"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
