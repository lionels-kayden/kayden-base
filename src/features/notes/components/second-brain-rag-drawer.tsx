"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  RagChatMessage,
  RagCitation,
  NoteWithDetails,
} from "@/types/database.types";
import { RagQueryInput } from "../schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Bot,
  Send,
  Sparkles,
  Loader2,
  X,
  FileText,
  FolderGit2,
  Users,
  Wallet,
  ExternalLink,
  ChevronRight,
  HelpCircle,
  Lightbulb,
  RotateCcw,
} from "lucide-react";
import { format, isValid, parseISO } from "date-fns";

interface SecondBrainRagDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onAskRag: (input: RagQueryInput) => Promise<{
    answer: string;
    citations: RagCitation[];
  } | null>;
  onSelectNoteCitation: (noteId: string) => void;
}

const SUGGESTED_PROMPTS = [
  "Tóm tắt các ghi chú và tài liệu liên quan đến Dự án 4gaBoards?",
  "Tổng hợp tình hình chi tiêu tháng này và các ghi chú họp đối tác?",
  "Tìm lại ghi chú kiến trúc bảo mật AES-256 và hợp đồng PDF?",
  "Hôm nay tôi đã ghi lại những mục tiêu và thói quen nào?",
];

function renderInlineRag(text: string, keyPrefix = "rag"): React.ReactNode[] {
  const regex =
    /(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*(?!\s)(?:[^*\n]|\*\*[^*\n]+\*\*)+(?<!\s)\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      parts.push(
        <code
          key={`${keyPrefix}-${idx}`}
          className="px-1 py-0.5 rounded bg-background/70 font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("***") && token.endsWith("***") && token.length > 6) {
      parts.push(
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold italic">
          {token.slice(3, -3)}
        </strong>
      );
    } else if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      parts.push(
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      parts.push(
        <em key={`${keyPrefix}-${idx}`} className="italic">
          {renderInlineRag(token.slice(1, -1), `${keyPrefix}-${idx}`)}
        </em>
      );
    } else {
      parts.push(token);
    }
    lastIndex = regex.lastIndex;
    idx++;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderRagMarkdown(content: string) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="space-y-1 leading-relaxed break-words">
      {lines.map((line, idx) => {
        if (!line.trim()) {
          return <div key={idx} className="h-1.5" />;
        }
        if (/^[-*]\s+/.test(line.trim())) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="shrink-0 opacity-70">•</span>
              <span className="flex-1">
                {renderInlineRag(line.trim().replace(/^[-*]\s+/, ""), `l-${idx}`)}
              </span>
            </div>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInlineRag(line, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

const INITIAL_RAG_WELCOME: RagChatMessage = {
  id: "welcome-1",
  role: "assistant",
  content: `Xin chào! Tôi là **AI Knowledge Base Assistant** của bạn. 

Tôi có khả năng tìm kiếm ngữ nghĩa và tổng hợp tri thức liên thông giữa:
- 📝 **Ghi chú & Web Clips** trong Second Brain
- 📋 **Thẻ công việc** thuộc Projects & Kanban Boards
- 👥 **Hồ sơ đối tác & Nhật ký tương tác** từ Network & CRM
- 💰 **Sổ cái chi tiêu & Ví tiền** từ Finance

Hãy đặt bất kỳ câu hỏi nào hoặc chọn một trong các gợi ý bên dưới!`,
  timestamp: new Date(2026, 10, 25, 9, 0, 0).toISOString(),
};

export function SecondBrainRagDrawer({
  isOpen,
  onClose,
  onAskRag,
  onSelectNoteCitation,
}: SecondBrainRagDrawerProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<RagChatMessage[]>([INITIAL_RAG_WELCOME]);

  const [inputQuery, setInputQuery] = useState("");
  const [loading, setLoading] = useState(false);

  // Search scope toggles
  const [includeCards, setIncludeCards] = useState(true);
  const [includeFinance, setIncludeFinance] = useState(true);
  const [includeContacts, setIncludeContacts] = useState(true);

  if (!isOpen) return null;

  const handleSend = async (queryText?: string) => {
    const q = queryText || inputQuery;
    if (!q.trim() || loading) return;

    const userMessage: RagChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: q.trim(),
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputQuery("");
    setLoading(true);

    try {
      const response = await onAskRag({
        query: q.trim(),
        include_cards: includeCards,
        include_finance: includeFinance,
        include_contacts: includeContacts,
        match_count: 8,
      });

      if (response) {
        const assistantMessage: RagChatMessage = {
          id: `ai-${Date.now()}`,
          role: "assistant",
          content: response.answer,
          citations: response.citations,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-err-${Date.now()}`,
            role: "assistant",
            content:
              "Xin lỗi, tôi chưa thể truy vấn dữ liệu Second Brain lúc này. Vui lòng kiểm tra kết nối hoặc thử lại sau.",
            timestamp: new Date().toISOString(),
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-err-${Date.now()}`,
          role: "assistant",
          content:
            "Đã xảy ra lỗi khi xử lý câu hỏi RAG. Vui lòng thử lại sau giây lát.",
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 w-full sm:w-[480px] lg:w-[520px] bg-card/95 backdrop-blur-md border-l shadow-2xl z-50 flex flex-col animate-in slide-in-from-right duration-300">
      {/* Drawer Header */}
      <div className="p-4 border-b flex items-center justify-between bg-muted/30">
        <div className="flex items-center space-x-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shadow-xs shrink-0">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-sm text-foreground flex items-center space-x-1.5">
              <span>AI Knowledge Base</span>
              <Badge variant="outline" className="text-[10px] text-primary border-primary/30">
                RAG AI
              </Badge>
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Truy vấn ngữ nghĩa liên thông Notes, Projects & Kanban, Finance & Network
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setMessages([{ ...INITIAL_RAG_WELCOME, timestamp: new Date().toISOString() }]);
              }}
              aria-label="Làm mới cuộc trò chuyện"
              title="Làm mới cuộc trò chuyện"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label="Đóng trợ lý RAG"
            title="Đóng trợ lý RAG"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Cross-Module Scope Pills */}
      <div className="px-4 py-2 bg-muted/20 border-b flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span className="text-[11px] font-semibold">Phạm vi:</span>
        <button
          type="button"
          onClick={() => setIncludeCards(!includeCards)}
          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
            includeCards
              ? "bg-primary/10 text-primary border-primary/30 font-semibold"
              : "bg-muted text-muted-foreground border-transparent"
          }`}
        >
          4gaBoards ({includeCards ? "Bật" : "Tắt"})
        </button>
        <button
          type="button"
          onClick={() => setIncludeFinance(!includeFinance)}
          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
            includeFinance
              ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 font-semibold"
              : "bg-muted text-muted-foreground border-transparent"
          }`}
        >
          Finance ({includeFinance ? "Bật" : "Tắt"})
        </button>
        <button
          type="button"
          onClick={() => setIncludeContacts(!includeContacts)}
          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
            includeContacts
              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 font-semibold"
              : "bg-muted text-muted-foreground border-transparent"
          }`}
        >
          CRM ({includeContacts ? "Bật" : "Tắt"})
        </button>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.role === "user" ? "items-end" : "items-start"
            }`}
          >
            <div
              className={`p-3.5 rounded-2xl max-w-[90%] leading-relaxed ${
                msg.role === "user"
                  ? "bg-primary text-primary-foreground font-medium rounded-tr-xs"
                  : "bg-muted/70 text-foreground border rounded-tl-xs shadow-xs"
              }`}
            >
              {renderRagMarkdown(msg.content)}

              {/* Source Citations */}
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-border/60 space-y-1.5">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex items-center space-x-1">
                    <Sparkles className="h-3 w-3 text-amber-500" />
                    <span>Nguồn trích dẫn ({msg.citations.length}):</span>
                  </span>

                  <div className="flex flex-col gap-1.5">
                    {msg.citations.map((cite) => {
                      const canNavigate =
                        cite.type === "note" ||
                        cite.type === "card" ||
                        cite.type === "contact" ||
                        cite.type === "transaction";
                      const handleCitationClick = () => {
                        if (cite.type === "note") {
                          onSelectNoteCitation(cite.id);
                          return;
                        }
                        if (cite.type === "card") {
                          onClose();
                          router.push(`/boards?cardId=${encodeURIComponent(cite.id)}`);
                          return;
                        }
                        if (cite.type === "contact") {
                          onClose();
                          router.push(`/network?contactId=${encodeURIComponent(cite.id)}`);
                          return;
                        }
                        if (cite.type === "transaction") {
                          onClose();
                          router.push("/finance");
                        }
                      };
                      return (
                      <button
                        key={`${cite.type}-${cite.id}`}
                        type="button"
                        onClick={handleCitationClick}
                        disabled={!canNavigate}
                        className={`w-full p-2 rounded-lg border bg-background/80 flex items-start justify-between gap-2 text-left transition-colors ${
                          canNavigate
                            ? "hover:border-primary/50 cursor-pointer hover:bg-primary/5"
                            : "opacity-75 cursor-default"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center space-x-1.5">
                            {cite.type === "note" && (
                              <FileText className="h-3 w-3 text-primary shrink-0" />
                            )}
                            {cite.type === "card" && (
                              <FolderGit2 className="h-3 w-3 text-blue-500 shrink-0" />
                            )}
                            {cite.type === "contact" && (
                              <Users className="h-3 w-3 text-emerald-500 shrink-0" />
                            )}
                            {cite.type === "transaction" && (
                              <Wallet className="h-3 w-3 text-amber-500 shrink-0" />
                            )}
                            <span className="font-semibold text-foreground truncate">
                              {cite.title}
                            </span>
                          </div>
                          <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">
                            {cite.excerpt}
                          </p>
                        </div>

                        {canNavigate && (
                          <span className="text-[10px] text-primary flex items-center space-x-0.5 shrink-0 pt-0.5">
                            <span>Mở</span>
                            <ChevronRight className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <span className="text-[9px] text-muted-foreground px-1 mt-1">
              {isValid(parseISO(msg.timestamp)) ? format(parseISO(msg.timestamp), "HH:mm") : ""}
            </span>
          </div>
        ))}

        {loading && (
          <div className="flex items-center space-x-2 text-muted-foreground bg-muted/40 p-3 rounded-xl border w-fit">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span className="text-xs">Đang quét tri thức & tổng hợp câu trả lời...</span>
          </div>
        )}
      </div>

      {/* Suggested Starters */}
      {messages.length <= 2 && !loading && (
        <div className="p-3 bg-muted/30 border-t space-y-1.5">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase flex items-center space-x-1">
            <Lightbulb className="h-3 w-3 text-amber-500" />
            <span>Gợi ý câu hỏi nhanh:</span>
          </span>
          <div className="flex flex-col gap-1">
            {SUGGESTED_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => handleSend(prompt)}
                className="text-left text-[11px] p-1.5 rounded-lg border bg-background/80 hover:bg-muted text-foreground/90 transition-colors truncate"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Query Input Box */}
      <div className="p-3 border-t bg-card/90">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center space-x-2"
        >
          <Input
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            placeholder="Hỏi bất kỳ điều gì về ghi chú, dự án, tài chính..."
            className="h-9 text-xs flex-1"
            disabled={loading}
          />
          <Button
            type="submit"
            size="icon"
            className="h-9 w-9 shrink-0"
            disabled={loading || !inputQuery.trim()}
            aria-label="Gửi câu hỏi"
            title="Gửi câu hỏi"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </form>
      </div>
    </div>
  );
}
