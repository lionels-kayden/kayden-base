"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCheck,
  AlertTriangle,
  Wallet,
  Users,
  CalendarClock,
  Sparkles,
  Info,
  X,
} from "lucide-react";
import { WorkspaceAlertItem } from "@/features/integrations/global-search-action";
import {
  useNotificationsStore,
  subscribeNotifications,
} from "@/features/integrations/use-notifications-store";
import { COMMAND_PALETTE_OPEN_EVENT } from "./command-palette";
import { QUICK_CAPTURE_OPEN_EVENT } from "./quick-capture-modal";
import { cn } from "@/lib/utils";

interface NotificationCenterProps {
  compact?: boolean;
  onNavigate?: () => void;
}

interface PopupPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export function NotificationCenter({
  compact = false,
  onNavigate,
}: NotificationCenterProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [popupPos, setPopupPos] = useState<PopupPosition | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const alerts = useNotificationsStore((s) => s.alerts);
  const readIds = useNotificationsStore((s) => s.readIds);
  const loadAlerts = useNotificationsStore((s) => s.loadAlerts);
  const markRead = useNotificationsStore((s) => s.markRead);
  const markAllRead = useNotificationsStore((s) => s.markAllRead);

  const readIdSet = useMemo(() => new Set(readIds), [readIds]);

  const updatePopupPosition = useCallback(() => {
    if (!buttonRef.current || typeof window === "undefined") return;
    const rect = buttonRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 8;
    const width = Math.min(vw >= 640 ? 360 : 320, vw - margin * 2);
    const preferredLeft = compact ? rect.right - width : rect.left;
    const left = Math.max(margin, Math.min(preferredLeft, vw - width - margin));

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const estimatedHeight = 380;

    if (spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove) {
      const top = Math.max(margin, Math.min(rect.bottom + gap, vh - margin - 160));
      setPopupPos({
        left,
        width,
        top,
        maxHeight: Math.max(160, vh - top - margin),
      });
    } else {
      const bottom = Math.max(margin, vh - rect.top + gap);
      setPopupPos({
        left,
        width,
        bottom,
        maxHeight: Math.max(160, rect.top - gap - margin),
      });
    }
  }, [compact]);

  useEffect(() => {
    return subscribeNotifications();
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePopupPosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      } else if (
        (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) ||
        (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "n")
      ) {
        setOpen(false);
      }
    };

    const handleClose = () => setOpen(false);

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    const handleScroll = (e: Event) => {
      if (popupRef.current?.contains(e.target as Node)) return;
      updatePopupPosition();
    };
    window.addEventListener("resize", updatePopupPosition);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, handleClose);
    window.addEventListener(QUICK_CAPTURE_OPEN_EVENT, handleClose);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePopupPosition);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, handleClose);
      window.removeEventListener(QUICK_CAPTURE_OPEN_EVENT, handleClose);
    };
  }, [open, updatePopupPosition]);

  const unreadCount = alerts.filter((a) => !readIdSet.has(a.id)).length;

  const handleSelectAlert = (alert: WorkspaceAlertItem) => {
    markRead(alert.id);
    setOpen(false);
    onNavigate?.();
    router.push(alert.href);
  };

  const renderIcon = (alert: WorkspaceAlertItem) => {
    if (alert.category === "finance") return <Wallet className="h-3.5 w-3.5 text-emerald-500" />;
    if (alert.category === "crm") return <Users className="h-3.5 w-3.5 text-violet-500" />;
    if (alert.category === "board") return <CalendarClock className="h-3.5 w-3.5 text-amber-500" />;
    if (alert.category === "briefing") return <Sparkles className="h-3.5 w-3.5 text-primary" />;
    return <Info className="h-3.5 w-3.5 text-blue-500" />;
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          const nextOpen = !open;
          if (nextOpen) {
            updatePopupPosition();
            loadAlerts().catch(() => {});
          }
          setOpen(nextOpen);
        }}
        title="Trung tâm thông báo & nhắc việc"
        aria-label="Mở trung tâm thông báo"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          "relative flex items-center justify-center rounded-lg border border-border/70 bg-background/70 hover:bg-accent transition-colors",
          compact ? "h-8 w-8" : "h-8 w-8"
        )}
      >
        <Bell className="h-4 w-4 text-muted-foreground" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open &&
        popupPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popupRef}
            data-portal-popup="true"
            role="dialog"
            aria-label="Thông báo & Nhắc việc"
            onClick={(e) => e.stopPropagation()}
            style={{
              left: popupPos.left,
              width: popupPos.width,
              top: popupPos.top,
              bottom: popupPos.bottom,
              maxHeight: popupPos.maxHeight,
            }}
            className="fixed z-[70] pointer-events-auto flex flex-col rounded-xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95"
          >
            <div className="px-3.5 py-2.5 border-b bg-muted/40 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2">
                <Bell className="h-4 w-4 text-primary" />
                <span className="text-xs font-bold text-foreground">
                  Thông báo & Nhắc việc
                </span>
                {unreadCount > 0 && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400">
                    {unreadCount} mới
                  </span>
                )}
              </div>
              <div className="flex items-center space-x-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllRead()}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1 px-1.5 py-0.5 rounded"
                    title="Đánh dấu tất cả đã đọc"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    <span>Đọc hết</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1 text-muted-foreground hover:text-foreground rounded"
                  aria-label="Đóng thông báo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="max-h-80 flex-1 min-h-0 overflow-y-auto divide-y divide-border/50">
              {alerts.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground space-y-1.5">
                  <Bell className="h-7 w-7 mx-auto opacity-30" />
                  <p className="font-medium text-foreground">Mọi thứ đều trong tầm kiểm soát!</p>
                  <p>Không có cảnh báo quá hạn hay thông báo mới nào.</p>
                </div>
              ) : (
                alerts.map((alert) => {
                  const isUnread = !readIdSet.has(alert.id);
                  return (
                    <button
                      key={alert.id}
                      type="button"
                      onClick={() => handleSelectAlert(alert)}
                      className={cn(
                        "w-full text-left px-3.5 py-2.5 hover:bg-accent/60 transition-colors flex items-start gap-2.5",
                        isUnread ? "bg-primary/[0.04]" : "opacity-75"
                      )}
                    >
                      <div
                        className={cn(
                          "mt-0.5 h-7 w-7 rounded-lg flex items-center justify-center shrink-0 border",
                          alert.severity === "urgent"
                            ? "bg-rose-500/10 border-rose-500/20"
                            : alert.severity === "warning"
                              ? "bg-amber-500/10 border-amber-500/20"
                              : "bg-muted border-border/60"
                        )}
                      >
                        {alert.severity === "urgent" ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                        ) : (
                          renderIcon(alert)
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-foreground line-clamp-1">
                            {alert.title}
                          </p>
                          {isUnread && (
                            <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                          {alert.description}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
