"use client";

import { create } from "zustand";
import type { FocusMode } from "@/types/database.types";

export type AmbientChannel = "rain" | "wind" | "stream" | "binaural" | "lofi";

export interface AmbientVolumes {
  rain: number;
  wind: number;
  stream: number;
  binaural: number;
  lofi: number;
}

export const AMBIENT_AUDIO_STORAGE_KEY = "workspace_os_ambient_audio_v1";

export const DEFAULT_AMBIENT_VOLUMES: AmbientVolumes = {
  rain: 0.4,
  wind: 0.2,
  stream: 0.3,
  binaural: 0.0,
  lofi: 0.0,
};

export const AMBIENT_PRESETS: Record<
  string,
  { name: string; description: string; volumes: AmbientVolumes }
> = {
  deep_focus: {
    name: "Tập Trung Sâu 40Hz",
    description: "Sóng não Gamma 40Hz kết hợp sóng trầm khử ồn",
    volumes: { rain: 0.1, wind: 0.1, stream: 0.4, binaural: 0.7, lofi: 0.2 },
  },
  rainy_night: {
    name: "Mưa Đêm Dịu Êm",
    description: "Tiếng mưa rơi nhẹ nhàng cùng tiếng suối tự nhiên",
    volumes: { rain: 0.7, wind: 0.2, stream: 0.4, binaural: 0.0, lofi: 0.0 },
  },
  forest_breeze: {
    name: "Gió Rừng Tĩnh Lặng",
    description: "Tiếng gió luồn qua rặng thông mát mẻ",
    volumes: { rain: 0.1, wind: 0.7, stream: 0.3, binaural: 0.2, lofi: 0.1 },
  },
  warm_cafe: {
    name: "Quán Cafe Vắng",
    description: "Hợp âm Lo-Fi ấm áp và tiếng mưa bên khung cửa",
    volumes: { rain: 0.4, wind: 0.0, stream: 0.1, binaural: 0.1, lofi: 0.6 },
  },
};

// Module-level Web Audio graph so sound keeps playing seamlessly across route transitions
let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sourceNodes: AudioScheduledSourceNode[] = [];
let intermediateNodes: AudioNode[] = [];
let channelGains: Record<AmbientChannel, GainNode | null> = {
  rain: null,
  wind: null,
  stream: null,
  binaural: null,
  lofi: null,
};

// Operation queue & sequence guard prevent AudioContext resume/suspend races
let audioOpSeq = 0;
let audioOpChain: Promise<void> = Promise.resolve();

function enqueueAudioOp(fn: (seq: number) => Promise<void>): Promise<void> {
  const seq = ++audioOpSeq;
  audioOpChain = audioOpChain.catch(() => {}).then(() => fn(seq));
  return audioOpChain;
}

function isResumableState(state: string): boolean {
  return state === "suspended" || state === "interrupted";
}

function isLiveContext(ctx: AudioContext | null): ctx is AudioContext {
  if (!ctx) return false;
  const st = ctx.state as string;
  return st !== "closed" && st !== "closing";
}

function teardownAudioGraph(): void {
  for (const node of sourceNodes) {
    try {
      node.stop();
      node.disconnect();
    } catch {
      // already stopped
    }
  }
  for (const node of intermediateNodes) {
    try {
      node.disconnect();
    } catch {
      // already disconnected
    }
  }
  sourceNodes = [];
  intermediateNodes = [];
  masterGain = null;
  channelGains = {
    rain: null,
    wind: null,
    stream: null,
    binaural: null,
    lofi: null,
  };
  const ctx = audioCtx;
  audioCtx = null;
  if (ctx && (ctx.state as string) !== "closed") {
    ctx.close().catch(() => {});
  }
}

function getChannelScale(channel: AmbientChannel): number {
  if (channel === "binaural") return 0.4;
  if (channel === "lofi") return 0.25;
  return 1;
}

function initAudioGraph(
  volumes: AmbientVolumes,
  isMuted: boolean
): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (isLiveContext(audioCtx)) {
    return audioCtx;
  }

  teardownAudioGraph();

  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return null;

    const ctx = new AudioContextClass();
    audioCtx = ctx;

    const tracked: AudioScheduledSourceNode[] = [];
    const trackedNodes: AudioNode[] = [];

    const master = ctx.createGain();
    master.gain.setValueAtTime(isMuted ? 0 : 0.8, ctx.currentTime);
    master.connect(ctx.destination);
    masterGain = master;
    trackedNodes.push(master);

    // 5-second seamless brownian noise buffer with loop-boundary cross-fade
    const bufferSize = ctx.sampleRate * 5;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= 3.5;
    }
    const fadeLen = Math.min(Math.floor(ctx.sampleRate * 0.25), Math.floor(bufferSize / 4));
    for (let i = 0; i < fadeLen; i++) {
      const alpha = i / fadeLen;
      const tailIdx = bufferSize - fadeLen + i;
      output[tailIdx] = output[tailIdx] * (1 - alpha) + output[i] * alpha;
    }

    // 1. RAIN
    const rainNoise = ctx.createBufferSource();
    rainNoise.buffer = noiseBuffer;
    rainNoise.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "lowpass";
    rainFilter.frequency.setValueAtTime(900, ctx.currentTime);
    const rainGain = ctx.createGain();
    rainGain.gain.setValueAtTime(volumes.rain, ctx.currentTime);
    rainNoise.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(master);
    rainNoise.start();
    tracked.push(rainNoise);
    trackedNodes.push(rainFilter, rainGain);
    channelGains.rain = rainGain;

    // 2. WIND
    const windNoise = ctx.createBufferSource();
    windNoise.buffer = noiseBuffer;
    windNoise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.setValueAtTime(400, ctx.currentTime);
    windFilter.Q.setValueAtTime(2.5, ctx.currentTime);
    const windLfo = ctx.createOscillator();
    windLfo.frequency.setValueAtTime(0.15, ctx.currentTime);
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.setValueAtTime(250, ctx.currentTime);
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    windLfo.start();
    tracked.push(windLfo);
    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(volumes.wind, ctx.currentTime);
    windNoise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windNoise.start();
    tracked.push(windNoise);
    trackedNodes.push(windFilter, windLfoGain, windGain);
    channelGains.wind = windGain;

    // 3. DEEP BROWN STREAM
    const streamNoise = ctx.createBufferSource();
    streamNoise.buffer = noiseBuffer;
    streamNoise.loop = true;
    const streamFilter = ctx.createBiquadFilter();
    streamFilter.type = "lowpass";
    streamFilter.frequency.setValueAtTime(320, ctx.currentTime);
    const streamGain = ctx.createGain();
    streamGain.gain.setValueAtTime(volumes.stream, ctx.currentTime);
    streamNoise.connect(streamFilter);
    streamFilter.connect(streamGain);
    streamGain.connect(master);
    streamNoise.start();
    tracked.push(streamNoise);
    trackedNodes.push(streamFilter, streamGain);
    channelGains.stream = streamGain;

    // 4. BINAURAL BEATS (40Hz Gamma Focus)
    const oscLeft = ctx.createOscillator();
    oscLeft.type = "sine";
    oscLeft.frequency.setValueAtTime(200, ctx.currentTime);
    const oscRight = ctx.createOscillator();
    oscRight.type = "sine";
    oscRight.frequency.setValueAtTime(240, ctx.currentTime);
    const panLeft = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panLeft) {
      panLeft.pan.setValueAtTime(-1, ctx.currentTime);
      trackedNodes.push(panLeft);
    }
    const panRight = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panRight) {
      panRight.pan.setValueAtTime(1, ctx.currentTime);
      trackedNodes.push(panRight);
    }
    const binauralGain = ctx.createGain();
    binauralGain.gain.setValueAtTime(volumes.binaural * 0.4, ctx.currentTime);
    if (panLeft && panRight) {
      oscLeft.connect(panLeft);
      panLeft.connect(binauralGain);
      oscRight.connect(panRight);
      panRight.connect(binauralGain);
    } else {
      oscLeft.connect(binauralGain);
      oscRight.connect(binauralGain);
    }
    binauralGain.connect(master);
    oscLeft.start();
    oscRight.start();
    tracked.push(oscLeft, oscRight);
    trackedNodes.push(binauralGain);
    channelGains.binaural = binauralGain;

    // 5. LOFI WARM DRONE PAD
    const lofiGain = ctx.createGain();
    lofiGain.gain.setValueAtTime(volumes.lofi * 0.25, ctx.currentTime);
    [130.81, 155.56, 196.0].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(300, ctx.currentTime);
      osc.connect(filter);
      filter.connect(lofiGain);
      osc.start();
      tracked.push(osc);
      trackedNodes.push(filter);
    });
    lofiGain.connect(master);
    trackedNodes.push(lofiGain);
    channelGains.lofi = lofiGain;

    sourceNodes = tracked;
    intermediateNodes = trackedNodes;
    return ctx;
  } catch {
    teardownAudioGraph();
    return null;
  }
}

interface PersistedAmbientPrefs {
  volumes: AmbientVolumes;
  activePresetKey: string | null;
  isMuted: boolean;
}

function saveAmbientPrefs(prefs: PersistedAmbientPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AMBIENT_AUDIO_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

interface AmbientAudioStoreState {
  isPlaying: boolean;
  isMuted: boolean;
  volumes: AmbientVolumes;
  activePresetKey: string | null;
  pausedByBreak: boolean;
  hydrated: boolean;

  hydrate: () => void;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  toggleMute: () => void;
  setChannelVolume: (channel: AmbientChannel, val: number) => void;
  applyPreset: (presetKey: string) => Promise<void>;
  handleTimerModeChange: (
    nextMode: FocusMode,
    autoPauseOnBreak: boolean,
    allowAutoResume?: boolean
  ) => Promise<void>;
  teardown: () => void;
}

export const useAmbientAudioStore = create<AmbientAudioStoreState>((set, get) => ({
  isPlaying: false,
  isMuted: false,
  volumes: DEFAULT_AMBIENT_VOLUMES,
  activePresetKey: null,
  pausedByBreak: false,
  hydrated: false,

  hydrate: () => {
    if (get().hydrated || typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(AMBIENT_AUDIO_STORAGE_KEY);
      if (!raw) {
        set({ hydrated: true });
        return;
      }
      const parsed = JSON.parse(raw) as Partial<PersistedAmbientPrefs>;
      const v = parsed.volumes;
      const safeVolumes: AmbientVolumes =
        v && typeof v === "object"
          ? {
              rain: typeof v.rain === "number" ? Math.max(0, Math.min(1, v.rain)) : 0.4,
              wind: typeof v.wind === "number" ? Math.max(0, Math.min(1, v.wind)) : 0.2,
              stream:
                typeof v.stream === "number" ? Math.max(0, Math.min(1, v.stream)) : 0.3,
              binaural:
                typeof v.binaural === "number"
                  ? Math.max(0, Math.min(1, v.binaural))
                  : 0.0,
              lofi: typeof v.lofi === "number" ? Math.max(0, Math.min(1, v.lofi)) : 0.0,
            }
          : DEFAULT_AMBIENT_VOLUMES;

      set({
        volumes: safeVolumes,
        activePresetKey:
          typeof parsed.activePresetKey === "string" ? parsed.activePresetKey : null,
        isMuted: Boolean(parsed.isMuted),
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  togglePlay: () =>
    enqueueAudioOp(async (seq) => {
      const s = get();
      const isNewlyCreated = !isLiveContext(audioCtx);
      const ctx = isNewlyCreated ? initAudioGraph(s.volumes, s.isMuted) : audioCtx;

      if (!ctx) {
        if (seq === audioOpSeq) set({ isPlaying: false, pausedByBreak: false });
        return;
      }

      try {
        if (isNewlyCreated || isResumableState(ctx.state as string)) {
          if (isResumableState(ctx.state as string)) {
            await ctx.resume();
          }
          if (seq === audioOpSeq && audioCtx === ctx && isLiveContext(ctx)) {
            set({
              isPlaying: (ctx.state as string) === "running",
              pausedByBreak: false,
            });
          }
        } else if ((ctx.state as string) === "running") {
          await ctx.suspend();
          if (seq === audioOpSeq && audioCtx === ctx) {
            set({ isPlaying: false, pausedByBreak: false });
          }
        }
      } catch {
        if (seq === audioOpSeq) {
          set({
            isPlaying: isLiveContext(ctx) && (ctx.state as string) === "running",
            pausedByBreak: false,
          });
        }
      }
    }),

  pause: () =>
    enqueueAudioOp(async (seq) => {
      const ctx = audioCtx;
      if (isLiveContext(ctx) && (ctx.state as string) === "running") {
        try {
          await ctx.suspend();
        } catch {
          // ignore
        }
      }
      if (seq === audioOpSeq) {
        set({ isPlaying: false, pausedByBreak: false });
      }
    }),

  resume: () =>
    enqueueAudioOp(async (seq) => {
      const s = get();
      const ctx = isLiveContext(audioCtx)
        ? audioCtx
        : initAudioGraph(s.volumes, s.isMuted);
      if (!ctx) {
        if (seq === audioOpSeq) set({ isPlaying: false });
        return;
      }
      try {
        if (isResumableState(ctx.state as string)) {
          await ctx.resume();
        }
        if (seq === audioOpSeq && audioCtx === ctx && isLiveContext(ctx)) {
          set({
            isPlaying: (ctx.state as string) === "running",
            pausedByBreak: false,
          });
        }
      } catch {
        if (seq === audioOpSeq) {
          set({ isPlaying: isLiveContext(ctx) && (ctx.state as string) === "running" });
        }
      }
    }),

  toggleMute: () => {
    const s = get();
    const next = !s.isMuted;
    if (masterGain && isLiveContext(audioCtx)) {
      masterGain.gain.setTargetAtTime(next ? 0 : 0.8, audioCtx.currentTime, 0.05);
    }
    set({ isMuted: next });
    saveAmbientPrefs({
      volumes: s.volumes,
      activePresetKey: s.activePresetKey,
      isMuted: next,
    });
  },

  setChannelVolume: (channel, val) => {
    const clamped = Math.max(0, Math.min(1, val));
    const s = get();
    const nextVolumes: AmbientVolumes = { ...s.volumes, [channel]: clamped };
    const gainNode = channelGains[channel];
    if (gainNode && isLiveContext(audioCtx)) {
      gainNode.gain.setTargetAtTime(
        clamped * getChannelScale(channel),
        audioCtx.currentTime,
        0.05
      );
    }
    set({ volumes: nextVolumes, activePresetKey: null });
    saveAmbientPrefs({
      volumes: nextVolumes,
      activePresetKey: null,
      isMuted: s.isMuted,
    });
  },

  applyPreset: (presetKey) =>
    enqueueAudioOp(async (seq) => {
      const preset = AMBIENT_PRESETS[presetKey];
      if (!preset) return;
      const s = get();

      set({
        volumes: preset.volumes,
        activePresetKey: presetKey,
        pausedByBreak: false,
      });
      saveAmbientPrefs({
        volumes: preset.volumes,
        activePresetKey: presetKey,
        isMuted: s.isMuted,
      });

      const ctx = isLiveContext(audioCtx)
        ? audioCtx
        : initAudioGraph(preset.volumes, s.isMuted);

      if (!ctx) {
        if (seq === audioOpSeq) set({ isPlaying: false });
        return;
      }

      try {
        if (isResumableState(ctx.state as string)) {
          await ctx.resume();
        }
        if (seq === audioOpSeq && audioCtx === ctx && isLiveContext(ctx)) {
          set({ isPlaying: (ctx.state as string) === "running" });
        }
      } catch {
        if (seq === audioOpSeq) {
          set({ isPlaying: isLiveContext(ctx) && (ctx.state as string) === "running" });
        }
      }

      if (seq === audioOpSeq && audioCtx === ctx && isLiveContext(ctx)) {
        (Object.keys(preset.volumes) as AmbientChannel[]).forEach((ch) => {
          const gainNode = channelGains[ch];
          if (gainNode && isLiveContext(ctx)) {
            gainNode.gain.setTargetAtTime(
              preset.volumes[ch] * getChannelScale(ch),
              ctx.currentTime,
              0.1
            );
          }
        });
      }
    }),

  handleTimerModeChange: (nextMode, autoPauseOnBreak, allowAutoResume = true) =>
    enqueueAudioOp(async (seq) => {
      const isBreak = nextMode === "short_break" || nextMode === "long_break";
      const s = get();

      if (isBreak && autoPauseOnBreak && s.isPlaying) {
        const ctx = audioCtx;
        if (isLiveContext(ctx) && (ctx.state as string) === "running") {
          try {
            await ctx.suspend();
          } catch {
            // ignore
          }
        }
        if (seq === audioOpSeq) {
          set({ isPlaying: false, pausedByBreak: true });
        }
        return;
      }

      if (!isBreak && allowAutoResume && s.pausedByBreak && !s.isPlaying) {
        const ctx = isLiveContext(audioCtx)
          ? audioCtx
          : initAudioGraph(s.volumes, s.isMuted);
        if (!ctx) return;
        try {
          if (isResumableState(ctx.state as string)) {
            await ctx.resume();
          }
          if (seq === audioOpSeq && audioCtx === ctx && isLiveContext(ctx)) {
            set({
              isPlaying: (ctx.state as string) === "running",
              pausedByBreak: false,
            });
          }
        } catch {
          // ignore
        }
      }
    }),

  teardown: () => {
    audioOpSeq++;
    teardownAudioGraph();
    set({ isPlaying: false, pausedByBreak: false });
  },
}));
