"use client";

import { create } from "zustand";
import {
  deleteUploadedAudioTrack,
  listUploadedAudioTracks,
  saveUploadedAudioFile,
  type UploadedAudioMeta,
} from "../lib/local-audio-library";
import {
  parseSoundCloudUrl,
  parseYouTubeUrl,
} from "../lib/media-url-parser";

export type FocusMediaSource = "youtube" | "soundcloud" | "upload";

export interface FocusMediaPreset {
  id: string;
  label: string;
  url: string;
  isCustom?: boolean;
}

export interface FocusMediaTrack {
  id: string;
  source: FocusMediaSource;
  label: string;
  url?: string;
  embedUrl?: string;
  uploadId?: string;
  durationSec?: number | null;
}

export interface FocusMediaCommand {
  type: "play" | "pause" | "seek" | "volume" | "restart";
  value?: number;
}

export const DEFAULT_YOUTUBE_PRESETS: FocusMediaPreset[] = [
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

const PREFS_STORAGE_KEY = "workspace_os_focus_media_prefs_v1";
const YT_PRESETS_KEY = "workspace_os_youtube_presets";
const YT_MIGRATION_KEY = "workspace_os_youtube_presets_migrated_v1";
const SC_PRESETS_KEY = "workspace_os_soundcloud_presets";

const REMOVED_LEGACY_PRESET_IDS = new Set(["yt-lofi-girl", "yt-piano-focus"]);
const REMOVED_LEGACY_VIDEO_IDS = ["jfKfPfyJRdk", "4oStw0r33so"];

export function isLegacyRemovedYouTubePreset(
  preset: Partial<FocusMediaPreset> | null | undefined
): boolean {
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

interface PersistedMediaPrefs {
  volume: number;
  isMuted: boolean;
  repeatOne: boolean;
  shuffle: boolean;
  autoPlayNext: boolean;
}

function loadMediaPrefs(): PersistedMediaPrefs {
  if (typeof window === "undefined") {
    return {
      volume: 80,
      isMuted: false,
      repeatOne: false,
      shuffle: false,
      autoPlayNext: true,
    };
  }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        volume: 80,
        isMuted: false,
        repeatOne: false,
        shuffle: false,
        autoPlayNext: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedMediaPrefs>;
    const volume =
      typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(100, Math.round(parsed.volume)))
        : 80;
    return {
      volume,
      isMuted: Boolean(parsed.isMuted),
      repeatOne: Boolean(parsed.repeatOne),
      shuffle: Boolean(parsed.shuffle),
      autoPlayNext:
        typeof parsed.autoPlayNext === "boolean" ? parsed.autoPlayNext : true,
    };
  } catch {
    return {
      volume: 80,
      isMuted: false,
      repeatOne: false,
      shuffle: false,
      autoPlayNext: true,
    };
  }
}

function saveMediaPrefs(prefs: PersistedMediaPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function loadPresetList(key: string, fallback: FocusMediaPreset[]): FocusMediaPreset[] {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    return parsed.filter(
      (item): item is FocusMediaPreset =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.label === "string" &&
        typeof item.url === "string"
    );
  } catch {
    return fallback;
  }
}

function savePresetList(key: string, list: FocusMediaPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function pickRandomOtherIndex(length: number, currentIdx: number): number {
  if (length <= 1) return 0;
  let candidate = Math.floor(Math.random() * length);
  if (candidate === currentIdx) {
    candidate = (candidate + 1 + Math.floor(Math.random() * (length - 1))) % length;
  }
  return candidate;
}

interface FocusMediaStoreState {
  activeTrack: FocusMediaTrack | null;
  isPaused: boolean;
  volume: number;
  isMuted: boolean;
  isExpanded: boolean;
  repeatOne: boolean;
  shuffle: boolean;
  autoPlayNext: boolean;
  currentTimeSec: number;
  durationSec: number;
  errorMessage: string | null;

  youtubePresets: FocusMediaPreset[];
  soundcloudPresets: FocusMediaPreset[];
  uploadedTracks: UploadedAudioMeta[];
  presetsHydrated: boolean;
  uploadsHydrated: boolean;
  prefsHydrated: boolean;

  commandSeq: number;
  lastCommand: FocusMediaCommand | null;

  hydratePrefs: () => void;
  hydratePresets: () => void;
  hydrateUploads: () => Promise<void>;

  addYouTubePreset: (label: string, url: string) => void;
  removeYouTubePreset: (id: string) => void;
  addSoundCloudPreset: (label: string, url: string) => void;
  removeSoundCloudPreset: (id: string) => void;

  playYouTubeTrack: (url: string, label?: string) => boolean;
  playSoundCloudTrack: (url: string, label?: string) => boolean;
  playUploadedTrack: (meta: UploadedAudioMeta) => void;
  playNextTrack: () => void;
  playPrevTrack: () => void;
  playNextUploaded: () => void;
  playPrevUploaded: () => void;
  handleTrackEnded: () => void;

  togglePlayPause: () => void;
  pauseTrack: () => void;
  resumeTrack: () => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  seekTo: (sec: number) => void;
  setIsExpanded: (expanded: boolean) => void;
  toggleRepeatOne: () => void;
  toggleShuffle: () => void;
  toggleAutoPlayNext: () => void;
  stopTrack: () => void;

  addUploadedFiles: (
    files: File[]
  ) => Promise<{ saved: UploadedAudioMeta[]; errors: string[] }>;
  removeUploadedTrack: (id: string) => Promise<void>;

  setPlaybackState: (isPaused: boolean) => void;
  setProgress: (currentTimeSec: number, durationSec?: number) => void;
  setErrorMessage: (message: string | null) => void;
}

export const useFocusMediaStore = create<FocusMediaStoreState>((set, get) => ({
  activeTrack: null,
  isPaused: true,
  volume: 80,
  isMuted: false,
  isExpanded: false,
  repeatOne: false,
  shuffle: false,
  autoPlayNext: true,
  currentTimeSec: 0,
  durationSec: 0,
  errorMessage: null,

  youtubePresets: DEFAULT_YOUTUBE_PRESETS,
  soundcloudPresets: [],
  uploadedTracks: [],
  presetsHydrated: false,
  uploadsHydrated: false,
  prefsHydrated: false,

  commandSeq: 0,
  lastCommand: null,

  hydratePrefs: () => {
    if (get().prefsHydrated || typeof window === "undefined") return;
    const prefs = loadMediaPrefs();
    set({
      volume: prefs.volume,
      isMuted: prefs.isMuted,
      repeatOne: prefs.repeatOne,
      shuffle: prefs.shuffle,
      autoPlayNext: prefs.autoPlayNext,
      prefsHydrated: true,
    });
  },

  hydratePresets: () => {
    if (get().presetsHydrated || typeof window === "undefined") return;
    let ytList = loadPresetList(YT_PRESETS_KEY, DEFAULT_YOUTUBE_PRESETS);

    if (window.localStorage.getItem(YT_MIGRATION_KEY) !== "true") {
      const filtered = ytList.filter((item) => !isLegacyRemovedYouTubePreset(item));
      ytList = filtered.length === 0 ? DEFAULT_YOUTUBE_PRESETS : filtered;
      savePresetList(YT_PRESETS_KEY, ytList);
      try {
        window.localStorage.setItem(YT_MIGRATION_KEY, "true");
      } catch {
        // ignore
      }
    }

    const scList = loadPresetList(SC_PRESETS_KEY, []);
    set({
      youtubePresets: ytList,
      soundcloudPresets: scList,
      presetsHydrated: true,
    });
  },

  hydrateUploads: async () => {
    if (typeof window === "undefined") return;
    const tracks = await listUploadedAudioTracks();
    set({ uploadedTracks: tracks, uploadsHydrated: true });
  },

  addYouTubePreset: (label, url) => {
    const nextItem: FocusMediaPreset = {
      id: `yt-custom-${Date.now()}`,
      label,
      url,
      isCustom: true,
    };
    const next = [...get().youtubePresets, nextItem];
    savePresetList(YT_PRESETS_KEY, next);
    set({ youtubePresets: next });
  },

  removeYouTubePreset: (id) => {
    const next = get().youtubePresets.filter((item) => item.id !== id);
    savePresetList(YT_PRESETS_KEY, next);
    set({ youtubePresets: next });
  },

  addSoundCloudPreset: (label, url) => {
    const nextItem: FocusMediaPreset = {
      id: `sc-custom-${Date.now()}`,
      label,
      url,
      isCustom: true,
    };
    const next = [...get().soundcloudPresets, nextItem];
    savePresetList(SC_PRESETS_KEY, next);
    set({ soundcloudPresets: next });
  },

  removeSoundCloudPreset: (id) => {
    const next = get().soundcloudPresets.filter((item) => item.id !== id);
    savePresetList(SC_PRESETS_KEY, next);
    set({ soundcloudPresets: next });
  },

  playYouTubeTrack: (url, label) => {
    const parsed = parseYouTubeUrl(url);
    if (!parsed) return false;
    set({
      activeTrack: {
        id: `yt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: "youtube",
        label: label?.trim() || "Nhạc YouTube Tập Trung",
        url: url.trim(),
        embedUrl: parsed.embedUrl,
      },
      isPaused: false,
      currentTimeSec: 0,
      durationSec: 0,
      errorMessage: null,
      isExpanded: false,
    });
    return true;
  },

  playSoundCloudTrack: (url, label) => {
    const parsed = parseSoundCloudUrl(url);
    if (!parsed) return false;
    set({
      activeTrack: {
        id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: "soundcloud",
        label: label?.trim() || "Nhạc SoundCloud Tập Trung",
        url: parsed.canonicalUrl,
        embedUrl: parsed.embedUrl,
      },
      isPaused: false,
      currentTimeSec: 0,
      durationSec: 0,
      errorMessage: null,
      isExpanded: false,
    });
    return true;
  },

  playUploadedTrack: (meta) => {
    set({
      activeTrack: {
        id: meta.id,
        source: "upload",
        label: meta.title,
        uploadId: meta.id,
        durationSec: meta.durationSec,
      },
      isPaused: false,
      currentTimeSec: 0,
      durationSec: meta.durationSec ?? 0,
      errorMessage: null,
      isExpanded: false,
    });
  },

  playNextTrack: () => {
    const {
      activeTrack,
      youtubePresets,
      soundcloudPresets,
      uploadedTracks,
      shuffle,
      playYouTubeTrack,
      playSoundCloudTrack,
      playUploadedTrack,
    } = get();
    if (!activeTrack) return;

    if (activeTrack.source === "youtube") {
      const list = youtubePresets.filter((p) => !isLegacyRemovedYouTubePreset(p));
      if (list.length === 0) return;
      const curIdx = list.findIndex((p) => p.url === activeTrack.url);
      const nextIdx = shuffle
        ? pickRandomOtherIndex(list.length, curIdx)
        : curIdx === -1
          ? 0
          : (curIdx + 1) % list.length;
      playYouTubeTrack(list[nextIdx].url, list[nextIdx].label);
      return;
    }

    if (activeTrack.source === "soundcloud") {
      const list = soundcloudPresets;
      if (list.length === 0) return;
      const curIdx = list.findIndex((p) => p.url === activeTrack.url);
      const nextIdx = shuffle
        ? pickRandomOtherIndex(list.length, curIdx)
        : curIdx === -1
          ? 0
          : (curIdx + 1) % list.length;
      playSoundCloudTrack(list[nextIdx].url, list[nextIdx].label);
      return;
    }

    if (uploadedTracks.length === 0) return;
    const curIdx = uploadedTracks.findIndex((t) => t.id === activeTrack.uploadId);
    const nextIdx = shuffle
      ? pickRandomOtherIndex(uploadedTracks.length, curIdx)
      : curIdx === -1
        ? 0
        : (curIdx + 1) % uploadedTracks.length;
    playUploadedTrack(uploadedTracks[nextIdx]);
  },

  playPrevTrack: () => {
    const {
      activeTrack,
      youtubePresets,
      soundcloudPresets,
      uploadedTracks,
      shuffle,
      playYouTubeTrack,
      playSoundCloudTrack,
      playUploadedTrack,
    } = get();
    if (!activeTrack) return;

    if (activeTrack.source === "youtube") {
      const list = youtubePresets.filter((p) => !isLegacyRemovedYouTubePreset(p));
      if (list.length === 0) return;
      const curIdx = list.findIndex((p) => p.url === activeTrack.url);
      const prevIdx = shuffle
        ? pickRandomOtherIndex(list.length, curIdx)
        : curIdx === -1
          ? 0
          : (curIdx - 1 + list.length) % list.length;
      playYouTubeTrack(list[prevIdx].url, list[prevIdx].label);
      return;
    }

    if (activeTrack.source === "soundcloud") {
      const list = soundcloudPresets;
      if (list.length === 0) return;
      const curIdx = list.findIndex((p) => p.url === activeTrack.url);
      const prevIdx = shuffle
        ? pickRandomOtherIndex(list.length, curIdx)
        : curIdx === -1
          ? 0
          : (curIdx - 1 + list.length) % list.length;
      playSoundCloudTrack(list[prevIdx].url, list[prevIdx].label);
      return;
    }

    if (uploadedTracks.length === 0) return;
    const curIdx = uploadedTracks.findIndex((t) => t.id === activeTrack.uploadId);
    const prevIdx = shuffle
      ? pickRandomOtherIndex(uploadedTracks.length, curIdx)
      : curIdx === -1
        ? 0
        : (curIdx - 1 + uploadedTracks.length) % uploadedTracks.length;
    playUploadedTrack(uploadedTracks[prevIdx]);
  },

  playNextUploaded: () => get().playNextTrack(),
  playPrevUploaded: () => get().playPrevTrack(),

  handleTrackEnded: () => {
    const s = get();
    if (!s.activeTrack) return;

    if (s.repeatOne) {
      set({
        isPaused: false,
        currentTimeSec: 0,
        commandSeq: s.commandSeq + 1,
        lastCommand: { type: "restart" },
      });
      return;
    }

    const listLength =
      s.activeTrack.source === "youtube"
        ? s.youtubePresets.filter((p) => !isLegacyRemovedYouTubePreset(p)).length
        : s.activeTrack.source === "soundcloud"
          ? s.soundcloudPresets.length
          : s.uploadedTracks.length;

    if (s.autoPlayNext && listLength >= 2) {
      s.playNextTrack();
      return;
    }

    set({ isPaused: true });
  },

  togglePlayPause: () => {
    const s = get();
    if (!s.activeTrack) return;
    if (s.isPaused) {
      set({
        isPaused: false,
        commandSeq: s.commandSeq + 1,
        lastCommand: { type: "play" },
      });
    } else {
      set({
        isPaused: true,
        commandSeq: s.commandSeq + 1,
        lastCommand: { type: "pause" },
      });
    }
  },

  pauseTrack: () => {
    const s = get();
    if (!s.activeTrack || s.isPaused) return;
    set({
      isPaused: true,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "pause" },
    });
  },

  resumeTrack: () => {
    const s = get();
    if (!s.activeTrack || !s.isPaused) return;
    set({
      isPaused: false,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "play" },
    });
  },

  setVolume: (vol) => {
    const clamped = Math.max(0, Math.min(100, Math.round(vol)));
    const s = get();
    const nextMuted = clamped === 0;
    set({
      volume: clamped,
      isMuted: nextMuted,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "volume", value: clamped },
    });
    saveMediaPrefs({
      volume: clamped,
      isMuted: nextMuted,
      repeatOne: s.repeatOne,
      shuffle: s.shuffle,
      autoPlayNext: s.autoPlayNext,
    });
  },

  toggleMute: () => {
    const s = get();
    const nextMuted = !s.isMuted;
    set({
      isMuted: nextMuted,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "volume", value: nextMuted ? 0 : s.volume },
    });
    saveMediaPrefs({
      volume: s.volume,
      isMuted: nextMuted,
      repeatOne: s.repeatOne,
      shuffle: s.shuffle,
      autoPlayNext: s.autoPlayNext,
    });
  },

  seekTo: (sec) => {
    const s = get();
    if (!s.activeTrack || s.activeTrack.source !== "upload") return;
    const clamped = Math.max(0, s.durationSec > 0 ? Math.min(s.durationSec, sec) : sec);
    set({
      currentTimeSec: clamped,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "seek", value: clamped },
    });
  },

  setIsExpanded: (expanded) => set({ isExpanded: expanded }),

  toggleRepeatOne: () => {
    const s = get();
    const next = !s.repeatOne;
    set({ repeatOne: next });
    saveMediaPrefs({
      volume: s.volume,
      isMuted: s.isMuted,
      repeatOne: next,
      shuffle: s.shuffle,
      autoPlayNext: s.autoPlayNext,
    });
  },

  toggleShuffle: () => {
    const s = get();
    const next = !s.shuffle;
    set({ shuffle: next });
    saveMediaPrefs({
      volume: s.volume,
      isMuted: s.isMuted,
      repeatOne: s.repeatOne,
      shuffle: next,
      autoPlayNext: s.autoPlayNext,
    });
  },

  toggleAutoPlayNext: () => {
    const s = get();
    const next = !s.autoPlayNext;
    set({ autoPlayNext: next });
    saveMediaPrefs({
      volume: s.volume,
      isMuted: s.isMuted,
      repeatOne: s.repeatOne,
      shuffle: s.shuffle,
      autoPlayNext: next,
    });
  },

  stopTrack: () =>
    set({
      activeTrack: null,
      isPaused: true,
      isExpanded: false,
      currentTimeSec: 0,
      durationSec: 0,
      errorMessage: null,
    }),

  addUploadedFiles: async (files) => {
    const saved: UploadedAudioMeta[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const meta = await saveUploadedAudioFile(file);
        saved.push(meta);
      } catch (err: unknown) {
        errors.push(
          err instanceof Error ? err.message : `Không thể lưu tệp "${file.name}".`
        );
      }
    }

    if (saved.length > 0) {
      set((s) => ({
        uploadedTracks: [...saved, ...s.uploadedTracks],
        uploadsHydrated: true,
      }));
    }

    return { saved, errors };
  },

  removeUploadedTrack: async (id) => {
    await deleteUploadedAudioTrack(id);
    set((s) => {
      const remaining = s.uploadedTracks.filter((t) => t.id !== id);
      const removingActive =
        s.activeTrack?.source === "upload" && s.activeTrack.uploadId === id;
      return {
        uploadedTracks: remaining,
        ...(removingActive
          ? {
              activeTrack: null,
              isPaused: true,
              isExpanded: false,
              currentTimeSec: 0,
              durationSec: 0,
              errorMessage: null,
            }
          : {}),
      };
    });
  },

  setPlaybackState: (isPaused) => set({ isPaused }),

  setProgress: (currentTimeSec, durationSec) =>
    set((s) => ({
      currentTimeSec,
      durationSec:
        typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0
          ? durationSec
          : s.durationSec,
    })),

  setErrorMessage: (errorMessage) => set({ errorMessage }),
}));
