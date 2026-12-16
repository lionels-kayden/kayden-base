"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AIBriefing, BriefingPriorityItem, BriefingType } from "@/types/database.types";
import {
  generateBriefingAction,
  getLatestBriefingAction,
} from "../actions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sparkles,
  Sun,
  CalendarDays,
  RefreshCw,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { format, isValid, parseISO } from "date-fns";

interface DashboardBriefingWidgetProps {
  onOpenFullModal: (initialBriefing?: AIBriefing | null) => void;
}

export function DashboardBriefingWidget({
  onOpenFullModal,
}: DashboardBriefingWidgetProps) {
  const [activeTab, setActiveTab] = useState<BriefingType>("morning_briefing");
  const [briefing, setBriefing] = useState<AIBriefing | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const loadLatest = useCallback(async (type: BriefingType) => {
    setIsLoading(true);
    try {
      const res = await getLatestBriefingAction(type);
      if (res.success && res.briefing) {
        setBriefing(res.briefing);
      } else {
        setBriefing(null);
      }
    } catch {
      setBriefing(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLatest(activeTab);
  }, [activeTab, loadLatest]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const res = await generateBriefingAction(activeTab);
      if (res.success && res.briefing) {
        setBriefing(res.briefing);
        toast.success(
          activeTab === "morning_briefing"
            ? "Đã tổng hợp Bản tin Sáng mới!"
            : "Đã tổng hợp Tổng kết Tuần mới!"
        );
      } else {
        toast.error(res.error || "Không thể tổng hợp bản tin AI.");
      }
    } catch {
      toast.error("Lỗi khi tạo bản tin AI.");
    } finally {
      setIsGenerating(false);
    }
  };

  const priorities = Array.isArray(briefing?.top_priorities)
    ? (briefing!.top_priorities as unknown as BriefingPriorityItem[]).slice(0, 3)
    : [];

  const summaryLines = (briefing?.summary_markdown || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));

  const createdLabel = (() => {
    if (!briefing?.created_at) return "";
    const d = parseISO(briefing.created_at);
    return isValid(d) ? format(d, "dd/MM HH:mm") : "";
  })();

  return (
    <div className="rounded-2xl border bg-card/70 p-4 sm:p-5 space-y-4 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center border border-amber-500/25 shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold tracking-tight">
                AI Briefing Trực Tiếp
              </h3>
              {createdLabel && (
                <Badge variant="outline" className="text-[10px] font-mono">
                  {createdLabel}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Xem nhanh tóm tắt điều hành hằng ngày / tuần ngay trên Dashboard.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("morning_briefing")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                activeTab === "morning_briefing"
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sun className="h-3.5 w-3.5 text-amber-500" />
              <span>Bản tin Sáng</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("weekly_review")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                activeTab === "weekly_review"
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5 text-indigo-500" />
              <span>Tổng kết Tuần</span>
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleGenerate}
            disabled={isGenerating}
            className="h-8 gap-1.5 text-xs"
          >
            {isGenerating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Làm mới</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenFullModal(briefing)}
            className="h-8 gap-1.5 text-xs"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Mở đầy đủ</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
          <span>Đang tải bản tin AI...</span>
        </div>
      ) : !briefing ? (
        <div className="py-6 text-center space-y-2">
          <p className="text-xs text-muted-foreground">
            Chưa có bản tin nào cho mục này. Nhấn &ldquo;Làm mới&rdquo; để AI tổng hợp từ dữ liệu hôm nay.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {priorities.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {priorities.map((p, idx) => (
                <Link
                  key={p.id || idx}
                  href={p.action_url || "/boards"}
                  className="rounded-xl border bg-background/80 hover:border-primary/40 p-2.5 flex items-center justify-between gap-2 transition-colors group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <span className="text-amber-500">#{idx + 1}</span>
                      <span>{p.project_name || p.type}</span>
                      {p.due_time && <span className="font-mono">• {p.due_time}</span>}
                    </div>
                    <p className="text-xs font-semibold text-foreground truncate mt-0.5">
                      {p.title}
                    </p>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary shrink-0" />
                </Link>
              ))}
            </div>
          )}

          <div className="rounded-xl bg-muted/30 border p-3 text-xs text-foreground/90 space-y-1.5">
            {(expanded ? summaryLines : summaryLines.slice(0, 4)).map((line, idx) => (
              <p key={idx} className="leading-relaxed">
                {line.replace(/\*\*/g, "").replace(/^[-*]\s+/, "• ")}
              </p>
            ))}
            {summaryLines.length > 4 && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline pt-1"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="h-3 w-3" /> Thu gọn
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3 w-3" /> Xem thêm ({summaryLines.length - 4} dòng)
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
