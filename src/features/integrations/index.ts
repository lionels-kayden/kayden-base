export const INTEGRATIONS_FEATURE_META = {
  name: "integrations",
  version: "1.0.0",
  title: "Tích hợp Google Workspace (Drive/Calendar), Voice Intents & AI Briefings",
} as const;

export * from "./schemas";
export * from "./actions";
export * from "./components/ai-briefing-center-modal";
export * from "./components/google-workspace-sync-panel";
