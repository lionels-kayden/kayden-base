"use client";

import { useState, useRef, useMemo } from "react";
import { NoteWithDetails, NotebookWithNotesCount } from "@/types/database.types";
import { NoteSortOption } from "../hooks/use-second-brain";
import {
  NOTE_TEMPLATES,
  NoteTemplateId,
  extractOutgoingWikiLinks,
  normalizeVietnameseText,
} from "../utils/second-brain-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Search,
  Plus,
  Pin,
  Cloud,
  FileText,
  X,
  ChevronDown,
  Upload,
  Zap,
  ArrowUpDown,
  Link2,
} from "lucide-react";
import { format, isValid, parseISO } from "date-fns";

interface NotesFeedListProps {
  notes: NoteWithDetails[];
  notebooks: NotebookWithNotesCount[];
  activeNoteId: string | null;
  searchTerm: string;
  onSearchChange: (val: string) => void;
  searchSnippetsById: Record<string, { snippet: string; highlightTerm: string }>;
  sortBy: NoteSortOption;
  onSortChange: (sort: NoteSortOption) => void;
  onSelectNote: (noteId: string) => void;
  onNewNoteFromTemplate: (templateId: NoteTemplateId) => void;
  onQuickCapture: (title: string) => Promise<void> | void;
  onImportMarkdownFile: (files: File | File[]) => Promise<void> | void;
  onExportObsidianZip?: () => void;
}

/**
 * Render snippet with amber highlight around matched query terms without dangerouslySetInnerHTML.
 */
function renderHighlightedSnippet(text: string, query: string) {
  const cleanQuery = normalizeVietnameseText(query.trim());
  if (!cleanQuery || !text) return text;

  const tokens = cleanQuery.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return text;

  // Build char-level normalized mapping so slicing original text preserves Vietnamese diacritics
  const normChars: string[] = [];
  const origStartIdx: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const norm = normalizeVietnameseText(ch);
    for (let k = 0; k < norm.length; k++) {
      normChars.push(norm[k]);
      origStartIdx.push(i);
    }
  }
  const normJoined = normChars.join("");

  let matchStart = -1;
  let matchEnd = -1;
  const fullIdx = normJoined.indexOf(cleanQuery);
  if (fullIdx >= 0) {
    matchStart = origStartIdx[fullIdx];
    const lastNormPos = Math.min(normJoined.length - 1, fullIdx + cleanQuery.length - 1);
    matchEnd = origStartIdx[lastNormPos] + 1;
  } else {
    for (const tok of tokens) {
      const idx = normJoined.indexOf(tok);
      if (idx >= 0) {
        matchStart = origStartIdx[idx];
        const lastNormPos = Math.min(normJoined.length - 1, idx + tok.length - 1);
        matchEnd = origStartIdx[lastNormPos] + 1;
        break;
      }
    }
  }

  if (matchStart < 0 || matchEnd <= matchStart) return text;

  return (
    <>
      {text.slice(0, matchStart)}
      <mark className="bg-amber-300/60 dark:bg-amber-500/35 text-foreground px-0.5 rounded">
        {text.slice(matchStart, matchEnd)}
      </mark>
      {text.slice(matchEnd)}
    </>
  );
}

export function NotesFeedList({
  notes,
  notebooks,
  activeNoteId,
  searchTerm,
  onSearchChange,
  searchSnippetsById,
  sortBy,
  onSortChange,
  onSelectNote,
  onNewNoteFromTemplate,
  onQuickCapture,
  onImportMarkdownFile,
  onExportObsidianZip,
}: NotesFeedListProps) {
  const [quickCaptureText, setQuickCaptureText] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null);

  const notebookMap = useMemo(() => {
    const m = new Map<string, NotebookWithNotesCount>();
    for (const nb of notebooks) m.set(nb.id, nb);
    return m;
  }, [notebooks]);

  const handleQuickCaptureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickCaptureText.trim();
    if (!clean) return;
    setQuickCaptureText("");
    await onQuickCapture(clean);
  };

  const sortLabel =
    sortBy === "title" ? "A → Z" : sortBy === "words" ? "Độ dài" : "Mới sửa";

  return (
    <div className="w-full md:w-64 xl:w-64 2xl:w-72 flex flex-col border-r bg-background/95 h-full shrink-0 overflow-hidden">
      {/* Top Controls: Search + Create/Templates + Quick Capture */}
      <div className="p-3 border-b space-y-2 shrink-0 bg-card/30">
        {/* Search + New Note Split Action */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Tìm không dấu, #tag..."
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              className="pl-8 pr-7 h-8 text-xs bg-muted/40"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Xóa từ khóa tìm kiếm"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="h-8 px-2.5 text-xs gap-1 shrink-0">
                <Plus className="h-3.5 w-3.5" />
                <span>Mới</span>
                <ChevronDown className="h-3 w-3 opacity-75" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                Chọn mẫu ghi chú (0 AI)
              </DropdownMenuLabel>
              {NOTE_TEMPLATES.map((tpl) => (
                <DropdownMenuItem
                  key={tpl.id}
                  onClick={() => onNewNoteFromTemplate(tpl.id)}
                  className="flex items-start gap-2 py-2 cursor-pointer"
                >
                  <span className="text-sm leading-none mt-0.5">{tpl.icon}</span>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground">{tpl.name}</div>
                    <div className="text-[10px] text-muted-foreground line-clamp-1">
                      {tpl.description}
                    </div>
                  </div>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => importInputRef.current?.click()}
                className="flex items-center gap-2 cursor-pointer text-xs"
              >
                <Upload className="h-3.5 w-3.5 text-primary" />
                <span>Nhập Markdown / Obsidian (.md)</span>
              </DropdownMenuItem>
              {onExportObsidianZip && (
                <DropdownMenuItem
                  onClick={onExportObsidianZip}
                  className="flex items-center gap-2 cursor-pointer text-xs"
                >
                  <FileText className="h-3.5 w-3.5 text-violet-500" />
                  <span>Xuất gói Obsidian (.zip)</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <input
            ref={importInputRef}
            type="file"
            multiple
            accept=".md,.markdown,.txt"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              if (files.length > 0) onImportMarkdownFile(files);
              e.currentTarget.value = "";
            }}
          />
        </div>

        {/* 1-line Quick Capture */}
        <form onSubmit={handleQuickCaptureSubmit} className="relative">
          <Zap className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-amber-500" />
          <Input
            placeholder="Ghi nhanh ý tưởng... (Enter để lưu)"
            value={quickCaptureText}
            onChange={(e) => setQuickCaptureText(e.target.value)}
            className="pl-8 pr-12 h-7 text-[11px] bg-amber-500/5 border-amber-500/20 focus-visible:ring-amber-500/30"
          />
          {quickCaptureText.trim() && (
            <button
              type="submit"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-semibold hover:bg-amber-600"
            >
              Lưu
            </button>
          )}
        </form>

        {/* Count & Sort Row */}
        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-0.5">
          <span>
            {notes.length} ghi chú
            {searchTerm.trim() ? ` khớp "${searchTerm.trim()}"` : ""}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground transition-colors font-medium"
              >
                <ArrowUpDown className="h-3 w-3" />
                <span>{sortLabel}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36">
              <DropdownMenuItem onClick={() => onSortChange("updated")} className="text-xs">
                Mới cập nhật
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("title")} className="text-xs">
                Tên A → Z
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("words")} className="text-xs">
                Nhiều chữ nhất
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Scrollable Note Cards */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {notes.length === 0 ? (
          <div className="text-center py-12 px-4 text-muted-foreground space-y-2">
            <FileText className="mx-auto h-7 w-7 opacity-40" />
            <p className="text-xs font-medium">Không tìm thấy ghi chú nào.</p>
            <p className="text-[11px] opacity-75">
              Thử đổi bộ lọc hoặc bấm &ldquo;Mới&rdquo; để tạo trang ghi chép.
            </p>
          </div>
        ) : (
          notes.map((note) => {
            const isActive = activeNoteId === note.id;
            const date = parseISO(note.updated_at);
            const nb = note.notebook_id ? notebookMap.get(note.notebook_id) : null;
            const matchInfo = searchSnippetsById[note.id];
            const displaySnippet =
              matchInfo?.snippet || note.excerpt || note.content.slice(0, 100) || "Trang trắng";
            const outgoingCount = extractOutgoingWikiLinks(note.content).length;

            return (
              <button
                key={note.id}
                type="button"
                onClick={() => onSelectNote(note.id)}
                className={`w-full text-left p-2.5 rounded-xl transition-all border relative overflow-hidden ${
                  isActive
                    ? "bg-primary/10 border-primary/35 shadow-xs"
                    : "border-border/40 bg-card/40 hover:bg-muted/50"
                }`}
              >
                {/* Notebook Color Left Bar */}
                <span
                  className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r"
                  style={{ backgroundColor: nb?.color || "#6366f1" }}
                />

                <div className="pl-1.5 space-y-1">
                  <div className="flex items-start justify-between gap-1.5">
                    <h4 className="font-semibold text-xs text-foreground line-clamp-1 flex-1">
                      {searchTerm.trim()
                        ? renderHighlightedSnippet(
                            note.title || "Ghi chú không tiêu đề",
                            searchTerm
                          )
                        : note.title || "Ghi chú không tiêu đề"}
                    </h4>
                    {note.is_pinned && (
                      <Pin className="h-3 w-3 text-rose-500 fill-rose-500 shrink-0 mt-0.5" />
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                    {searchTerm.trim()
                      ? renderHighlightedSnippet(displaySnippet, searchTerm)
                      : displaySnippet}
                  </p>

                  <div className="flex items-center justify-between gap-1 pt-0.5 text-[10px] text-muted-foreground/85">
                    <div className="flex items-center gap-1.5 truncate">
                      <span>{isValid(date) ? format(date, "dd/MM") : "—"}</span>
                      {note.note_type === "daily_journal" && (
                        <span className="px-1 py-0.2 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 font-medium">
                          Daily
                        </span>
                      )}
                      {note.note_type === "web_clip" && (
                        <span className="px-1 py-0.2 rounded bg-teal-500/10 text-teal-600 dark:text-teal-400 font-medium">
                          Clip
                        </span>
                      )}
                      {note.note_type === "meeting_note" && (
                        <span className="px-1 py-0.2 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-medium">
                          Họp
                        </span>
                      )}
                      {outgoingCount > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5 text-indigo-500"
                          title={`${outgoingCount} wiki-links`}
                        >
                          <Link2 className="h-2.5 w-2.5" />
                          {outgoingCount}
                        </span>
                      )}
                      {note.attached_drive_file_ids.length > 0 && (
                        <Cloud className="h-3 w-3 text-teal-600 inline" />
                      )}
                    </div>

                    {note.tags.length > 0 && (
                      <span className="bg-muted px-1.5 py-0.2 rounded truncate max-w-[85px]">
                        #{note.tags[0]}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
