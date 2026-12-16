"use client";

import { useState, useEffect, useMemo } from "react";
import {
  NoteWithDetails,
  NotebookWithNotesCount,
} from "@/types/database.types";
import { CreateNotebookInput } from "../schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  BookOpen,
  Calendar,
  Globe,
  Pin,
  Hash,
  Bot,
  Plus,
  Trash2,
  Users,
  Network,
  FileText,
  Sparkles,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Pencil,
  Archive,
} from "lucide-react";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  getDay,
  addMonths,
  subMonths,
} from "date-fns";
import { vi } from "date-fns/locale";

export type SecondBrainWorkspaceView = "studio" | "graph";

interface NotesNavigationRailProps {
  allNotes: NoteWithDetails[];
  notebooks: NotebookWithNotesCount[];
  allTagsWithCounts: { tag: string; count: number }[];
  journalDatesSet: Set<string>;
  resurfaceCandidate: NoteWithDetails | null;
  onShuffleResurface: () => void;
  onSelectNote: (noteId: string) => void;

  workspaceView: SecondBrainWorkspaceView;
  onChangeWorkspaceView: (view: SecondBrainWorkspaceView) => void;

  selectedNotebookId: string | null;
  onSelectNotebook: (id: string | null) => void;
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  selectedNoteType: string | null;
  onSelectNoteType: (type: string | null) => void;
  onlyPinned: boolean;
  onTogglePinned: () => void;
  showArchived?: boolean;
  onToggleArchived?: () => void;

  onOpenDailyJournal: (dateStr?: string) => void;
  onOpenWebClipper: () => void;
  onOpenRagDrawer: () => void;
  onSaveNotebook: (data: CreateNotebookInput, id?: string) => Promise<void>;
  onDeleteNotebook: (id: string) => Promise<void>;
}

export function NotesNavigationRail({
  allNotes,
  notebooks,
  allTagsWithCounts,
  journalDatesSet,
  resurfaceCandidate,
  onShuffleResurface,
  onSelectNote,
  workspaceView,
  onChangeWorkspaceView,
  selectedNotebookId,
  onSelectNotebook,
  selectedTag,
  onSelectTag,
  selectedNoteType,
  onSelectNoteType,
  onlyPinned,
  onTogglePinned,
  showArchived = false,
  onToggleArchived,
  onOpenDailyJournal,
  onOpenWebClipper,
  onOpenRagDrawer,
  onSaveNotebook,
  onDeleteNotebook,
}: NotesNavigationRailProps) {
  const [notebookModalOpen, setNotebookModalOpen] = useState(false);
  const [editingNotebookId, setEditingNotebookId] = useState<string | null>(null);
  const [nbName, setNbName] = useState("");
  const [nbIcon, setNbIcon] = useState("📚");
  const [nbColor, setNbColor] = useState("#6366f1");

  // Deterministic initial month for SSR hydration, then sync to client date on mount
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date(2026, 10, 1));
  const [todayDateStr, setTodayDateStr] = useState("2026-11-25");
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    const now = new Date();
    setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setTodayDateStr(format(now, "yyyy-MM-dd"));
  }, []);

  const activeNotesCount = useMemo(
    () => allNotes.filter((n) => !n.is_archived).length,
    [allNotes]
  );

  const monthDays = useMemo(() => {
    const start = startOfMonth(calendarMonth);
    const end = endOfMonth(calendarMonth);
    const days = eachDayOfInterval({ start, end });
    // Monday-first leading blanks (Mon=0 ... Sun=6)
    const jsDay = getDay(start);
    const leadingBlanks = jsDay === 0 ? 6 : jsDay - 1;
    return { days, leadingBlanks };
  }, [calendarMonth]);

  const archivedNotesCount = useMemo(
    () => allNotes.filter((n) => n.is_archived).length,
    [allNotes]
  );

  const openCreateNotebookModal = () => {
    setEditingNotebookId(null);
    setNbName("");
    setNbIcon("📚");
    setNbColor("#6366f1");
    setNotebookModalOpen(true);
  };

  const openEditNotebookModal = (nb: NotebookWithNotesCount) => {
    setEditingNotebookId(nb.id);
    setNbName(nb.name);
    setNbIcon(nb.icon || "📁");
    setNbColor(nb.color || "#6366f1");
    setNotebookModalOpen(true);
  };

  const handleSaveNotebookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbName.trim()) return;
    const existing = editingNotebookId
      ? notebooks.find((nb) => nb.id === editingNotebookId)
      : undefined;
    await onSaveNotebook(
      {
        name: nbName.trim(),
        icon: nbIcon || "📚",
        color: nbColor || "#6366f1",
        is_default: existing?.is_default ?? false,
      },
      editingNotebookId ?? undefined
    );
    setEditingNotebookId(null);
    setNbName("");
    setNotebookModalOpen(false);
  };

  const resetAllFilters = () => {
    onSelectNotebook(null);
    onSelectTag(null);
    onSelectNoteType(null);
    if (onlyPinned) onTogglePinned();
    if (showArchived && onToggleArchived) onToggleArchived();
  };

  const isAllActive =
    !selectedNotebookId && !selectedTag && !selectedNoteType && !onlyPinned && !showArchived;

  return (
    <aside className="w-full md:w-52 lg:w-52 flex flex-col border-b md:border-b-0 md:border-r bg-card/70 backdrop-blur-sm md:h-full shrink-0 overflow-hidden">
      {/* Brand + Primary Tools Header */}
      <div className="p-3 border-b space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-7 w-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center font-bold text-sm shrink-0">
              🧠
            </div>
            <span className="font-bold text-sm text-foreground truncate">Second Brain</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 text-primary hover:bg-primary/10 border-primary/20"
              onClick={onOpenRagDrawer}
              title="AI Knowledge Base (pgvector RAG)"
              aria-label="Mở trợ lý AI Knowledge Base"
            >
              <Bot className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 text-teal-600 hover:bg-teal-500/10 border-teal-500/20"
              onClick={onOpenWebClipper}
              title="Lưu trang web (Quick / AI Web Clipper)"
              aria-label="Mở Web Clipper"
            >
              <Globe className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 md:hidden"
              onClick={() => setMobileExpanded((prev) => !prev)}
              aria-label="Mở bộ lọc & sổ tay"
              title="Bộ lọc & Sổ tay"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Workspace View Switcher (Studio vs Knowledge Graph) */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-muted/70 border text-[11px]">
          <button
            type="button"
            onClick={() => onChangeWorkspaceView("studio")}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-medium transition-all ${
              workspaceView === "studio"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-3.5 w-3.5 text-primary" />
            <span>Trình viết</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeWorkspaceView("graph")}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-medium transition-all ${
              workspaceView === "graph"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Network className="h-3.5 w-3.5 text-violet-500" />
            <span>Bản đồ tri thức</span>
          </button>
        </div>
      </div>

      {/* Scrollable Sections (collapsible on mobile, always visible on desktop) */}
      <div
        className={`${
          mobileExpanded ? "flex max-h-80" : "hidden"
        } md:flex flex-col flex-1 overflow-y-auto divide-y divide-border/50 text-xs`}
      >
        {/* Quick Views */}
        <div className="p-2.5 space-y-0.5">
          <button
            type="button"
            onClick={resetAllFilters}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              isAllActive
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Tất cả ghi chú</span>
            </span>
            <span className="text-[11px] opacity-80">{activeNotesCount}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenDailyJournal()}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              selectedNoteType === "daily_journal"
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <Calendar className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              <span className="truncate">Nhật ký Daily</span>
            </span>
            <span className="text-[11px] opacity-80">
              {allNotes.filter((n) => !n.is_archived && n.note_type === "daily_journal").length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectNoteType(selectedNoteType === "web_clip" ? null : "web_clip");
              onSelectNotebook(null);
              onSelectTag(null);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              selectedNoteType === "web_clip"
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <Globe className="h-3.5 w-3.5 text-teal-500 shrink-0" />
              <span className="truncate">Web Clips</span>
            </span>
            <span className="text-[11px] opacity-80">
              {allNotes.filter((n) => !n.is_archived && n.note_type === "web_clip").length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectNoteType(selectedNoteType === "meeting_note" ? null : "meeting_note");
              onSelectNotebook(null);
              onSelectTag(null);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              selectedNoteType === "meeting_note"
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <Users className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
              <span className="truncate">Biên bản họp</span>
            </span>
            <span className="text-[11px] opacity-80">
              {allNotes.filter((n) => !n.is_archived && n.note_type === "meeting_note").length}
            </span>
          </button>

          <button
            type="button"
            onClick={onTogglePinned}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              onlyPinned
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center gap-2 truncate">
              <Pin className="h-3.5 w-3.5 text-rose-500 fill-rose-500 shrink-0" />
              <span className="truncate">Đã ghim</span>
            </span>
            <span className="text-[11px] opacity-80">
              {allNotes.filter((n) => !n.is_archived && n.is_pinned).length}
            </span>
          </button>

          {onToggleArchived && (
            <button
              type="button"
              onClick={onToggleArchived}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                showArchived
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <Archive className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span className="truncate">Đã lưu trữ</span>
              </span>
              <span className="text-[11px] opacity-80">{archivedNotesCount}</span>
            </button>
          )}
        </div>

        {/* Daily Journal Mini Calendar */}
        <div className="p-2.5 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Lịch Nhật ký • {format(calendarMonth, "MM/yyyy", { locale: vi })}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setCalendarMonth((m) => subMonths(m, 1))}
                className="p-0.5 rounded hover:bg-muted text-muted-foreground"
                aria-label="Tháng trước"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCalendarMonth((m) => addMonths(m, 1))}
                className="p-0.5 rounded hover:bg-muted text-muted-foreground"
                aria-label="Tháng sau"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center text-[10px]">
            {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => (
              <div key={d} className="text-muted-foreground/70 font-medium py-0.5">
                {d}
              </div>
            ))}
            {Array.from({ length: monthDays.leadingBlanks }).map((_, i) => (
              <div key={`blank-${i}`} />
            ))}
            {monthDays.days.map((day) => {
              const iso = format(day, "yyyy-MM-dd");
              const hasJournal = journalDatesSet.has(iso);
              const isToday = iso === todayDateStr;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => onOpenDailyJournal(iso)}
                  title={hasJournal ? `Mở nhật ký ${format(day, "dd/MM/yyyy")}` : `Tạo nhật ký ${format(day, "dd/MM/yyyy")}`}
                  className={`relative h-6 rounded flex flex-col items-center justify-center transition-colors ${
                    isToday
                      ? "bg-primary text-primary-foreground font-bold"
                      : hasJournal
                      ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold hover:bg-amber-500/25"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <span>{day.getDate()}</span>
                  {hasJournal && !isToday && (
                    <span className="h-1 w-1 rounded-full bg-amber-500 -mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Notebooks (Folders) Tree */}
        <div className="p-2.5 space-y-1">
          <div className="flex items-center justify-between px-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            <span>Sổ tay / Thư mục</span>
            <button
              type="button"
              onClick={openCreateNotebookModal}
              className="hover:text-primary transition-colors flex items-center"
              title="Thêm sổ tay mới"
              aria-label="Thêm sổ tay mới"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-0.5">
            {notebooks.map((nb) => {
              const isActive = selectedNotebookId === nb.id;
              return (
                <div
                  key={nb.id}
                  className={`w-full flex items-center justify-between gap-1 rounded-lg font-medium transition-colors group ${
                    isActive
                      ? "bg-primary/15 text-primary font-semibold border border-primary/20"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectNotebook(isActive ? null : nb.id);
                      onSelectTag(null);
                      onSelectNoteType(null);
                    }}
                    className="flex-1 min-w-0 flex items-center justify-between px-2 py-1.5 text-left"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: nb.color || "#6366f1" }}
                      />
                      <span className="shrink-0">{nb.icon || "📁"}</span>
                      <span className="truncate">{nb.name}</span>
                    </span>
                    <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded-full shrink-0 ml-1">
                      {nb.notes_count}
                    </span>
                  </button>
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      aria-label="Sửa sổ tay"
                      title="Đổi tên / biểu tượng / màu sổ tay"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditNotebookModal(nb);
                      }}
                      className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    {!nb.is_default && (
                      <button
                        type="button"
                        aria-label="Xóa sổ tay"
                        title="Xóa sổ tay"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteNotebook(nb.id);
                        }}
                        className="p-1 mr-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tags Cloud */}
        {allTagsWithCounts.length > 0 && (
          <div className="p-2.5 space-y-1.5">
            <div className="px-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
              <span>Nhãn (#Tags)</span>
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className="text-primary hover:underline text-[10px] normal-case"
                >
                  Bỏ lọc
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1 px-0.5">
              {allTagsWithCounts.slice(0, 14).map(({ tag, count }) => {
                const isSelected = selectedTag?.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onSelectTag(isSelected ? null : tag)}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-all ${
                      isSelected
                        ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground border border-border/40"
                    }`}
                  >
                    <Hash className="h-2.5 w-2.5 opacity-60" />
                    <span>{tag}</span>
                    <span className="opacity-60 text-[10px]">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Resurface Older Note Card ("Nhắc lại tri thức") */}
        {resurfaceCandidate && (
          <div className="p-2.5 mt-auto">
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  <Sparkles className="h-3 w-3" />
                  <span>Nhắc lại tri thức</span>
                </span>
                <button
                  type="button"
                  onClick={onShuffleResurface}
                  className="p-1 rounded hover:bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  title="Gợi ý ghi chú khác"
                  aria-label="Gợi ý ghi chú khác"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onChangeWorkspaceView("studio");
                  onSelectNote(resurfaceCandidate.id);
                }}
                className="w-full text-left group"
              >
                <p className="font-semibold text-[11px] text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                  {resurfaceCandidate.title}
                </p>
                <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">
                  {resurfaceCandidate.excerpt || "Mở lại để ôn tập và liên kết ý tưởng."}
                </p>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Notebook Modal */}
      <Dialog
        open={notebookModalOpen}
        onOpenChange={(open) => {
          setNotebookModalOpen(open);
          if (!open) setEditingNotebookId(null);
        }}
      >
        <DialogContent className="sm:max-w-[400px]">
          <form onSubmit={handleSaveNotebookSubmit}>
            <DialogHeader>
              <DialogTitle>
                {editingNotebookId ? "Chỉnh sửa sổ tay" : "Tạo sổ tay mới"}
              </DialogTitle>
              <DialogDescription>
                Tổ chức tri thức và phân chia các chủ đề nghiên cứu Second Brain.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3 py-3 text-xs">
              <div className="space-y-1">
                <Label>Tên sổ tay</Label>
                <Input
                  placeholder="VD: Nghiên cứu AI, Kế hoạch 2026..."
                  value={nbName}
                  onChange={(e) => setNbName(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label>Biểu tượng (Icon)</Label>
                  <Input
                    placeholder="📚"
                    value={nbIcon}
                    onChange={(e) => setNbIcon(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label>Màu chủ đạo</Label>
                  <div className="flex items-center space-x-2 pt-1">
                    <input
                      type="color"
                      value={nbColor}
                      onChange={(e) => setNbColor(e.target.value)}
                      className="h-8 w-10 p-0 border rounded cursor-pointer"
                    />
                    <span className="font-mono text-xs">{nbColor}</span>
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setNotebookModalOpen(false);
                  setEditingNotebookId(null);
                }}
              >
                Hủy
              </Button>
              <Button type="submit" size="sm">
                {editingNotebookId ? "Lưu thay đổi" : "Tạo sổ tay"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
