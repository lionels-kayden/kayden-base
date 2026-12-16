export const BOARDS_FEATURE_META = {
  name: "boards",
  version: "1.0.0",
  title: "4gaBoards Kanban & Quản lý Dự án",
} as const;

// Actions
export * from "./actions";

// Schemas & Types
export * from "./schemas";

// Hooks
export * from "./hooks/use-board-realtime";
export * from "./hooks/use-card-stopwatch";

// Components
export * from "./components/kanban-card";
export * from "./components/kanban-list";
export * from "./components/kanban-board";
export * from "./components/board-header-filter";
export * from "./components/project-sidebar-selector";
export * from "./components/card-detail-modal";
export * from "./components/project-members-modal";
