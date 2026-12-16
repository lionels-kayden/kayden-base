"use client";

import { create } from "zustand";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  DEMO_STORAGE_KEYS,
  EVENT_BLANK,
  EVENT_RESET,
  EVENT_UPDATE,
  peekStoredItem,
} from "@/lib/offline/local-persistence";
import { AUTH_USER_CHANGED_EVENT, useAuthStore } from "@/features/auth/store/use-auth-store";
import {
  getWorkspaceNotificationsAction,
  markBriefingsReadAction,
  WorkspaceAlertItem,
} from "@/features/integrations/global-search-action";
import { differenceInCalendarDays, isValid, parseISO, setYear } from "date-fns";
import { recomputeCrmCadence } from "@/features/crm/demo-seed";

const READ_ALERTS_KEY_PREFIX = "workspace_os_read_alert_ids";
const NOTIFICATIONS_POLL_INTERVAL_MS = 180_000;
const NOTIFICATIONS_MIN_COOLDOWN_MS = 45_000;
const NOTIFICATIONS_VISIBILITY_STALE_MS = 120_000;

function getReadAlertsStorageKey(): string {
  if (isLocalDemoMode()) return `${READ_ALERTS_KEY_PREFIX}:demo-user-id`;
  const uid = useAuthStore.getState().user?.id;
  return uid ? `${READ_ALERTS_KEY_PREFIX}:${uid}` : `${READ_ALERTS_KEY_PREFIX}:anon`;
}

function loadReadAlertIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getReadAlertsStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveReadAlertIds(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    const arr = Array.from(new Set(ids)).slice(-200);
    localStorage.setItem(getReadAlertsStorageKey(), JSON.stringify(arr));
  } catch {
    // ignore quota errors
  }
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function buildDemoSmartAlerts(): WorkspaceAlertItem[] {
  const alerts: WorkspaceAlertItem[] = [];
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const subs = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.FINANCE_SUBSCRIPTIONS, []);
  for (const sub of subs) {
    if (sub.status !== "active" || !sub.next_billing_date) continue;
    const due = parseISO(sub.next_billing_date);
    if (!isValid(due)) continue;
    const diff = differenceInCalendarDays(due, todayMidnight);
    if (diff <= (sub.remind_days_before ?? 3)) {
      alerts.push({
        id: `demo-sub-${sub.id}-${sub.next_billing_date}`,
        category: "finance",
        severity: diff <= 0 ? "urgent" : "warning",
        title:
          diff < 0
            ? `Hóa đơn quá hạn ${Math.abs(diff)} ngày: ${sub.name}`
            : diff === 0
              ? `Hóa đơn đến hạn hôm nay: ${sub.name}`
              : `Hóa đơn sắp đến hạn (${diff} ngày): ${sub.name}`,
        description: `${Number(sub.amount || 0).toLocaleString("vi-VN")} ${sub.currency || "VND"}`,
        href: "/finance",
        createdAt: now.toISOString(),
      });
    }
  }

  const contacts = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.CRM_CONTACTS, []);
  for (const ct of contacts) {
    if (ct.birthday) {
      const bdate = parseISO(ct.birthday);
      if (isValid(bdate)) {
        let nextBday = setYear(bdate, todayMidnight.getFullYear());
        if (nextBday < todayMidnight) {
          nextBday = setYear(bdate, todayMidnight.getFullYear() + 1);
        }
        const days = differenceInCalendarDays(nextBday, todayMidnight);
        if (days >= 0 && days <= 7) {
          alerts.push({
            id: `demo-bday-${ct.id}-${nextBday.getFullYear()}`,
            category: "crm",
            severity: days <= 1 ? "urgent" : "info",
            title:
              days === 0
                ? `Hôm nay là sinh nhật ${ct.full_name}! 🎂`
                : `Sinh nhật ${ct.full_name} sau ${days} ngày`,
            description: "Nhấn để mở hồ sơ đối tác & chuẩn bị lời chúc.",
            href: `/network?contactId=${encodeURIComponent(ct.id)}`,
            createdAt: now.toISOString(),
          });
        }
      }
    }
    const liveContact = recomputeCrmCadence(ct, now);
    if (liveContact.isOverdue) {
      const freq = liveContact.contact_frequency_days || 30;
      const overdueBy = Math.max(1, liveContact.daysSinceLastContact - freq);
      const detailCopy = !liveContact.last_contacted_at
        ? `Chưa từng liên lạc — quá nhịp chăm sóc ${freq} ngày.`
        : `Đã ${liveContact.daysSinceLastContact} ngày chưa liên lạc (quá hạn ${overdueBy} ngày so với nhịp ${freq} ngày).`;
      alerts.push({
        id: `demo-crm-overdue-${liveContact.id}`,
        category: "crm",
        severity: "warning",
        title: `Cần liên lạc lại: ${liveContact.full_name}`,
        description: detailCopy,
        href: `/network?contactId=${encodeURIComponent(liveContact.id)}`,
        createdAt: now.toISOString(),
      });
    }
  }

  const tasks = peekStoredItem<any[]>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, []);
  for (const t of tasks) {
    if (t.status === "done" || !t.due_date) continue;
    const due = parseISO(t.due_date);
    if (isValid(due) && due < todayMidnight) {
      alerts.push({
        id: `demo-task-overdue-${t.id}`,
        category: "board",
        severity: t.priority === "urgent" ? "urgent" : "warning",
        title: `Công việc quá hạn: ${t.title}`,
        description: "Mở Nhiệm vụ cá nhân để xử lý hoặc xếp lại hạn.",
        href: "/tasks?tab=overdue",
        createdAt: t.due_date,
      });
    }
  }

  if (alerts.length === 0) {
    alerts.push({
      id: `demo-briefing-${now.toISOString().slice(0, 10)}`,
      category: "briefing",
      severity: "info",
      title: "AI Morning Briefing sẵn sàng",
      description: "Nhấn Ctrl+K để xem tổng quan mục tiêu & lịch trình hôm nay.",
      href: "/dashboard",
      createdAt: now.toISOString(),
    });
  }

  const weight = { urgent: 0, warning: 1, info: 2 };
  alerts.sort((a, b) => weight[a.severity] - weight[b.severity]);
  return alerts.slice(0, 15);
}

interface NotificationsStoreState {
  alerts: WorkspaceAlertItem[];
  readIds: string[];
  lastFetchedAt: number;
  isLoading: boolean;
  loadAlerts: (options?: { force?: boolean }) => Promise<void>;
  markRead: (id: string) => void;
  markAllRead: () => Promise<void>;
  resetNotifications: () => void;
}

let activeSubscribers = 0;
let fetchSeq = 0;
let teardownNotifications: (() => void) | null = null;
let fetchInFlight: Promise<void> | null = null;

export const useNotificationsStore = create<NotificationsStoreState>((set, get) => ({
  alerts: [],
  readIds: [],
  lastFetchedAt: 0,
  isLoading: false,

  loadAlerts: async (options?: { force?: boolean }) => {
    if (typeof window === "undefined") return;
    const currentReadIds = loadReadAlertIds();

    if (isLocalDemoMode()) {
      set((state) => ({
        ...(arraysEqual(state.readIds, currentReadIds) ? {} : { readIds: currentReadIds }),
        alerts: buildDemoSmartAlerts(),
        lastFetchedAt: Date.now(),
        isLoading: false,
      }));
      return;
    }

    if (!arraysEqual(get().readIds, currentReadIds)) {
      set({ readIds: currentReadIds });
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return;
    }

    const force = Boolean(options?.force);
    const elapsed = Date.now() - get().lastFetchedAt;
    if (!force && get().lastFetchedAt > 0 && elapsed < NOTIFICATIONS_MIN_COOLDOWN_MS) {
      return;
    }

    if (fetchInFlight) return fetchInFlight;

    const seq = ++fetchSeq;
    set({ isLoading: true });
    fetchInFlight = (async () => {
      try {
        const res = await getWorkspaceNotificationsAction();
        if (seq !== fetchSeq) return;
        if (res.success) {
          set({
            alerts: res.alerts,
            lastFetchedAt: Date.now(),
          });
        }
      } catch {
        // Ignore transient network/server errors while loading notifications
      } finally {
        if (seq === fetchSeq) {
          set({ isLoading: false });
        }
        fetchInFlight = null;
      }
    })();

    return fetchInFlight;
  },

  markRead: (id: string) => {
    const next = Array.from(new Set([...get().readIds, id])).slice(-200);
    set({ readIds: next });
    saveReadAlertIds(next);
  },

  markAllRead: async () => {
    const next = Array.from(
      new Set([...get().readIds, ...get().alerts.map((a) => a.id)])
    ).slice(-200);
    set({ readIds: next });
    saveReadAlertIds(next);

    if (!isLocalDemoMode()) {
      try {
        await markBriefingsReadAction();
      } catch {
        // Ignore transient network/server errors
      }
    }
  },

  resetNotifications: () => {
    fetchSeq++;
    fetchInFlight = null;
    set({
      alerts: [],
      readIds: [],
      lastFetchedAt: 0,
      isLoading: false,
    });
  },
}));

export function subscribeNotifications(): () => void {
  if (typeof window === "undefined") return () => {};

  activeSubscribers++;
  if (activeSubscribers === 1 && !teardownNotifications) {
    const { loadAlerts } = useNotificationsStore.getState();
    loadAlerts().catch(() => {});

    const handleDemoUpdate = () => {
      if (isLocalDemoMode()) {
        loadAlerts({ force: true }).catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (isLocalDemoMode()) {
        loadAlerts({ force: true }).catch(() => {});
        return;
      }
      const { lastFetchedAt } = useNotificationsStore.getState();
      if (Date.now() - lastFetchedAt > NOTIFICATIONS_VISIBILITY_STALE_MS) {
        loadAlerts({ force: true }).catch(() => {});
      }
    };

    const handleOnline = () => {
      if (document.visibilityState === "visible") {
        loadAlerts({ force: true }).catch(() => {});
      }
    };

    const handleAuthChanged = (ev: Event) => {
      const uid = (ev as CustomEvent<{ userId?: string | null }>).detail?.userId ?? null;
      useNotificationsStore.getState().resetNotifications();
      if (uid) {
        useNotificationsStore.getState().loadAlerts({ force: true }).catch(() => {});
      }
    };

    window.addEventListener(EVENT_UPDATE, handleDemoUpdate);
    window.addEventListener(EVENT_RESET, handleDemoUpdate);
    window.addEventListener(EVENT_BLANK, handleDemoUpdate);
    window.addEventListener("online", handleOnline);
    window.addEventListener(AUTH_USER_CHANGED_EVENT, handleAuthChanged);
    document.addEventListener("visibilitychange", handleVisibility);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      loadAlerts().catch(() => {});
    }, NOTIFICATIONS_POLL_INTERVAL_MS);

    teardownNotifications = () => {
      window.removeEventListener(EVENT_UPDATE, handleDemoUpdate);
      window.removeEventListener(EVENT_RESET, handleDemoUpdate);
      window.removeEventListener(EVENT_BLANK, handleDemoUpdate);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener(AUTH_USER_CHANGED_EVENT, handleAuthChanged);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(intervalId);
    };
  }

  return () => {
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0 && teardownNotifications) {
      teardownNotifications();
      teardownNotifications = null;
    }
  };
}
