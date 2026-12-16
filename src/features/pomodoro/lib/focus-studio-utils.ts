import type {
  DailyFocusMetric,
  FocusSessionWithRelations,
  KanbanCardWithDetails,
  PersonalTask,
  Project,
} from "@/types/database.types";

export type ChimeSoundType =
  | "singing_bowl"
  | "soft_piano"
  | "digital_ping"
  | "silent";

export type BreathingPattern = "box_4444" | "relax_478";

export interface FocusStudioPrefs {
  deepWorkMinutes: number;
  chimeSound: ChimeSoundType;
  autoPauseAmbientOnBreak: boolean;
  wakeLockEnabled: boolean;
  breathingPattern: BreathingPattern;
}

export const DEFAULT_FOCUS_STUDIO_PREFS: FocusStudioPrefs = {
  deepWorkMinutes: 50,
  chimeSound: "singing_bowl",
  autoPauseAmbientOnBreak: false,
  wakeLockEnabled: true,
  breathingPattern: "box_4444",
};

export interface HeatmapDay {
  date: string;
  focusMinutes: number;
  completedPomodoros: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ProjectBreakdownItem {
  projectId: string | null;
  projectName: string;
  color: string;
  minutes: number;
  percent: number;
  valueVnd: number;
}

/**
 * Normalizes Vietnamese text (strips diacritics, maps đ -> d, lowercases)
 * for instant client-side Search-Key filtering with zero AI/LLM cost.
 */
export function normalizeSearchKey(input: string): string {
  if (!input) return "";
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface ParsedSearchKeyQuery {
  targetType: "all" | "card" | "task";
  projectFilters: string[];
  projectFilter: string;
  keywords: string[];
}

/**
 * Parses quick search-key prefixes:
 * - `@card` / `@duan` / `@the` -> only Kanban cards
 * - `@task` / `@nv` / `@canhan` -> only personal tasks
 * - `#<project>` -> filter by project name fragment
 * Remaining tokens (including unrecognized `@...`) act as AND keywords.
 */
export function parseSearchKeyQuery(raw: string): ParsedSearchKeyQuery {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  let targetType: "all" | "card" | "task" = "all";
  const projectFilters: string[] = [];
  const keywords: string[] = [];

  for (const token of tokens) {
    const norm = normalizeSearchKey(token);
    if (!norm) continue;

    if (norm === "@card" || norm === "@duan" || norm === "@the") {
      targetType = "card";
    } else if (norm === "@task" || norm === "@nv" || norm === "@canhan") {
      targetType = "task";
    } else if (norm.startsWith("#") && norm.length > 1) {
      projectFilters.push(norm.slice(1));
    } else if (norm !== "@" && norm !== "#") {
      keywords.push(norm);
    }
  }

  return {
    targetType,
    projectFilters,
    projectFilter: projectFilters[projectFilters.length - 1] || "",
    keywords,
  };
}

function scoreMatchedTarget(
  title: string,
  projectName: string,
  priority: string,
  extraText: string,
  parsed: ParsedSearchKeyQuery
): number {
  const normTitle = normalizeSearchKey(title);
  const normProj = normalizeSearchKey(projectName);
  const normPrio = normalizeSearchKey(priority);
  const normExtra = normalizeSearchKey(extraText);

  for (const pf of parsed.projectFilters) {
    if (!normProj.includes(pf)) {
      return -1;
    }
  }

  const combined = `${normTitle} ${normProj} ${normPrio} ${normExtra}`;
  for (const kw of parsed.keywords) {
    if (!combined.includes(kw)) {
      return -1;
    }
  }

  let score = 1;
  if (parsed.keywords.length === 0) {
    return score;
  }

  const joinedQuery = parsed.keywords.join(" ");
  if (normTitle === joinedQuery) score += 100;
  else if (normTitle.startsWith(joinedQuery)) score += 60;
  else if (normTitle.includes(joinedQuery)) score += 40;

  for (const kw of parsed.keywords) {
    if (normTitle.includes(kw)) score += 15;
    if (normProj.includes(kw)) score += 6;
    if (normExtra.includes(kw)) score += 4;
  }

  if (normPrio === "urgent" || normPrio === "high") score += 2;
  return score;
}

export function searchFocusTargets(
  rawQuery: string,
  projects: Project[],
  cards: KanbanCardWithDetails[],
  tasks: PersonalTask[],
  selectedTaskId?: string | null
): { cards: KanbanCardWithDetails[]; tasks: PersonalTask[] } {
  const parsed = parseSearchKeyQuery(rawQuery);
  const projById = new Map<string, Project>();
  for (const p of projects || []) {
    projById.set(p.id, p);
  }

  const matchedCards: Array<{ item: KanbanCardWithDetails; score: number }> = [];
  if (parsed.targetType === "all" || parsed.targetType === "card") {
    for (const card of cards || []) {
      const projName = card.project_id ? projById.get(card.project_id)?.name || "" : "";
      const checklistText = (card.checklists || []).map((c) => c.title).join(" ");
      const score = scoreMatchedTarget(
        card.title,
        projName,
        card.priority || "medium",
        checklistText,
        parsed
      );
      if (score >= 0) {
        matchedCards.push({ item: card, score });
      }
    }
    matchedCards.sort((a, b) => b.score - a.score);
  }

  const matchedTasks: Array<{ item: PersonalTask; score: number }> = [];
  if (parsed.targetType === "all" || parsed.targetType === "task") {
    for (const task of tasks || []) {
      if (task.status === "done" && task.id !== selectedTaskId) continue;
      const projName = task.project_id
        ? projById.get(task.project_id)?.name || "ca nhan"
        : "ca nhan";
      const score = scoreMatchedTarget(
        task.title,
        projName,
        task.priority || "medium",
        task.description || "",
        parsed
      );
      if (score >= 0) {
        matchedTasks.push({ item: task, score });
      }
    }
    matchedTasks.sort((a, b) => b.score - a.score);
  }

  return {
    cards: matchedCards.map((m) => m.item),
    tasks: matchedTasks.map((m) => m.item),
  };
}

function attachOscCleanup(osc: OscillatorNode, gain: GainNode): void {
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // already disconnected
    }
  };
}

/**
 * Synthesizes Web Audio completion chimes with zero external audio assets.
 */
export function playCompletionChime(
  type: ChimeSoundType,
  audioCtx: AudioContext | null
): void {
  if (
    type === "silent" ||
    !audioCtx ||
    audioCtx.state === "closed" ||
    (audioCtx.state as string) === "closing"
  ) {
    return;
  }

  try {
    const now = audioCtx.currentTime;
    if (type === "singing_bowl") {
      const freqs = [432, 648, 864];
      freqs.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now);
        const peak = idx === 0 ? 0.22 : 0.1 / idx;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.8);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        attachOscCleanup(osc, gain);
        osc.start(now);
        osc.stop(now + 1.85);
      });
      return;
    }

    if (type === "soft_piano") {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const startAt = now + idx * 0.13;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(0.18, startAt + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.85);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        attachOscCleanup(osc, gain);
        osc.start(startAt);
        osc.stop(startAt + 0.9);
      });
      return;
    }

    if (type === "digital_ping") {
      const notes = [880, 1174.66];
      notes.forEach((freq, idx) => {
        const startAt = now + idx * 0.14;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(0.16, startAt + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.35);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        attachOscCleanup(osc, gain);
        osc.start(startAt);
        osc.stop(startAt + 0.4);
      });
    }
  } catch {
    // ignore Web Audio playback failure in restricted environments
  }
}

const STRICT_YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseYmdUtcMs(dateStr: string): number {
  const match = STRICT_YMD_REGEX.exec(dateStr);
  if (!match) return NaN;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const ms = Date.UTC(year, month - 1, day);
  const verify = new Date(ms);
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() + 1 !== month ||
    verify.getUTCDate() !== day
  ) {
    return NaN;
  }
  return ms;
}

function formatUtcMsToYmd(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getLocalTodayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Computes focus streak metrics from daily focus logs.
 * Keeps yesterday's streak alive in the morning before today's first focus session.
 */
export function computeFocusStreaks(
  dailyRows: Array<{ date: string; focusMinutes: number }>,
  dailyGoalMinutes: number,
  todayDateStr?: string
): {
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  goalHitDays: number;
} {
  const goal =
    Number.isFinite(dailyGoalMinutes) && dailyGoalMinutes > 0
      ? dailyGoalMinutes
      : 240;
  const minutesByDate = new Map<string, number>();

  for (const row of dailyRows || []) {
    if (!row?.date || !Number.isFinite(parseYmdUtcMs(row.date))) continue;
    const mins = Number.isFinite(row.focusMinutes) ? Math.max(0, row.focusMinutes) : 0;
    minutesByDate.set(row.date, (minutesByDate.get(row.date) || 0) + mins);
  }

  let activeDays = 0;
  let goalHitDays = 0;
  const activeDatesSorted: string[] = [];

  minutesByDate.forEach((mins, date) => {
    if (mins > 0) {
      activeDays += 1;
      activeDatesSorted.push(date);
    }
    if (mins >= goal) {
      goalHitDays += 1;
    }
  });

  activeDatesSorted.sort();

  let longestStreak = 0;
  let run = 0;
  let prevDayMs = NaN;
  const DAY_MS = 86400000;

  for (const date of activeDatesSorted) {
    const ms = parseYmdUtcMs(date);
    if (!Number.isFinite(ms)) continue;
    if (Number.isFinite(prevDayMs) && ms - prevDayMs === DAY_MS) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevDayMs = ms;
  }

  const today = todayDateStr || getLocalTodayYmd();
  const todayMs = parseYmdUtcMs(today);
  let currentStreak = 0;

  if (Number.isFinite(todayMs)) {
    const todayMins = minutesByDate.get(today) || 0;
    let cursorMs = todayMins > 0 ? todayMs : todayMs - DAY_MS;

    while (true) {
      const key = formatUtcMsToYmd(cursorMs);
      if ((minutesByDate.get(key) || 0) > 0) {
        currentStreak += 1;
        cursorMs -= DAY_MS;
      } else {
        break;
      }
    }
  }

  return { currentStreak, longestStreak, activeDays, goalHitDays };
}

/**
 * Builds an N-week (default 12 weeks = 84 days) GitHub-style heatmap grid ending today.
 */
export function buildHeatmapGrid(
  dailyRows: Array<{
    date: string;
    focusMinutes: number;
    completedPomodoros?: number;
  }>,
  dailyGoalMinutes: number,
  weeks = 12,
  todayDateStr?: string
): HeatmapDay[] {
  const safeWeeks = Number.isFinite(weeks) ? Math.max(1, Math.round(weeks)) : 12;
  const totalDays = safeWeeks * 7;
  const goal =
    Number.isFinite(dailyGoalMinutes) && dailyGoalMinutes > 0
      ? dailyGoalMinutes
      : 240;
  const map = new Map<string, { focusMinutes: number; completedPomodoros: number }>();

  for (const row of dailyRows || []) {
    if (!row?.date || !Number.isFinite(parseYmdUtcMs(row.date))) continue;
    const prev = map.get(row.date) || { focusMinutes: 0, completedPomodoros: 0 };
    map.set(row.date, {
      focusMinutes: prev.focusMinutes + Math.max(0, Math.round(row.focusMinutes || 0)),
      completedPomodoros:
        prev.completedPomodoros + Math.max(0, Math.round(row.completedPomodoros || 0)),
    });
  }

  const today = todayDateStr || getLocalTodayYmd();
  const todayMs = parseYmdUtcMs(today);
  const DAY_MS = 86400000;
  const anchorMs = Number.isFinite(todayMs) ? todayMs : parseYmdUtcMs(getLocalTodayYmd());
  const startMs = anchorMs - (totalDays - 1) * DAY_MS;

  const days: HeatmapDay[] = [];
  for (let i = 0; i < totalDays; i++) {
    const date = formatUtcMsToYmd(startMs + i * DAY_MS);
    const bucket = map.get(date) || { focusMinutes: 0, completedPomodoros: 0 };
    const ratio = bucket.focusMinutes / goal;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (bucket.focusMinutes > 0) {
      if (ratio >= 1.0) level = 4;
      else if (ratio >= 0.6) level = 3;
      else if (ratio >= 0.3) level = 2;
      else level = 1;
    }
    days.push({
      date,
      focusMinutes: bucket.focusMinutes,
      completedPomodoros: bucket.completedPomodoros,
      level,
    });
  }

  return days;
}

const DEFAULT_PROJECT_PALETTE = [
  "#3b82f6",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#06b6d4",
];

/**
 * Aggregates focus duration, share %, and VND billable value per project.
 * Keys projects by ID (and explicit "__other__" sentinel) when session IDs are available
 * so same-named projects or a project named "Khác" never collide.
 */
export function computeProjectBreakdown(
  dailyMetrics: DailyFocusMetric[],
  sessions: FocusSessionWithRelations[],
  projects?: Array<{
    id?: string;
    name: string;
    color: string;
    default_hourly_rate?: number | null;
  }>
): ProjectBreakdownItem[] {
  const projById = new Map<
    string,
    { name: string; color: string; rate: number }
  >();
  const projByName = new Map<
    string,
    { id: string | null; color: string; rate: number }
  >();

  for (const p of projects || []) {
    if (!p?.name) continue;
    const color = p.color || "#3b82f6";
    const rate = typeof p.default_hourly_rate === "number" ? p.default_hourly_rate : 0;
    if (p.id) {
      projById.set(p.id, { name: p.name, color, rate });
    }
    if (!projByName.has(p.name)) {
      projByName.set(p.name, { id: p.id || null, color, rate });
    }
  }

  const buckets = new Map<
    string,
    { projectId: string | null; name: string; seconds: number; color?: string; rate?: number }
  >();

  // First aggregate from dailyMetrics (captures full window even beyond recent 15 sessions)
  for (const day of dailyMetrics || []) {
    const pm = day?.projectMinutes || {};
    for (const [name, mins] of Object.entries(pm)) {
      if (!Number.isFinite(mins) || mins <= 0) continue;
      const isOther = name === "Khác";
      const key = isOther ? "__other__" : `name:${name}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.seconds += mins * 60;
      } else {
        const meta = !isOther ? projByName.get(name) : undefined;
        buckets.set(key, {
          projectId: meta?.id || null,
          name,
          seconds: mins * 60,
          color: meta?.color,
          rate: meta?.rate,
        });
      }
    }
  }

  // Fallback to raw sessions when dailyMetrics has no per-project map
  if (buckets.size === 0 && Array.isArray(sessions) && sessions.length > 0) {
    for (const s of sessions) {
      if (s.mode !== "pomodoro" && s.mode !== "deep_work" && s.mode !== "stopwatch") {
        continue;
      }
      const secs = Number.isFinite(s.actual_seconds) ? Math.max(0, s.actual_seconds) : 0;
      if (secs <= 0) continue;
      const pid = s.project?.id || s.project_id || null;
      const key = pid ? `id:${pid}` : "__other__";
      const meta = pid ? projById.get(pid) : undefined;
      const name = s.project?.name || meta?.name || "Khác";
      const color = s.project?.color || meta?.color;
      const rate =
        typeof s.project?.default_hourly_rate === "number"
          ? s.project.default_hourly_rate
          : meta?.rate;

      const existing = buckets.get(key);
      if (existing) {
        existing.seconds += secs;
      } else {
        buckets.set(key, { projectId: pid, name, seconds: secs, color, rate });
      }
    }
  }

  const totalSeconds = Array.from(buckets.values()).reduce(
    (sum, b) => sum + b.seconds,
    0
  );
  if (totalSeconds === 0) return [];

  return Array.from(buckets.entries())
    .sort((a, b) => b[1].seconds - a[1].seconds)
    .map(([key, b], idx) => {
      const minutes = Math.round(b.seconds / 60);
      const isOther = key === "__other__";
      const rate = isOther ? 0 : b.rate ?? 0;
      const color =
        b.color ||
        (isOther
          ? "#64748b"
          : DEFAULT_PROJECT_PALETTE[idx % DEFAULT_PROJECT_PALETTE.length]);
      return {
        projectId: b.projectId,
        projectName: b.name,
        color,
        minutes,
        percent: Math.round((b.seconds / totalSeconds) * 100),
        valueVnd: Math.round((b.seconds / 3600) * rate),
      };
    });
}

export function computeRatingSummary(sessions: FocusSessionWithRelations[]): {
  averageRating: number | null;
  ratedCount: number;
} {
  const valid = (sessions || []).filter(
    (s) => typeof s.focus_rating === "number" && s.focus_rating >= 1 && s.focus_rating <= 5
  );
  if (valid.length === 0) {
    return { averageRating: null, ratedCount: 0 };
  }
  const sum = valid.reduce((acc, s) => acc + (s.focus_rating || 0), 0);
  return {
    averageRating: Math.round((sum / valid.length) * 10) / 10,
    ratedCount: valid.length,
  };
}

/**
 * Computes guided breathing phase for short/long breaks.
 * - `box_4444`: 4s inhale -> 4s hold -> 4s exhale -> 4s rest (16s cycle)
 * - `relax_478`: 4s inhale -> 7s hold -> 8s exhale (19s cycle)
 */
export function getBreathingPhase(
  elapsedSeconds: number,
  pattern: BreathingPattern
): {
  phase: "inhale" | "hold" | "exhale" | "rest";
  label: string;
  secondsLeft: number;
  progress: number;
} {
  const safeElapsed = Number.isFinite(elapsedSeconds)
    ? Math.max(0, Math.floor(elapsedSeconds))
    : 0;

  if (pattern === "relax_478") {
    const cycle = 19;
    const pos = safeElapsed % cycle;
    if (pos < 4) {
      return {
        phase: "inhale",
        label: "Hít vào nhẹ",
        secondsLeft: 4 - pos,
        progress: (pos + 1) / 4,
      };
    }
    if (pos < 11) {
      const within = pos - 4;
      return {
        phase: "hold",
        label: "Giữ hơi",
        secondsLeft: 7 - within,
        progress: (within + 1) / 7,
      };
    }
    const within = pos - 11;
    return {
      phase: "exhale",
      label: "Thở ra chậm",
      secondsLeft: 8 - within,
      progress: (within + 1) / 8,
    };
  }

  const cycle = 16;
  const pos = safeElapsed % cycle;
  if (pos < 4) {
    return {
      phase: "inhale",
      label: "Hít vào",
      secondsLeft: 4 - pos,
      progress: (pos + 1) / 4,
    };
  }
  if (pos < 8) {
    const within = pos - 4;
    return {
      phase: "hold",
      label: "Giữ hơi",
      secondsLeft: 4 - within,
      progress: (within + 1) / 4,
    };
  }
  if (pos < 12) {
    const within = pos - 8;
    return {
      phase: "exhale",
      label: "Thở ra",
      secondsLeft: 4 - within,
      progress: (within + 1) / 4,
    };
  }
  const within = pos - 12;
  return {
    phase: "rest",
    label: "Thư giãn",
    secondsLeft: 4 - within,
    progress: (within + 1) / 4,
  };
}
