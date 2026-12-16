"use client";

import { useEffect } from "react";
import {
  useAmbientAudioStore,
  AMBIENT_PRESETS,
  type AmbientChannel,
  type AmbientVolumes,
} from "../store/use-ambient-audio-store";

export { AMBIENT_PRESETS };
export type { AmbientChannel, AmbientVolumes };

/**
 * Thin React hook wrapper over the global `useAmbientAudioStore`.
 * Audio persists seamlessly across route changes (never closes on unmount).
 */
export function useAmbientSoundMixer() {
  const isPlaying = useAmbientAudioStore((s) => s.isPlaying);
  const isMuted = useAmbientAudioStore((s) => s.isMuted);
  const volumes = useAmbientAudioStore((s) => s.volumes);
  const activePresetKey = useAmbientAudioStore((s) => s.activePresetKey);
  const hydrate = useAmbientAudioStore((s) => s.hydrate);
  const togglePlay = useAmbientAudioStore((s) => s.togglePlay);
  const toggleMute = useAmbientAudioStore((s) => s.toggleMute);
  const setChannelVolume = useAmbientAudioStore((s) => s.setChannelVolume);
  const applyPreset = useAmbientAudioStore((s) => s.applyPreset);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return {
    isPlaying,
    isMuted,
    volumes,
    activePresetKey,
    togglePlay,
    toggleMute,
    setChannelVolume,
    applyPreset,
  };
}
