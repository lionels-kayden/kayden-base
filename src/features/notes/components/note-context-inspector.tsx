"use client";

import { useState, useMemo, useRef } from "react";
import {
  NoteWithDetails,
  NotebookWithNotesCount,
  NoteAttachment,
  Project,
  KanbanCard,
  CRMContact,
} from "@/types/database.types";
import { CreateAttachmentInput } from "../schemas";
import {
  OutlineHeading,
  extractMarkdownOutline,
  extractOutgoingWikiLinks,
  computeRelatedNotes,
  getSafeHttpUrl,
} from "../utils/second-brain-utils";
import { uploadWorkspaceFileToDriveAction } from "@/features/integrations/drive-upload-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ListTree,
  Link2,
  Cloud,
  FolderGit2,
  Users,
  CheckSquare,
  ArrowUpRight,
  Plus,
  Paperclip,
  Trash2,
  ExternalLink,
  Upload,
  Loader2,
  Sparkles,
  X,
  BookOpen,
  ListChecks,
} from "lucide-react";
import { toast } from "sonner";

export type InspectorTab = "outline" | "links" | "drive";

interface NoteContextInspectorProps {
  note: NoteWithDetails;
  liveTitle: string;
  liveContent: string;
  allNotes: NoteWithDetails[];
  notebooks: NotebookWithNotesCount[];
  projects: Pick<Project, "id" | "name" | "color">[];
  cards: Pick<KanbanCard, "id" | "title">[];
  contacts: Pick<CRMContact, "id" | "full_name">[];

  notebookId: string;
  onChangeNotebookId: (val: string) => void;
  projectId: string;
  onChangeProjectId: (val: string) => void;
  linkedCardId: string;
  onChangeLinkedCardId: (val: string) => void;
  linkedContactId: string;
  onChangeLinkedContactId: (val: string) => void;

  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onClose?: () => void;

  onJumpToHeading: (heading: OutlineHeading) => void;
  onSelectNote: (noteId: string) => void;
  onCreateWikiLinkedNote: (title: string) => void;
  onConvertChecklistToTask?: (taskTitle: string, projectId?: string | null) => Promise<void>;
  onAddAttachment: (input: CreateAttachmentInput) => Promise<boolean | void>;
  onRequestDeleteAttachment: (attachment: NoteAttachment) => void;
}

export function NoteContextInspector({
  note,
  liveTitle,
  liveContent,
  allNotes,
  notebooks,
  projects,
  cards,
  contacts,
  notebookId,
  onChangeNotebookId,
  projectId,
  onChangeProjectId,
  linkedCardId,
  onChangeLinkedCardId,
  linkedContactId,
  onChangeLinkedContactId,
  activeTab,
  onChangeTab,
  onClose,
  onJumpToHeading,
  onSelectNote,
  onCreateWikiLinkedNote,
  onConvertChecklistToTask,
  onAddAttachment,
  onRequestDeleteAttachment,
}: NoteContextInspectorProps) {
  const [pushingChecklistIdx, setPushingChecklistIdx] = useState<number | null>(null);
  const [attachFileName, setAttachFileName] = useState("");
  const [attachFileUrl, setAttachFileUrl] = useState("");
  const [attachDriveId, setAttachDriveId] = useState("");
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const outline = useMemo(() => extractMarkdownOutline(liveContent), [liveContent]);

  const uncheckedChecklistItems = useMemo(() => {
    const items: string[] = [];
    for (const line of liveContent.split(/\r?\n/)) {
      const m = line.match(/^\s*-\s*\[\s\]\s+(.+)$/);
      if (m && m[1]?.trim()) items.push(m[1].trim());
    }
    return items;
  }, [liveContent]);

  const noteTitleMap = useMemo(() => {
    const map = new Map<string, NoteWithDetails>();
    for (const n of allNotes) {
      if (n.title.trim()) map.set(n.title.trim().toLowerCase(), n);
    }
    return map;
  }, [allNotes]);

  const outgoingLinks = useMemo(() => {
    return extractOutgoingWikiLinks(liveContent).map((rawTitle) => {
      const target = noteTitleMap.get(rawTitle.trim().toLowerCase()) || null;
      return { rawTitle, target };
    });
  }, [liveContent, noteTitleMap]);

  const backlinks = useMemo(() => {
    const needleTitle = (liveTitle || note.title).trim().toLowerCase();
    if (!needleTitle) return [];
    const needle = `[[${needleTitle}]]`;
    return allNotes.filter(
      (n) => n.id !== note.id && !n.is_archived && n.content.toLowerCase().includes(needle)
    );
  }, [allNotes, note.id, note.title, liveTitle]);

  const relatedNotes = useMemo(
    () => computeRelatedNotes(note, allNotes, 4),
    [note, allNotes]
  );

  const handleDirectFileUpload = async (file: File | null | undefined) => {
    if (!file) return;
    if (note.id.startsWith("draft-")) {
      toast.warning("Hãy lưu ghi chú trước khi đính kèm tệp lên Google Drive");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Tệp vượt quá giới hạn tối đa 5MB.");
      return;
    }
    setIsUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folderCategory", "second_brain_notes");
      const uploaded = await uploadWorkspaceFileToDriveAction(fd);
      if (!uploaded.success || !uploaded.fileUrl || !uploaded.fileName) {
        toast.error(uploaded.error || "Không thể tải tệp lên Google Drive.");
        return;
      }

      const ok = await onAddAttachment({
        note_id: note.id,
        file_name: uploaded.fileName,
        file_type: uploaded.fileType || file.type || "application/octet-stream",
        file_size: uploaded.fileSize || file.size,
        drive_file_id: uploaded.driveFileId || null,
        file_url: uploaded.fileUrl,
      });

      if (ok !== false) {
        toast.success(
          uploaded.isMock
            ? `Đã đính kèm "${uploaded.fileName}" (Drive mô phỏng)!`
            : `Đã tải "${uploaded.fileName}" lên Google Drive!`
        );
      }
    } catch {
      toast.error("Lỗi khi tải tệp đính kèm.");
    } finally {
      setIsUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleManualAttachSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachFileName.trim() || !attachFileUrl.trim()) return;
    if (note.id.startsWith("draft-")) {
      toast.warning("Hãy lưu ghi chú trước khi đính kèm tệp.");
      return;
    }
    const safeUrl = getSafeHttpUrl(attachFileUrl);
    if (!safeUrl) {
      toast.error("Đường dẫn tệp phải bắt đầu bằng http:// hoặc https://");
      return;
    }
    const ok = await onAddAttachment({
      note_id: note.id,
      file_name: attachFileName.trim(),
      file_type: attachFileName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png",
      file_url: safeUrl,
      drive_file_id: attachDriveId.trim() || null,
      file_size: 1024 * 1024,
    });
    if (ok !== false) {
      setAttachFileName("");
      setAttachFileUrl("");
      setAttachDriveId("");
      toast.success("Đã thêm tệp đính kèm!");
    }
  };

  return (
    <aside className="w-full sm:w-64 2xl:w-72 flex flex-col border-l bg-card/85 backdrop-blur-md h-full shrink-0 overflow-hidden">
      {/* Inspector Header + Tab Switcher */}
      <div className="p-2.5 border-b space-y-2 shrink-0">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Ngữ cảnh & Liên kết
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Đóng bảng ngữ cảnh"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-muted/70 border text-[11px]">
          <button
            type="button"
            onClick={() => onChangeTab("outline")}
            className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md font-medium transition-colors ${
              activeTab === "outline"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ListTree className="h-3 w-3" />
            <span>Mục lục</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab("links")}
            className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md font-medium transition-colors ${
              activeTab === "links"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Link2 className="h-3 w-3" />
            <span>Liên kết</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTab("drive")}
            className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md font-medium transition-colors ${
              activeTab === "drive"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Cloud className="h-3 w-3" />
            <span>Drive ({note.attachments?.length || 0})</span>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
        {activeTab === "outline" && (
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
              <span>Cấu trúc bài viết (TOC)</span>
              <span>{outline.length}</span>
            </div>

            {outline.length === 0 ? (
              <div className="rounded-xl border border-dashed p-4 text-center text-muted-foreground space-y-1">
                <ListTree className="h-5 w-5 mx-auto opacity-40" />
                <p className="text-[11px]">
                  Thêm tiêu đề <code className="bg-muted px-1 rounded">#</code>,{" "}
                  <code className="bg-muted px-1 rounded">##</code> để tự động tạo mục lục.
                </p>
              </div>
            ) : (
              <div className="space-y-0.5">
                {outline.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onJumpToHeading(item)}
                    className={`w-full text-left py-1.5 px-2 rounded-lg hover:bg-muted/70 transition-colors truncate ${
                      item.level === 1
                        ? "font-semibold text-foreground"
                        : item.level === 2
                        ? "pl-4 text-foreground/90 font-medium"
                        : "pl-7 text-muted-foreground text-[11px]"
                    }`}
                    title={item.text}
                  >
                    {item.text}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "links" && (
          <div className="space-y-4">
            {/* Properties Section */}
            <div className="space-y-2.5">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Thuộc tính & Gắn kết
              </h4>

              <div className="space-y-2">
                <div className="space-y-1">
                  <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <BookOpen className="h-3 w-3 text-primary" /> Sổ tay
                  </span>
                  <Select
                    value={notebookId || "none"}
                    onValueChange={(val) => onChangeNotebookId(val === "none" ? "" : val)}
                  >
                    <SelectTrigger className="h-7 text-xs w-full">
                      <SelectValue placeholder="Chọn sổ tay" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">-- Không xếp sổ --</SelectItem>
                      {notebooks.map((nb) => (
                        <SelectItem key={nb.id} value={nb.id}>
                          {nb.icon} {nb.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {projects.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <FolderGit2 className="h-3 w-3 text-primary" /> Dự án 4gaBoards
                    </span>
                    <Select
                      value={projectId || "none"}
                      onValueChange={(val) => onChangeProjectId(val === "none" ? "" : val)}
                    >
                      <SelectTrigger className="h-7 text-xs w-full">
                        <SelectValue placeholder="Liên kết Dự án" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Không liên kết --</SelectItem>
                        {projects.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {cards.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <CheckSquare className="h-3 w-3 text-amber-500" /> Thẻ Kanban
                    </span>
                    <Select
                      value={linkedCardId || "none"}
                      onValueChange={(val) => onChangeLinkedCardId(val === "none" ? "" : val)}
                    >
                      <SelectTrigger className="h-7 text-xs w-full">
                        <SelectValue placeholder="Liên kết Thẻ" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Không liên kết --</SelectItem>
                        {cards.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {contacts.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Users className="h-3 w-3 text-emerald-500" /> Đối tác CRM
                    </span>
                    <Select
                      value={linkedContactId || "none"}
                      onValueChange={(val) => onChangeLinkedContactId(val === "none" ? "" : val)}
                    >
                      <SelectTrigger className="h-7 text-xs w-full">
                        <SelectValue placeholder="Liên kết Đối tác" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">-- Không liên kết --</SelectItem>
                        {contacts.map((ct) => (
                          <SelectItem key={ct.id} value={ct.id}>
                            {ct.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </div>

            {/* Checklist -> Task */}
            {onConvertChecklistToTask && uncheckedChecklistItems.length > 0 && (
              <div className="space-y-2 pt-2 border-t">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <ListChecks className="h-3.5 w-3.5 text-primary" />
                  <span>Checklist → Task ({uncheckedChecklistItems.length})</span>
                </h4>
                <div className="space-y-1.5">
                  {uncheckedChecklistItems.slice(0, 6).map((itemTitle, idx) => (
                    <div
                      key={`${itemTitle}-${idx}`}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg border bg-muted/30"
                    >
                      <span className="truncate text-[11px] text-foreground/90">{itemTitle}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-1.5 text-[10px] shrink-0 gap-0.5"
                        disabled={pushingChecklistIdx === idx}
                        onClick={async () => {
                          setPushingChecklistIdx(idx);
                          try {
                            await onConvertChecklistToTask(itemTitle, projectId || null);
                          } finally {
                            setPushingChecklistIdx(null);
                          }
                        }}
                      >
                        <ArrowUpRight className="h-3 w-3 text-primary" />
                        <span>Task</span>
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Outgoing Wiki-links */}
            {outgoingLinks.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Liên kết đi ({outgoingLinks.length})
                </h4>
                <div className="space-y-1">
                  {outgoingLinks.map(({ rawTitle, target }) =>
                    target ? (
                      <button
                        key={rawTitle}
                        type="button"
                        onClick={() => onSelectNote(target.id)}
                        className="w-full flex items-center justify-between gap-1.5 p-2 rounded-lg border bg-indigo-500/5 hover:bg-indigo-500/10 border-indigo-500/20 text-left transition-colors"
                      >
                        <span className="truncate font-medium text-[11px] text-foreground">
                          [[{target.title}]]
                        </span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      </button>
                    ) : (
                      <div
                        key={rawTitle}
                        className="flex items-center justify-between gap-1.5 p-2 rounded-lg border border-dashed bg-muted/20"
                      >
                        <span className="truncate text-[11px] text-muted-foreground">
                          [[{rawTitle}]]
                        </span>
                        <button
                          type="button"
                          onClick={() => onCreateWikiLinkedNote(rawTitle)}
                          className="text-[10px] text-primary font-semibold hover:underline shrink-0 flex items-center gap-0.5"
                        >
                          <Plus className="h-3 w-3" /> Tạo
                        </button>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Backlinks */}
            <div className="space-y-1.5 pt-2 border-t">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Liên kết ngược — Backlinks ({backlinks.length})
              </h4>
              {backlinks.length === 0 ? (
                <p className="text-[11px] text-muted-foreground italic">
                  Chưa có ghi chú nào trỏ về trang này bằng <code className="bg-muted px-1 rounded">[[...]]</code>.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {backlinks.map((bl) => (
                    <button
                      key={bl.id}
                      type="button"
                      onClick={() => onSelectNote(bl.id)}
                      className="w-full p-2 rounded-lg border bg-indigo-500/5 hover:bg-indigo-500/10 border-indigo-500/20 text-left transition-colors"
                    >
                      <span className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-[11px] text-foreground truncate">
                          {bl.title}
                        </span>
                        <ArrowUpRight className="h-3 w-3 text-indigo-500 shrink-0" />
                      </span>
                      <span className="block text-[10px] text-muted-foreground line-clamp-1 mt-0.5">
                        {bl.excerpt || bl.content.slice(0, 80)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Related Notes (0-LLM local similarity) */}
            {relatedNotes.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-amber-500" />
                  <span>Ghi chú liên quan (0 AI)</span>
                </h4>
                <div className="space-y-1.5">
                  {relatedNotes.map(({ note: rel, reasons }) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onSelectNote(rel.id)}
                      className="w-full p-2 rounded-lg border bg-muted/25 hover:bg-muted/60 text-left transition-colors"
                    >
                      <div className="font-medium text-[11px] text-foreground line-clamp-1">
                        {rel.title}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {reasons.map((r) => (
                          <span
                            key={r}
                            className="text-[9px] px-1.5 py-0.2 rounded bg-background border text-muted-foreground"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "drive" && (
          <div className="space-y-3">
            {/* Drag-and-drop upload */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIsDraggingFile(false);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) handleDirectFileUpload(dropped);
              }}
              onClick={() => !isUploadingFile && fileInputRef.current?.click()}
              className={`rounded-xl border-2 border-dashed p-3 text-center cursor-pointer transition-colors space-y-1 ${
                isDraggingFile
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/50 bg-muted/20"
              }`}
            >
              {isUploadingFile ? (
                <Loader2 className="h-5 w-5 animate-spin text-primary mx-auto" />
              ) : (
                <Upload className="h-5 w-5 text-primary mx-auto" />
              )}
              <p className="text-[11px] text-muted-foreground">
                {isUploadingFile
                  ? "Đang tải lên Google Drive..."
                  : "Kéo-thả hoặc chọn tệp (≤ 5MB) tải thẳng lên 03_SecondBrain_Notes"}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.doc,.docx,.xls,.xlsx,.zip"
                onChange={(e) => handleDirectFileUpload(e.target.files?.[0])}
              />
            </div>

            {/* Manual URL attach */}
            <form onSubmit={handleManualAttachSubmit} className="space-y-2 p-2.5 rounded-xl border bg-muted/20">
              <div className="text-[11px] font-semibold text-muted-foreground">
                Hoặc dán liên kết Google Drive
              </div>
              <Input
                placeholder="Tên tệp (VD: Tai_lieu.pdf)"
                value={attachFileName}
                onChange={(e) => setAttachFileName(e.target.value)}
                className="h-7 text-xs"
                required
              />
              <Input
                placeholder="https://drive.google.com/..."
                value={attachFileUrl}
                onChange={(e) => setAttachFileUrl(e.target.value)}
                className="h-7 text-xs"
                required
              />
              <Input
                placeholder="Drive File ID (Tùy chọn)"
                value={attachDriveId}
                onChange={(e) => setAttachDriveId(e.target.value)}
                className="h-7 text-xs"
              />
              <Button
                type="submit"
                size="sm"
                className="w-full h-7 text-xs"
                disabled={isUploadingFile}
              >
                <Plus className="h-3.5 w-3.5 mr-1" /> Thêm liên kết
              </Button>
            </form>

            {/* Existing attachments */}
            <div className="space-y-1.5">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Tài liệu đính kèm ({note.attachments?.length || 0})
              </h4>
              {(!note.attachments || note.attachments.length === 0) ? (
                <p className="text-[11px] text-muted-foreground italic">
                  Chưa có tài liệu nào đính kèm vào ghi chú này.
                </p>
              ) : (
                note.attachments.map((att) => {
                  const safeAttUrl = getSafeHttpUrl(att.file_url);
                  return (
                    <div
                      key={att.id}
                      className="p-2 rounded-lg border bg-card/60 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Paperclip className="h-3.5 w-3.5 text-teal-500 shrink-0" />
                        <span className="text-[11px] font-medium truncate">{att.file_name}</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {safeAttUrl && (
                          <a
                            href={safeAttUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-teal-600 hover:bg-muted"
                            title="Mở trên Google Drive"
                            aria-label={`Mở ${att.file_name}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onRequestDeleteAttachment(att)}
                          className="h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-muted"
                          title="Xóa tệp đính kèm"
                          aria-label={`Xóa ${att.file_name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
