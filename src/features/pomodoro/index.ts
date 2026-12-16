export const POMODORO_FEATURE_META = {
  name: "pomodoro",
  version: "2.0.0",
  title: "Pomodoro Studio & Deep Work Analytics",
} as const;

// Schemas & Types
export * from "./schemas";

// Server Actions
export * from "./actions";

// Pure Utilities
export * from "./lib/focus-studio-utils";

// Hooks & Stores
export { usePomodoroTimer } from "./hooks/use-pomodoro-timer";
export {
  usePomodoroStore,
  POMODORO_SESSION_COMPLETED_EVENT,
} from "./store/use-pomodoro-store";
export { useAmbientSoundMixer } from "./hooks/use-ambient-sound-mixer";
export {
  useAmbientAudioStore,
  AMBIENT_PRESETS,
} from "./store/use-ambient-audio-store";
export type {
  AmbientChannel,
  AmbientVolumes,
} from "./store/use-ambient-audio-store";
export { useScreenWakeLock } from "./hooks/use-screen-wake-lock";
export { useDocumentPip } from "./hooks/use-document-pip";

// UI Components
export { PomodoroTimerStage } from "./components/pomodoro-timer-stage";
export { TaskCardLinker } from "./components/task-card-linker";
export { AmbientSoundMixer } from "./components/ambient-sound-mixer";
export { DistractionPad } from "./components/distraction-pad";
export { FocusAnalyticsPanel } from "./components/focus-analytics-panel";
export { SessionReviewDialog } from "./components/session-review-dialog";
export { PipMiniTimer } from "./components/pip-mini-timer";
