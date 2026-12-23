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
  type: "play" | "pause" | "seek" | "volume";
  value?: number;
}

const PREFS_STORAGE_KEY = "workspace_os_focus_media_prefs_v1";

interface PersistedMediaPrefs {
  volume: number;
  isMuted: boolean;
  repeatOne: boolean;
}

function loadMediaPrefs(): PersistedMediaPrefs {
  if (typeof window === "undefined") {
    return { volume: 80, isMuted: false, repeatOne: false };
  }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { volume: 80, isMuted: false, repeatOne: false };
    const parsed = JSON.parse(raw) as Partial<PersistedMediaPrefs>;
    const volume =
      typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(100, Math.round(parsed.volume)))
        : 80;
    return {
      volume,
      isMuted: Boolean(parsed.isMuted),
      repeatOne: Boolean(parsed.repeatOne),
    };
  } catch {
    return { volume: 80, isMuted: false, repeatOne: false };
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

interface FocusMediaStoreState {
  activeTrack: FocusMediaTrack | null;
  isPaused: boolean;
  volume: number;
  isMuted: boolean;
  isExpanded: boolean;
  repeatOne: boolean;
  currentTimeSec: number;
  durationSec: number;
  errorMessage: string | null;

  uploadedTracks: UploadedAudioMeta[];
  uploadsHydrated: boolean;
  prefsHydrated: boolean;

  commandSeq: number;
  lastCommand: FocusMediaCommand | null;

  hydratePrefs: () => void;
  hydrateUploads: () => Promise<void>;

  playYouTubeTrack: (url: string, label?: string) => boolean;
  playSoundCloudTrack: (url: string, label?: string) => boolean;
  playUploadedTrack: (meta: UploadedAudioMeta) => void;
  playNextUploaded: () => void;
  playPrevUploaded: () => void;

  togglePlayPause: () => void;
  pauseTrack: () => void;
  resumeTrack: () => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  seekTo: (sec: number) => void;
  setIsExpanded: (expanded: boolean) => void;
  toggleRepeatOne: () => void;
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
  currentTimeSec: 0,
  durationSec: 0,
  errorMessage: null,

  uploadedTracks: [],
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
      prefsHydrated: true,
    });
  },

  hydrateUploads: async () => {
    if (typeof window === "undefined") return;
    const tracks = await listUploadedAudioTracks();
    set({ uploadedTracks: tracks, uploadsHydrated: true });
  },

  playYouTubeTrack: (url, label) => {
    const parsed = parseYouTubeUrl(url);
    if (!parsed) return false;
    set({
      activeTrack: {
        id: `yt-${Date.now()}`,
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
        id: `sc-${Date.now()}`,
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

  playNextUploaded: () => {
    const { uploadedTracks, activeTrack } = get();
    if (uploadedTracks.length === 0) return;
    if (activeTrack?.source !== "upload") {
      get().playUploadedTrack(uploadedTracks[0]);
      return;
    }
    const idx = uploadedTracks.findIndex((t) => t.id === activeTrack.uploadId);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % uploadedTracks.length;
    get().playUploadedTrack(uploadedTracks[nextIdx]);
  },

  playPrevUploaded: () => {
    const { uploadedTracks, activeTrack } = get();
    if (uploadedTracks.length === 0) return;
    if (activeTrack?.source !== "upload") {
      get().playUploadedTrack(uploadedTracks[0]);
      return;
    }
    const idx = uploadedTracks.findIndex((t) => t.id === activeTrack.uploadId);
    const prevIdx =
      idx === -1 ? 0 : (idx - 1 + uploadedTracks.length) % uploadedTracks.length;
    get().playUploadedTrack(uploadedTracks[prevIdx]);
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
    const nextMuted = clamped === 0 ? true : false;
    set({
      volume: clamped,
      isMuted: nextMuted,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "volume", value: clamped },
    });
    saveMediaPrefs({ volume: clamped, isMuted: nextMuted, repeatOne: s.repeatOne });
  },

  toggleMute: () => {
    const s = get();
    const nextMuted = !s.isMuted;
    set({
      isMuted: nextMuted,
      commandSeq: s.commandSeq + 1,
      lastCommand: { type: "volume", value: nextMuted ? 0 : s.volume },
    });
    saveMediaPrefs({ volume: s.volume, isMuted: nextMuted, repeatOne: s.repeatOne });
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
    saveMediaPrefs({ volume: s.volume, isMuted: s.isMuted, repeatOne: next });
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
