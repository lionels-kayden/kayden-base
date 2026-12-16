"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sun,
  Calendar,
  CheckCircle2,
  Clock,
  Sparkles,
  Volume2,
  VolumeX,
  Play,
  Pause,
  RotateCcw,
  Send,
  RefreshCw,
  TrendingUp,
  AlertTriangle,
  Wallet,
  ArrowRight,
} from "lucide-react";
import {
  AIBriefing,
  BriefingMetricsSnapshot,
  BriefingPriorityItem,
  BriefingType,
} from "@/types/database.types";
import {
  generateBriefingAction,
  getLatestBriefingAction,
  markBriefingAsReadAction,
  sendBriefingToTelegramAction,
} from "../actions";
import { toast } from "sonner";
import Link from "next/link";

function renderInlineFormatted(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={idx} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 rounded bg-muted text-xs font-mono">
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

function SafeMarkdownBriefing({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground/90">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (line.startsWith("### ")) {
          return (
            <h4 key={idx} className="text-sm font-bold text-foreground pt-2">
              {renderInlineFormatted(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith("## ")) {
          return (
            <h3 key={idx} className="text-base font-bold text-foreground pt-1">
              {renderInlineFormatted(line.slice(3))}
            </h3>
          );
        }
        if (line.startsWith("# ")) {
          return (
            <h2 key={idx} className="text-lg font-bold text-foreground">
              {renderInlineFormatted(line.slice(2))}
            </h2>
          );
        }
        if (line.startsWith("> ")) {
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-amber-500/60 pl-3 py-1 italic text-muted-foreground bg-amber-500/5 rounded-r-md"
            >
              {renderInlineFormatted(line.slice(2))}
            </blockquote>
          );
        }
        if (/^[-*]\s+/.test(line)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-amber-500 font-bold leading-relaxed">•</span>
              <span className="flex-1">{renderInlineFormatted(line.replace(/^[-*]\s+/, ""))}</span>
            </div>
          );
        }
        const orderedMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (orderedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-primary font-semibold shrink-0">{orderedMatch[1]}.</span>
              <span className="flex-1">{renderInlineFormatted(orderedMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatted(line)}</p>;
      })}
    </div>
  );
}

interface AIBriefingCenterModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialBriefing?: AIBriefing | null;
}

export function AIBriefingCenterModal({
  open,
  onOpenChange,
  initialBriefing,
}: AIBriefingCenterModalProps) {
  const [briefing, setBriefing] = React.useState<AIBriefing | null>(initialBriefing || null);
  const [activeTab, setActiveTab] = React.useState<BriefingType>("morning_briefing");
  const [isLoading, setIsLoading] = React.useState(false);
  const [isGenerating, setIsGenerating] = React.useState(false);
  const [isSendingTelegram, setIsSendingTelegram] = React.useState(false);

  // Web Speech TTS state
  const [isPlayingAudio, setIsPlayingAudio] = React.useState(false);
  const [speechRate, setSpeechRate] = React.useState<number>(1);
  const synthRef = React.useRef<SpeechSynthesis | null>(null);
  const utteranceRef = React.useRef<SpeechSynthesisUtterance | null>(null);

  React.useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      synthRef.current = window.speechSynthesis;
    }
    return () => {
      if (synthRef.current) {
        synthRef.current.cancel();
      }
    };
  }, []);

  // Fetch or refresh latest briefing when opened or tab changed
  React.useEffect(() => {
    if (synthRef.current) synthRef.current.cancel();
    setIsPlayingAudio(false);

    if (!open) {
      return;
    }

    let cancelled = false;
    const loadBriefing = async () => {
      setIsLoading(true);
      try {
        const res = await getLatestBriefingAction(activeTab);
        if (cancelled) return;
        if (res.success && res.briefing) {
          setBriefing(res.briefing);
          if (!res.briefing.is_read) {
            await markBriefingAsReadAction(res.briefing.id);
          }
        } else {
          toast.error(res.error || "Không thể tải bản tin AI.");
        }
      } catch (err: any) {
        if (!cancelled) {
          toast.error("Không thể tải bản tin: " + err.message);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadBriefing();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab]);

  const handleGenerateNew = async () => {
    setIsGenerating(true);
    if (synthRef.current) synthRef.current.cancel();
    setIsPlayingAudio(false);

    try {
      const res = await generateBriefingAction(activeTab);
      if (res.success && res.briefing) {
        setBriefing(res.briefing);
        toast.success(
          activeTab === "morning_briefing"
            ? "Đã tổng hợp bản tin sáng mới thành công!"
            : "Đã tổng hợp báo cáo tuần mới thành công!"
        );
      } else {
        toast.error(res.error || "Lỗi tạo bản tin");
      }
    } catch (err: any) {
      toast.error("Lỗi: " + err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSendTelegram = async () => {
    if (!briefing) return;
    setIsSendingTelegram(true);
    try {
      const res = await sendBriefingToTelegramAction(briefing.id);
      if (res.success) {
        toast.success(res.message || "Đã chuyển tiếp bản tin tới Telegram của bạn!");
      } else {
        toast.error(res.error || "Chưa kết nối Telegram hoặc lỗi gửi");
      }
    } catch (err: any) {
      toast.error("Lỗi: " + err.message);
    } finally {
      setIsSendingTelegram(false);
    }
  };

  // Shared helper creating a fresh SpeechSynthesisUtterance each time (required across browsers)
  const speakBriefing = React.useCallback(
    (markdown: string, rate: number) => {
      if (!synthRef.current) {
        toast.error("Trình duyệt không hỗ trợ tổng hợp giọng nói Web Speech");
        return;
      }

      synthRef.current.cancel();

      const cleanText = markdown
        .replace(/[#*_`~>-]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = "vi-VN";
      utterance.rate = rate;

      const voices = synthRef.current.getVoices();
      const viVoice = voices.find((v) => v.lang.includes("vi") || v.lang.includes("VN"));
      if (viVoice) {
        utterance.voice = viVoice;
      }

      utterance.onend = () => {
        setIsPlayingAudio(false);
      };

      utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
        if (ev.error === "canceled" || ev.error === "interrupted") return;
        setIsPlayingAudio(false);
      };

      utteranceRef.current = utterance;
      synthRef.current.speak(utterance);
      setIsPlayingAudio(true);
    },
    []
  );

  // Text-To-Speech Player
  const toggleTTS = () => {
    if (!synthRef.current || !briefing) {
      toast.error("Trình duyệt không hỗ trợ tổng hợp giọng nói Web Speech");
      return;
    }

    if (isPlayingAudio) {
      synthRef.current.cancel();
      setIsPlayingAudio(false);
      return;
    }

    speakBriefing(briefing.summary_markdown, speechRate);
  };

  const cycleSpeed = () => {
    const nextRate = speechRate === 1 ? 1.25 : speechRate === 1.25 ? 1.5 : 1;
    setSpeechRate(nextRate);
    if (isPlayingAudio && briefing) {
      speakBriefing(briefing.summary_markdown, nextRate);
    }
  };

  const snapshot = (briefing?.metrics_snapshot as unknown as BriefingMetricsSnapshot) || null;
  const priorities = ((briefing?.top_priorities as unknown as BriefingPriorityItem[]) || []).slice(0, 3);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-0 gap-0 border-border/80 bg-background/95 backdrop-blur-md">
        {/* Header with gradient banner */}
        <div className="relative p-6 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-indigo-500/10 border-b border-border/60">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pr-8">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-500 shadow-inner">
                {activeTab === "morning_briefing" ? (
                  <Sun className="w-6 h-6 animate-spin-slow" />
                ) : (
                  <TrendingUp className="w-6 h-6" />
                )}
              </div>
              <div>
                <DialogTitle className="text-xl sm:text-2xl font-bold tracking-tight">
                  {briefing?.title || (activeTab === "morning_briefing" ? "AI Morning Briefing" : "AI Weekly Review")}
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm text-muted-foreground flex items-center gap-2 mt-0.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  Trung tâm tóm tắt & điều phối ngày mới tự động
                </DialogDescription>
              </div>
            </div>

            {/* Tab switcher */}
            <div className="flex items-center bg-muted/60 p-1 rounded-xl border border-border/60 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setActiveTab("morning_briefing")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === "morning_briefing"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Bản tin sáng
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("weekly_review")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === "weekly_review"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Tổng kết tuần
              </button>
            </div>
          </div>

          {/* Audio Player Control Bar */}
          <div className="mt-5 flex items-center justify-between flex-wrap gap-3 bg-background/80 backdrop-blur-sm border border-border/60 rounded-xl px-4 py-2.5 shadow-sm">
            <div className="flex items-center gap-3">
              <Button
                variant={isPlayingAudio ? "destructive" : "default"}
                size="sm"
                onClick={toggleTTS}
                className="h-8 gap-2 px-3 rounded-lg text-xs shadow"
              >
                {isPlayingAudio ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Tạm dừng
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Đọc bản tin (AI Voice)
                  </>
                )}
              </Button>

              {isPlayingAudio && (
                <div className="flex items-center gap-1 px-2 py-1 bg-amber-500/10 rounded-md border border-amber-500/20">
                  <span className="w-1.5 h-3 bg-amber-500 rounded-full animate-bounce" />
                  <span className="w-1.5 h-4 bg-amber-500 rounded-full animate-bounce [animation-delay:0.2s]" />
                  <span className="w-1.5 h-2 bg-amber-500 rounded-full animate-bounce [animation-delay:0.4s]" />
                  <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 ml-1">
                    Đang phát giọng đọc vi-VN
                  </span>
                </div>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={cycleSpeed}
                className="h-8 px-2.5 text-xs text-muted-foreground rounded-lg"
              >
                {speechRate}x
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSendTelegram}
                disabled={isSendingTelegram || !briefing}
                className="h-8 text-xs gap-1.5 rounded-lg"
              >
                <Send className="w-3.5 h-3.5 text-blue-500" />
                {isSendingTelegram ? "Đang gửi..." : "Gửi Telegram"}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleGenerateNew}
                disabled={isGenerating}
                className="h-8 text-xs gap-1.5 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-amber-500 ${isGenerating ? "animate-spin" : ""}`} />
                {isGenerating ? "Đang tạo..." : "Tạo mới"}
              </Button>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-muted-foreground">
              <RefreshCw className="w-8 h-8 animate-spin text-amber-500" />
              <p className="text-sm">Đang nạp bản tin điều hành...</p>
            </div>
          ) : briefing ? (
            <>
              {/* Snapshot Metric Cards */}
              {snapshot && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {activeTab === "weekly_review" ? (
                    <>
                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Thẻ hoàn thành</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.pending_cards_count}{" "}
                          <span className="text-xs font-normal text-muted-foreground">thẻ</span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Deep Work tuần</span>
                          <Clock className="w-4 h-4 text-purple-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.focus_minutes_yesterday}{" "}
                          <span className="text-xs font-normal text-muted-foreground">phút</span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Thói quen đang theo</span>
                          <Sun className="w-4 h-4 text-amber-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.active_habits_count}{" "}
                          <span className="text-xs font-normal text-muted-foreground">thói quen</span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Chi tiêu tuần</span>
                          <Wallet className="w-4 h-4 text-rose-500" />
                        </div>
                        <div className="text-lg font-bold tracking-tight truncate">
                          {snapshot.monthly_budget_spent.toLocaleString("vi-VN")}{" "}
                          <span className="text-xs font-normal text-muted-foreground">đ</span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Lịch hôm nay</span>
                          <Calendar className="w-4 h-4 text-blue-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.today_events_count}{" "}
                          <span className="text-xs font-normal text-muted-foreground">sự kiện</span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Việc cần làm</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.pending_cards_count}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            {snapshot.overdue_cards_count > 0 ? `(${snapshot.overdue_cards_count} trễ)` : "thẻ"}
                          </span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Thói quen</span>
                          <Sun className="w-4 h-4 text-amber-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.habits_completed_today}/{snapshot.active_habits_count}{" "}
                          <span className="text-xs font-normal text-muted-foreground">đã xong</span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/30">
                        <div className="flex items-center justify-between text-muted-foreground mb-1">
                          <span className="text-xs font-medium">Pomodoro hôm qua</span>
                          <Clock className="w-4 h-4 text-purple-500" />
                        </div>
                        <div className="text-xl font-bold tracking-tight">
                          {snapshot.focus_minutes_yesterday}{" "}
                          <span className="text-xs font-normal text-muted-foreground">phút</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Top 3 Priorities Section */}
              {priorities.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-500" />
                      Top 3 Nhiệm Vụ Cần Giải Quyết Trước
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {priorities.map((item, index) => (
                      <div
                        key={item.id || index}
                        className="p-3.5 rounded-xl border border-border/60 bg-gradient-to-b from-card to-muted/20 flex flex-col justify-between gap-3 hover:border-amber-500/40 transition-colors"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                              #{index + 1}
                            </span>
                            <Badge
                              variant="outline"
                              className={
                                item.urgency === "high"
                                  ? "border-red-500/40 text-red-500 text-[10px]"
                                  : "border-border text-muted-foreground text-[10px]"
                              }
                            >
                              {item.urgency === "high" ? "Khẩn cấp" : "Quan trọng"}
                            </Badge>
                          </div>
                          <p className="text-sm font-medium line-clamp-2 leading-snug">
                            {item.title}
                          </p>
                          {item.project_name && (
                            <p className="text-[11px] text-muted-foreground">
                              {item.project_name}
                            </p>
                          )}
                        </div>

                        {item.action_url && (
                          <Link
                            href={item.action_url}
                            onClick={() => onOpenChange(false)}
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-medium pt-1"
                          >
                            Xử lý ngay <ArrowRight className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Full Markdown Summary Content */}
              <div className="rounded-2xl border border-border/60 bg-card/60 p-5 sm:p-6 space-y-4">
                <SafeMarkdownBriefing content={briefing.summary_markdown} />
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              Chưa có bản tin nào. Nhấn &ldquo;Tạo mới&rdquo; để tổng hợp bản tin.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

