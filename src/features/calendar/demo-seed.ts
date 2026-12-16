import {
  Project,
  CalendarEvent,
  PersonalTask,
  KanbanCardWithDetails,
} from "@/types/database.types";

export function getInitialCalendarSeed(_userId = "demo-user"): {
  projects: Project[];
  events: CalendarEvent[];
  tasks: PersonalTask[];
  cards: KanbanCardWithDetails[];
} {
  return {
    projects: [],
    events: [],
    tasks: [],
    cards: [],
  };
}
