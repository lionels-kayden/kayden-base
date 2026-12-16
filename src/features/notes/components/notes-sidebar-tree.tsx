"use client";

import { useState } from "react";
import {
  NoteWithDetails,
  NotebookWithNotesCount,
  NoteType,
} from "@/types/database.types";
import { CreateNotebookInput } from "../schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  BookOpen,
  Plus,
  Search,
  Pin,
  Calendar,
  Globe,
  Tag,
  Folder,
  Hash,
  Sparkles,
  Bot,
  FileText,
  Clock,
  MoreVertical,
  Pencil,
  Trash2,
  FolderPlus,
  Cloud,
} from "lucide-react";
import { format, isValid, parseISO } from "date-fns";
import { vi } from "date-fns/locale";

interface NotesSidebarTreeProps {
  notes: NoteWithDetails[];
  allNotes?: NoteWithDetails[];
  notebooks: NotebookWithNotesCount[];
  activeNoteId: string | null;
  onSelectNote: (noteId: string) => void;
  onNewNote: () => void;
  onOpenDailyJournal: () => void;
  onOpenWebClipper: () => void;
  onOpenRagDrawer: () => void;
  onSaveNotebook: (data: CreateNotebookInput, id?: string) => Promise<void>;
  onDeleteNotebook: (id: string) => Promise<void>;

  // Filters
  selectedNotebookId: string | null;
  onSelectNotebook: (id: string | null) => void;
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  selectedNoteType: string | null;
  onSelectNoteType: (type: string | null) => void;
  onlyPinned: boolean;
  onTogglePinned: () => void;
  searchTerm: string;
  onSearchChange: (val: string) => void;
  allTagsWithCounts: { tag: string; count: number }[];
}

export function NotesSidebarTree({
  notes,
  allNotes,
  notebooks,
  activeNoteId,
  onSelectNote,
  onNewNote,
  onOpenDailyJournal,
  onOpenWebClipper,
  onOpenRagDrawer,
  onSaveNotebook,
  onDeleteNotebook,
  selectedNotebookId,
  onSelectNotebook,
  selectedTag,
  onSelectTag,
  selectedNoteType,
  onSelectNoteType,
  onlyPinned,
  onTogglePinned,
  searchTerm,
  onSearchChange,
  allTagsWithCounts,
}: NotesSidebarTreeProps) {
  const [notebookModalOpen, setNotebookModalOpen] = useState(false);
  const [nbName, setNbName] = useState("");
  const [nbIcon, setNbIcon] = useState("📚");
  const [nbColor, setNbColor] = useState("#6366f1");
  const badgeSource = allNotes ?? notes;

  const handleCreateNotebook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nbName.trim()) return;
    await onSaveNotebook({
      name: nbName.trim(),
      icon: nbIcon || "📚",
      color: nbColor || "#6366f1",
      is_default: false,
    });
    setNbName("");
    setNotebookModalOpen(false);
  };

  return (
    <div className="w-full md:w-80 lg:w-96 flex flex-col border-r bg-card/60 backdrop-blur-sm h-full shrink-0 overflow-hidden">
      {/* Top Action Header */}
      <div className="p-3.5 border-b space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="h-7 w-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center font-bold text-sm">
              🧠
            </div>
            <span className="font-bold text-sm text-foreground">Second Brain</span>
          </div>

          <div className="flex items-center space-x-1">
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 text-primary hover:bg-primary/10 border-primary/20"
              onClick={onOpenRagDrawer}
              title="AI Knowledge Base (pgvector RAG)"
              aria-label="Mở trợ lý AI Knowledge Base"
            >
              <Bot className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-7 w-7 text-teal-600 hover:bg-teal-500/10 border-teal-500/20"
              onClick={onOpenWebClipper}
              title="Lưu trang web với AI Web Clipper"
              aria-label="Mở AI Web Clipper"
            >
              <Globe className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              className="h-7 text-xs px-2.5 space-x-1"
              onClick={onNewNote}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Ghi chú</span>
            </Button>
          </div>
        </div>

        {/* Quick Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Tìm kiếm tiêu đề, nội dung, #tag..."
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-8 h-8 text-xs bg-muted/40"
          />
        </div>
      </div>

      {/* Navigation Sections */}
      <div className="flex-1 overflow-y-auto divide-y divide-border/50 text-xs">
        {/* Quick Section: All, Daily, Web Clips, Pinned */}
        <div className="p-2.5 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              onSelectNotebook(null);
              onSelectTag(null);
              onSelectNoteType(null);
              if (onlyPinned) onTogglePinned();
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              !selectedNotebookId && !selectedTag && !selectedNoteType && !onlyPinned
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center space-x-2">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Tất cả ghi chú</span>
            </span>
            <span className="text-[11px] opacity-75">{badgeSource.length}</span>
          </button>

          <button
            type="button"
            onClick={onOpenDailyJournal}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              selectedNoteType === "daily_journal"
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center space-x-2">
              <Calendar className="h-3.5 w-3.5 text-amber-500" />
              <span>Nhật ký hàng ngày (Daily)</span>
            </span>
            <span className="text-[11px] opacity-75">
              {badgeSource.filter((n) => n.note_type === "daily_journal").length}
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
            <span className="flex items-center space-x-2">
              <Globe className="h-3.5 w-3.5 text-teal-500" />
              <span>Bài viết đã lưu (Web Clips)</span>
            </span>
            <span className="text-[11px] opacity-75">
              {badgeSource.filter((n) => n.note_type === "web_clip").length}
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
            <span className="flex items-center space-x-2">
              <Pin className="h-3.5 w-3.5 text-rose-500 fill-rose-500" />
              <span>Đã ghim quan trọng</span>
            </span>
            <span className="text-[11px] opacity-75">
              {badgeSource.filter((n) => n.is_pinned).length}
            </span>
          </button>
        </div>

        {/* Notebooks (Folders) Tree */}
        <div className="p-2.5 space-y-1">
          <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            <span>Sổ tay / Thư mục</span>
            <button
              type="button"
              onClick={() => setNotebookModalOpen(true)}
              className="hover:text-primary transition-colors flex items-center space-x-1"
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
                    className="flex-1 min-w-0 flex items-center justify-between px-2.5 py-1.5 text-left"
                  >
                    <span className="flex items-center space-x-2 truncate">
                      <span>{nb.icon || "📁"}</span>
                      <span className="truncate">{nb.name}</span>
                    </span>
                    <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded-full shrink-0 ml-1">
                      {nb.notes_count}
                    </span>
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
                      className="p-1.5 mr-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Tags Cloud */}
        {allTagsWithCounts.length > 0 && (
          <div className="p-2.5 space-y-1.5">
            <div className="px-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
              <span>Nhãn phân loại (#Tags)</span>
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className="text-primary hover:underline text-[10px]"
                >
                  Bỏ lọc
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1 px-1">
              {allTagsWithCounts.slice(0, 15).map(({ tag, count }) => {
                const isSelected = selectedTag?.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onSelectTag(isSelected ? null : tag)}
                    className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-all ${
                      isSelected
                        ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                        : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground border border-border/40"
                    }`}
                  >
                    <Hash className="h-3 w-3 opacity-60" />
                    <span>{tag}</span>
                    <span className="opacity-60 text-[10px]">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Notes Items List */}
        <div className="p-2 space-y-1">
          <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            <span>Danh sách ({notes.length})</span>
          </div>

          {notes.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground space-y-1">
              <FileText className="mx-auto h-6 w-6 opacity-40" />
              <p className="text-xs">Không có ghi chú nào khớp.</p>
            </div>
          ) : (
            notes.map((note) => {
              const isActive = activeNoteId === note.id;
              const date = parseISO(note.updated_at);

              return (
                <div
                  key={note.id}
                  onClick={() => onSelectNote(note.id)}
                  className={`p-2.5 rounded-xl cursor-pointer transition-all border ${
                    isActive
                      ? "bg-primary/10 border-primary/30 shadow-xs"
                      : "border-transparent hover:bg-muted/50 text-foreground"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <h4 className="font-semibold text-xs text-foreground truncate flex-1">
                      {note.title || "Ghi chú không tiêu đề"}
                    </h4>
                    {note.is_pinned && (
                      <Pin className="h-3 w-3 text-rose-500 fill-rose-500 shrink-0 mt-0.5" />
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                    {note.excerpt || note.content.slice(0, 80) || "Trang trắng"}
                  </p>

                  <div className="flex items-center justify-between gap-1 mt-2 text-[10px] text-muted-foreground/80">
                    <div className="flex items-center space-x-1.5 truncate">
                      <span>{isValid(date) ? format(date, "dd/MM") : "—"}</span>
                      {note.note_type === "daily_journal" && (
                        <span className="text-amber-500 font-medium">Daily</span>
                      )}
                      {note.note_type === "web_clip" && (
                        <span className="text-teal-500 font-medium">Clip</span>
                      )}
                      {note.attached_drive_file_ids.length > 0 && (
                        <Cloud className="h-3 w-3 text-teal-600 inline" />
                      )}
                    </div>

                    {note.tags.length > 0 && (
                      <span className="bg-muted px-1.5 py-0.2 rounded truncate max-w-[80px]">
                        #{note.tags[0]}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Create Notebook Modal */}
      <Dialog open={notebookModalOpen} onOpenChange={setNotebookModalOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <form onSubmit={handleCreateNotebook}>
            <DialogHeader>
              <DialogTitle>Tạo sổ tay mới</DialogTitle>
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
                onClick={() => setNotebookModalOpen(false)}
              >
                Hủy
              </Button>
              <Button type="submit" size="sm">
                Tạo sổ tay
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

