export const CALENDAR_FEATURE_META = {
  name: "calendar",
  version: "1.0.0",
  title: "Lịch Đa Tầng & Time-Blocking Hợp Nhất",
} as const;

// Actions
export * from "./actions";

// Schemas
export * from "./schemas";

// Hooks
export * from "./hooks/use-unified-calendar";

// Components
export * from "./components/calendar-sidebar-layers";
export * from "./components/calendar-header-toolbar";
export * from "./components/month-grid-view";
export * from "./components/time-blocking-day-week-view";
export * from "./components/event-task-modal";
export * from "./components/daily-command-center";

// Demo Seed
export * from "./demo-seed";
