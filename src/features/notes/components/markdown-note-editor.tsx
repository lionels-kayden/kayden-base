"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { isSafeHttpUrl } from "@/lib/security/validators";
import {
  NoteWithDetails,
  NotebookWithNotesCount,
  NoteAttachment,
  Project,
  KanbanCard,
  CRMContact,
} from "@/types/database.types";
import { CreateNoteInput, CreateAttachmentInput } from "../schemas";
import {
  OutlineHeading,
  exportNoteAsMarkdown,
  extractMarkdownOutline,
  getSafeHttpUrl,
  makeHeadingId,
  normalizeVietnameseText,
} from "../utils/second-brain-utils";
import { printNoteToPdf } from "../utils/obsidian-bundle";
import { NoteContextInspector, InspectorTab } from "./note-context-inspector";
import {
  DriveDeleteConfirmModal,
  DriveDeleteConfirmationResult,
} from "@/components/shared/drive-delete-modal";
import { Button } from "@/components/ui/button";
import {
  Bold,
  Italic,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  CheckSquare,
  Code,
  Quote,
  Table as TableIcon,
  Highlighter,
  Columns,
  Eye,
  Edit3,
  Pin,
  Trash2,
  ExternalLink,
  Paperclip,
  X,
  CheckCircle2,
  Save,
  Link2,
  ArrowLeft,
  PanelLeft,
  PanelRight,
  Maximize2,
  Minimize2,
  Download,
  Slash,
  Archive,
  ArchiveRestore,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import { format, isValid, parseISO } from "date-fns";
import { vi } from "date-fns/locale";

interface MarkdownNoteEditorProps {
  note: NoteWithDetails | null;
  allNotes?: NoteWithDetails[];
  notebooks: NotebookWithNotesCount[];
  projects?: Pick<Project, "id" | "name" | "color">[];
  cards?: Pick<KanbanCard, "id" | "title">[];
  contacts?: Pick<CRMContact, "id" | "full_name">[];
  onSaveNote: (data: CreateNoteInput, noteId?: string) => Promise<boolean | void>;
  onDeleteNote: (noteId: string, deleteFromDrive: boolean) => Promise<void>;
  onTogglePin: (noteId: string, isPinned: boolean) => Promise<void>;
  onToggleArchive?: (noteId: string, isArchived: boolean) => Promise<void>;
  onAddAttachment: (input: CreateAttachmentInput) => Promise<boolean | void>;
  onDeleteAttachment: (attachmentId: string, deleteFromDrive: boolean) => Promise<void>;
  onSelectNote?: (noteId: string) => void;
  onCreateWikiLinkedNote?: (title: string) => void;
  onConvertChecklistToTask?: (taskTitle: string, projectId?: string | null) => Promise<void>;
  onBackToList?: () => void;

  // Studio layout toggles
  panelsCollapsed?: boolean;
  onTogglePanels?: () => void;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
}

type EditorViewMode = "edit" | "split" | "preview";
type ReaderFontSize = "sm" | "base" | "lg";
type ReaderWidth = "prose" | "full";

interface SlashCommandItem {
  id: string;
  label: string;
  hint: string;
  before: string;
  after?: string;
  placeholder?: string;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  { id: "h1", label: "Tiêu đề 1 (H1)", hint: "# Tiêu đề lớn", before: "# ", placeholder: "Tiêu đề" },
  { id: "h2", label: "Tiêu đề 2 (H2)", hint: "## Mục chính", before: "## ", placeholder: "Mục chính" },
  { id: "h3", label: "Tiêu đề 3 (H3)", hint: "### Mục nhỏ", before: "### ", placeholder: "Mục nhỏ" },
  { id: "todo", label: "Checklist công việc", hint: "- [ ] Việc cần làm", before: "- [ ] ", placeholder: "Công việc" },
  { id: "bullet", label: "Danh sách gạch đầu dòng", hint: "- Ý chính", before: "- ", placeholder: "Nội dung" },
  { id: "quote", label: "Trích dẫn / Callout", hint: "> Ghi chú nổi bật", before: "> ", placeholder: "Nội dung nổi bật" },
  {
    id: "table",
    label: "Bảng Markdown",
    hint: "Bảng 2 cột sẵn dòng",
    before: "\n| Tiêu đề 1 | Tiêu đề 2 |\n|---|---|\n| Dữ liệu 1 | Dữ liệu 2 |\n",
    placeholder: "",
  },
  {
    id: "code",
    label: "Khối mã nguồn",
    hint: "```typescript ... ```",
    before: "```typescript\n",
    after: "\n```",
    placeholder: "// code",
  },
  {
    id: "divider",
    label: "Đường phân cách",
    hint: "---",
    before: "\n---\n",
    placeholder: "",
  },
  {
    id: "date",
    label: "Chèn ngày hôm nay",
    hint: "dd/MM/yyyy",
    before: "",
    placeholder: "",
  },
];

type AutocompleteState =
  | { kind: "slash"; triggerIndex: number; query: string }
  | { kind: "wikilink"; triggerIndex: number; query: string }
  | null;

export function MarkdownNoteEditor({
  note,
  allNotes = [],
  notebooks,
  projects = [],
  cards = [],
  contacts = [],
  onSaveNote,
  onDeleteNote,
  onTogglePin,
  onToggleArchive,
  onAddAttachment,
  onDeleteAttachment,
  onSelectNote,
  onCreateWikiLinkedNote,
  onConvertChecklistToTask,
  onBackToList,
  panelsCollapsed = false,
  onTogglePanels,
  zenMode = false,
  onToggleZenMode,
  inspectorOpen = false,
  onToggleInspector,
}: MarkdownNoteEditorProps) {
  const [mounted, setMounted] = useState(false);
  const [viewMode, setViewMode] = useState<EditorViewMode>("split");
  const [readerSize, setReaderSize] = useState<ReaderFontSize>("base");
  const [readerWidth, setReaderWidth] = useState<ReaderWidth>("prose");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("outline");

  const [title, setTitle] = useState(note?.title || "");
  const [content, setContent] = useState(note?.content || "");
  const [notebookId, setNotebookId] = useState(note?.notebook_id || "");
  const [projectId, setProjectId] = useState(note?.project_id || "");
  const [linkedCardId, setLinkedCardId] = useState(note?.linked_card_id || "");
  const [linkedContactId, setLinkedContactId] = useState(note?.linked_contact_id || "");
  const [tags, setTags] = useState<string[]>(note?.tags || []);
  const [tagInput, setTagInput] = useState("");
  const [isPinned, setIsPinned] = useState(note?.is_pinned || false);

  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Autocomplete (/ slash & [[wiki-link]])
  const [autocomplete, setAutocomplete] = useState<AutocompleteState>(null);
  const [autocompleteIdx, setAutocompleteIdx] = useState(0);

  // Drive safe delete modal state
  const [driveDeleteModalOpen, setDriveDeleteModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<
    { type: "note"; id: string } | { type: "attachment"; id: string; fileId: string; name: string } | null
  >(null);

  const prevNoteIdRef = useRef<string | undefined>(note?.id);
  const savingDraftIdRef = useRef<string | null>(null);
  const latestBufferRef = useRef({ title: note?.title || "", content: note?.content || "" });
  latestBufferRef.current = { title, content };

  const dirtyFlushRef = useRef({
    note,
    title,
    content,
    notebookId,
    projectId,
    linkedCardId,
    linkedContactId,
    tags,
    isPinned,
    isDirty,
    onSaveNote,
  });
  dirtyFlushRef.current = {
    note,
    title,
    content,
    notebookId,
    projectId,
    linkedCardId,
    linkedContactId,
    tags,
    isPinned,
    isDirty,
    onSaveNote,
  };

  // Flush dirty edits on unmount (e.g. when switching workspace view away from editor)
  useEffect(() => {
    return () => {
      const snap = dirtyFlushRef.current;
      if (snap.isDirty && snap.note && snap.title.trim()) {
        void snap.onSaveNote(
          {
            title: snap.title.trim(),
            content: snap.content,
            notebook_id: snap.notebookId || null,
            project_id: snap.projectId || null,
            linked_card_id: snap.linkedCardId || null,
            linked_contact_id: snap.linkedContactId || null,
            tags: snap.tags,
            is_pinned: snap.isPinned,
            is_archived: snap.note.is_archived || false,
            note_type: snap.note.note_type,
            journal_date: snap.note.journal_date,
            source_url: snap.note.source_url,
          },
          snap.note.id
        );
      }
    };
  }, []);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setViewMode("edit");
    }
  }, []);

  // Wiki-link lookup map by normalized title
  const noteTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of allNotes) {
      if (n.title.trim()) {
        map.set(n.title.trim().toLowerCase(), n.id);
      }
    }
    return map;
  }, [allNotes]);

  const backlinksCount = useMemo(() => {
    if (!note || !note.title.trim()) return 0;
    const needle = `[[${note.title.trim().toLowerCase()}]]`;
    return allNotes.filter(
      (n) => n.id !== note.id && !n.is_archived && n.content.toLowerCase().includes(needle)
    ).length;
  }, [allNotes, note]);

  const handleWikiLinkNavigate = (rawTitle: string) => {
    const cleanTitle = rawTitle.trim();
    if (!cleanTitle) return;
    const matchedId = noteTitleMap.get(cleanTitle.toLowerCase());
    if (matchedId && onSelectNote) {
      onSelectNote(matchedId);
      toast.info(`Đã chuyển tới "${cleanTitle}"`);
    } else if (onCreateWikiLinkedNote) {
      onCreateWikiLinkedNote(cleanTitle);
    } else {
      toast.warning(`Chưa tìm thấy ghi chú có tiêu đề "${cleanTitle}".`);
    }
  };

  const preprocessedMarkdown = useMemo(
    () => preprocessMarkdownDecorations(content),
    [content]
  );

  const headingIdByLine = useMemo(() => {
    const map = new Map<number, string>();
    for (const h of extractMarkdownOutline(content)) {
      map.set(h.lineIndex + 1, h.id);
    }
    return map;
  }, [content]);

  const checkboxIdxByLine = useMemo(() => {
    const map = new Map<number, number>();
    const lines = content.split(/\r?\n/);
    let inFence = false;
    let cbIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*```/.test(lines[i])) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (/^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\](\s*.*)$/.test(lines[i])) {
        map.set(i + 1, cbIdx++);
      }
    }
    return map;
  }, [content]);

  const handleToggleMarkdownCheckbox = useCallback((targetIdx: number) => {
    if (targetIdx < 0) return;
    let matchIdx = 0;
    const segments = content.split(/(```[\s\S]*?```)/g);
    let changed = false;
    const updatedContent = segments
      .map((seg, sIdx) => {
        if (sIdx % 2 === 1) return seg;
        return seg
          .split(/\r?\n/)
          .map((line) => {
            const m = /^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\](\s*.*)$/.exec(line);
            if (!m) return line;
            const isTarget = matchIdx === targetIdx;
            matchIdx++;
            if (!isTarget) return line;
            changed = true;
            const nextMark = m[2].toLowerCase() === "x" ? " " : "x";
            return `${m[1]}[${nextMark}]${m[3]}`;
          })
          .join("\n");
      })
      .join("");

    if (changed) {
      setContent(updatedContent);
      setIsDirty(true);
    }
  }, [content]);

  // Track active note object via ref so note-switch effect only depends on note?.id
  const activeNoteRef = useRef(note);
  activeNoteRef.current = note;

  // Sync state when active note changes (flushing pending dirty buffer before overwriting!)
  useEffect(() => {
    const currentNote = activeNoteRef.current;
    const prevId = prevNoteIdRef.current;
    prevNoteIdRef.current = note?.id;

    if (
      prevId &&
      prevId.startsWith("draft-") &&
      savingDraftIdRef.current === prevId &&
      note?.id &&
      !note.id.startsWith("draft-")
    ) {
      savingDraftIdRef.current = null;
      return;
    }

    const snap = dirtyFlushRef.current;
    if (prevId && prevId !== note?.id && snap.isDirty && snap.title.trim()) {
      const prevArchived = snap.note?.id === prevId ? snap.note.is_archived || false : false;
      const prevType = snap.note?.id === prevId ? snap.note.note_type : "note";
      const prevJournal = snap.note?.id === prevId ? snap.note.journal_date : null;
      const prevSource = snap.note?.id === prevId ? snap.note.source_url : null;
      void snap.onSaveNote(
        {
          title: snap.title.trim(),
          content: snap.content,
          notebook_id: snap.notebookId || null,
          project_id: snap.projectId || null,
          linked_card_id: snap.linkedCardId || null,
          linked_contact_id: snap.linkedContactId || null,
          tags: snap.tags,
          is_pinned: snap.isPinned,
          is_archived: prevArchived,
          note_type: prevType,
          journal_date: prevJournal,
          source_url: prevSource,
        },
        prevId
      );
    }

    savingDraftIdRef.current = null;
    setAutocomplete(null);

    if (currentNote) {
      setTitle(currentNote.title);
      setContent(currentNote.content);
      setNotebookId(currentNote.notebook_id || "");
      setProjectId(currentNote.project_id || "");
      setLinkedCardId(currentNote.linked_card_id || "");
      setLinkedContactId(currentNote.linked_contact_id || "");
      setTags(currentNote.tags || []);
      setIsPinned(currentNote.is_pinned || false);
      setIsDirty(false);
    } else {
      setTitle("");
      setContent("");
      setNotebookId("");
      setProjectId("");
      setLinkedCardId("");
      setLinkedContactId("");
      setTags([]);
      setIsPinned(false);
      setIsDirty(false);
    }
  }, [note?.id]);

  useEffect(() => {
    setIsPinned(note?.is_pinned || false);
  }, [note?.id, note?.is_pinned]);

  // Formatting helpers
  const insertSyntax = (before: string, after = "") => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const previousText = textarea.value;
    const selectedText = previousText.substring(start, end);

    const replacement = `${before}${selectedText || "văn bản"}${after}`;
    const newContent =
      previousText.substring(0, start) + replacement + previousText.substring(end);

    setContent(newContent);
    setIsDirty(true);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(
        start + before.length,
        start + before.length + (selectedText.length || 7)
      );
    }, 0);
  };

  // Detect / slash or [[ wiki-link trigger on textarea change
  const detectAutocomplete = (text: string, cursorPos: number) => {
    const beforeCursor = text.slice(0, cursorPos);

    // 1. Check `[[query` (unclosed on current line)
    const wikiMatch = beforeCursor.match(/\[\[([^\]\n]{0,40})$/);
    if (wikiMatch) {
      const triggerIndex = cursorPos - wikiMatch[0].length;
      setAutocomplete({ kind: "wikilink", triggerIndex, query: wikiMatch[1] });
      setAutocompleteIdx(0);
      return;
    }

    // 2. Check `/` at line start or right after whitespace
    const slashMatch = beforeCursor.match(/(?:^|\s)\/([a-zA-Z0-9_-]{0,20})$/);
    if (slashMatch) {
      const slashPos = beforeCursor.lastIndexOf("/");
      setAutocomplete({ kind: "slash", triggerIndex: slashPos, query: slashMatch[1] });
      setAutocompleteIdx(0);
      return;
    }

    if (autocomplete) setAutocomplete(null);
  };

  const autocompleteOptions = useMemo(() => {
    if (!autocomplete) return [];
    const normQ = normalizeVietnameseText(autocomplete.query.trim());

    if (autocomplete.kind === "slash") {
      return SLASH_COMMANDS.filter(
        (cmd) =>
          !normQ ||
          normalizeVietnameseText(cmd.label).includes(normQ) ||
          normalizeVietnameseText(cmd.hint).includes(normQ) ||
          cmd.id.includes(normQ)
      ).slice(0, 7);
    }

    return allNotes
      .filter((n) => n.id !== note?.id && !n.is_archived && n.title.trim())
      .filter((n) => !normQ || normalizeVietnameseText(n.title).includes(normQ))
      .slice(0, 7);
  }, [autocomplete, allNotes, note?.id]);

  const applyAutocompleteChoice = (optionIdx: number) => {
    const textarea = textareaRef.current;
    if (!textarea || !autocomplete) return;

    const cursorPos = textarea.selectionStart;
    const list = autocompleteOptions;
    const chosen = list[optionIdx];
    if (!chosen) {
      setAutocomplete(null);
      return;
    }

    if (autocomplete.kind === "slash") {
      const cmd = chosen as SlashCommandItem;
      const beforeText =
        cmd.id === "date" ? format(new Date(), "dd/MM/yyyy") : cmd.before;
      const inserted = `${beforeText}${cmd.placeholder || ""}${cmd.after || ""}`;
      const next =
        content.slice(0, autocomplete.triggerIndex) +
        inserted +
        content.slice(cursorPos);
      setContent(next);
      setIsDirty(true);
      setAutocomplete(null);

      setTimeout(() => {
        textarea.focus();
        const selStart = autocomplete.triggerIndex + beforeText.length;
        const selEnd = selStart + (cmd.placeholder?.length || 0);
        textarea.setSelectionRange(selStart, selEnd);
      }, 0);
    } else {
      const targetNote = chosen as NoteWithDetails;
      const inserted = `[[${targetNote.title}]]`;
      const next =
        content.slice(0, autocomplete.triggerIndex) +
        inserted +
        content.slice(cursorPos);
      setContent(next);
      setIsDirty(true);
      setAutocomplete(null);

      setTimeout(() => {
        textarea.focus();
        const pos = autocomplete.triggerIndex + inserted.length;
        textarea.setSelectionRange(pos, pos);
      }, 0);
    }
  };

  const handleSaveInternal = useCallback(
    async (silent = false) => {
      if (!note) return;
      if (!title.trim()) {
        if (!silent) {
          toast.warning("Vui lòng nhập tiêu đề ghi chú trước khi lưu.");
        }
        return;
      }

      const savedTitle = title;
      const savedContent = content;
      if (note.id.startsWith("draft-")) {
        savingDraftIdRef.current = note.id;
      }

      setIsSaving(true);
      try {
        const result = await onSaveNote(
          {
            title: title.trim(),
            content,
            notebook_id: notebookId || null,
            project_id: projectId || null,
            linked_card_id: linkedCardId || null,
            linked_contact_id: linkedContactId || null,
            tags,
            is_pinned: isPinned,
            is_archived: note.is_archived || false,
            note_type: note.note_type,
            journal_date: note.journal_date,
            source_url: note.source_url,
          },
          note.id
        );

        if (result !== false) {
          if (
            latestBufferRef.current.title === savedTitle &&
            latestBufferRef.current.content === savedContent
          ) {
            setIsDirty(false);
          }
          if (!silent) {
            toast.success("Đã lưu ghi chú thành công!");
          }
        } else {
          savingDraftIdRef.current = null;
        }
      } catch {
        savingDraftIdRef.current = null;
        if (!silent) {
          toast.error("Không thể lưu ghi chú. Vui lòng thử lại.");
        }
      } finally {
        setIsSaving(false);
      }
    },
    [
      note,
      title,
      content,
      notebookId,
      projectId,
      linkedCardId,
      linkedContactId,
      tags,
      isPinned,
      onSaveNote,
    ]
  );

  const handleManualSave = useCallback(() => handleSaveInternal(false), [handleSaveInternal]);

  // Scoped debounced autosave (1200ms)
  const latestSaveRef = useRef(handleSaveInternal);
  latestSaveRef.current = handleSaveInternal;

  useEffect(() => {
    if (!note?.id || !isDirty || isSaving || !title.trim()) return;
    const timer = setTimeout(() => {
      latestSaveRef.current(true);
    }, 1200);
    return () => clearTimeout(timer);
  }, [
    note?.id,
    title,
    content,
    notebookId,
    projectId,
    linkedCardId,
    linkedContactId,
    tags,
    isPinned,
    isDirty,
    isSaving,
  ]);

  // Keyboard shortcuts: Ctrl/Cmd+S save, Ctrl/Cmd+\ Zen Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleManualSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        onToggleZenMode?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleManualSave, onToggleZenMode]);

  const handleAddTag = () => {
    const clean = tagInput.trim().replace(/^#/, "");
    if (clean && !tags.includes(clean)) {
      setTags([...tags, clean]);
      setTagInput("");
      setIsDirty(true);
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
    setIsDirty(true);
  };

  const handleExportMarkdown = () => {
    if (!note) return;
    const mdText = exportNoteAsMarkdown({
      ...note,
      title: title || note.title,
      content,
      tags,
    });
    const blob = new Blob([mdText], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = (title || "ghi-chu")
      .toLowerCase()
      .replace(/[^a-z0-9\u00C0-\u024F\s-]/gi, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60);
    a.href = url;
    a.download = `${safeName || "note"}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Đã xuất tệp Markdown (.md)!");
  };

  const handleJumpToHeading = (heading: OutlineHeading) => {
    if (viewMode !== "edit" && previewContainerRef.current) {
      const targetEl = previewContainerRef.current.querySelector(`#${heading.id}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    if (viewMode !== "preview" && textareaRef.current) {
      const lines = content.split(/\r?\n/);
      let offset = 0;
      for (let i = 0; i < heading.lineIndex && i < lines.length; i++) {
        offset += lines[i].length + 1;
      }
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(offset, offset + (lines[heading.lineIndex]?.length || 0));
    }
  };

  const handleDeleteNoteClick = () => {
    if (!note) return;
    const hasDriveFiles =
      note.attached_drive_file_ids.length > 0 ||
      note.attachments.some((a) => Boolean(a.drive_file_id));

    if (hasDriveFiles) {
      setDeleteTarget({ type: "note", id: note.id });
      setDriveDeleteModalOpen(true);
    } else if (confirm(`Bạn có chắc chắn muốn xóa ghi chú "${note.title}"?`)) {
      onDeleteNote(note.id, false);
    }
  };

  const handleDeleteAttachmentClick = (attachment: NoteAttachment) => {
    if (attachment.drive_file_id) {
      setDeleteTarget({
        type: "attachment",
        id: attachment.id,
        fileId: attachment.drive_file_id,
        name: attachment.file_name,
      });
      setDriveDeleteModalOpen(true);
    } else if (confirm(`Xóa tệp đính kèm "${attachment.file_name}"?`)) {
      onDeleteAttachment(attachment.id, false);
    }
  };

  const handleDriveConfirm = async (result: DriveDeleteConfirmationResult) => {
    if (!deleteTarget) return;
    if (deleteTarget.type === "note") {
      await onDeleteNote(deleteTarget.id, result.deleteFromDrive);
    } else {
      await onDeleteAttachment(deleteTarget.id, result.deleteFromDrive);
    }
    setDeleteTarget(null);
    setDriveDeleteModalOpen(false);
  };

  if (!note) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center text-muted-foreground bg-muted/10 h-full">
        {onBackToList && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBackToList}
            className="md:hidden mb-6 gap-1.5 text-xs"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Quay lại danh sách</span>
          </Button>
        )}
        <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center text-3xl mb-4">
          📝
        </div>
        <h3 className="font-bold text-lg text-foreground">Chọn hoặc tạo một ghi chú mới</h3>
        <p className="text-xs max-w-sm mt-1">
          Soạn thảo Markdown sạch thoáng với lệnh <code className="bg-muted px-1 rounded">/</code>, liên kết{" "}
          <code className="bg-muted px-1 rounded">[[Wiki-link]]</code> và bản đồ tri thức 2D.
        </p>
      </div>
    );
  }

  const currentNotebook = notebooks.find((nb) => nb.id === notebookId) || null;
  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
  const readingTime = Math.max(1, Math.ceil(wordCount / 200));
  const inspectorBadgeCount = backlinksCount + (note.attachments?.length || 0);

  const previewTextClass =
    readerSize === "sm"
      ? "text-xs leading-relaxed"
      : readerSize === "lg"
      ? "text-base leading-loose"
      : "text-sm leading-relaxed";

  const previewMaxWidthClass =
    viewMode === "preview" && readerWidth === "prose" ? "max-w-3xl mx-auto w-full" : "max-w-none w-full";

  return (
    <div className="flex-1 flex h-full min-w-0 overflow-hidden bg-background relative">
      {/* Main Writing / Preview Column */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        {/* Clean 1-Row Top Studio Chrome */}
        <div className="px-2.5 sm:px-3.5 py-2 border-b bg-card/40 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
          {/* Left: Back / Panel Collapse + Breadcrumb + Save dot */}
          <div className="flex items-center gap-1.5 min-w-0">
            {onBackToList && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onBackToList}
                className="md:hidden h-8 px-2 text-xs gap-1 shrink-0"
                aria-label="Quay lại danh sách"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Danh sách</span>
              </Button>
            )}

            {onTogglePanels && !zenMode && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="hidden md:inline-flex h-8 w-8 text-muted-foreground"
                onClick={onTogglePanels}
                title={panelsCollapsed ? "Hiện cột danh sách" : "Thu gọn cột bên"}
                aria-label="Thu gọn hoặc mở cột danh sách"
              >
                <PanelLeft className="h-4 w-4" />
              </Button>
            )}

            {currentNotebook && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted/70 border text-[11px] text-muted-foreground truncate max-w-[160px]">
                <span>{currentNotebook.icon}</span>
                <span className="truncate">{currentNotebook.name}</span>
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full ${
                isSaving
                  ? "bg-primary/10 text-primary"
                  : isDirty
                  ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isSaving ? "bg-primary animate-pulse" : isDirty ? "bg-amber-500" : "bg-emerald-500"
                }`}
              />
              <span className="hidden sm:inline">
                {isSaving ? "Đang lưu..." : isDirty ? "Chưa lưu" : "Đã lưu"}
              </span>
            </span>
          </div>

          {/* Right: View Switcher + Zen + Inspector + Save + Pin + Export + Delete */}
          <div className="flex flex-wrap items-center gap-1 min-w-0 max-w-full shrink-0">
            <div className="flex items-center bg-muted/70 p-0.5 rounded-lg border text-xs">
              <button
                type="button"
                onClick={() => setViewMode("edit")}
                className={`px-2 py-1 rounded-md flex items-center space-x-1 ${
                  viewMode === "edit"
                    ? "bg-background text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Soạn thảo"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Viết</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("split")}
                className={`px-2 py-1 rounded-md flex items-center space-x-1 ${
                  viewMode === "split"
                    ? "bg-background text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Song song (Split)"
              >
                <Columns className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Song song</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("preview")}
                className={`px-2 py-1 rounded-md flex items-center space-x-1 ${
                  viewMode === "preview"
                    ? "bg-background text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Xem trước"
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Xem trước</span>
              </button>
            </div>

            {onToggleZenMode && (
              <Button
                type="button"
                variant={zenMode ? "default" : "ghost"}
                size="icon"
                className="h-8 w-8 hidden sm:inline-flex"
                onClick={onToggleZenMode}
                title={zenMode ? "Thoát chế độ tập trung (Ctrl+\\)" : "Chế độ tập trung Zen (Ctrl+\\)"}
                aria-label="Bật hoặc tắt chế độ tập trung Zen"
              >
                {zenMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                const nextPin = !isPinned;
                setIsPinned(nextPin);
                onTogglePin(note.id, nextPin);
              }}
              title={isPinned ? "Bỏ ghim" : "Ghim ghi chú"}
              aria-label="Ghim ghi chú"
            >
              <Pin
                className={`h-4 w-4 ${
                  isPinned ? "text-rose-500 fill-rose-500" : "text-muted-foreground"
                }`}
              />
            </Button>

            {onToggleArchive && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                onClick={() => onToggleArchive(note.id, !note.is_archived)}
                title={note.is_archived ? "Khôi phục khỏi Lưu trữ" : "Lưu trữ ghi chú"}
                aria-label={note.is_archived ? "Khôi phục ghi chú" : "Lưu trữ ghi chú"}
              >
                {note.is_archived ? (
                  <ArchiveRestore className="h-4 w-4 text-amber-500" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 hidden sm:inline-flex text-muted-foreground"
              onClick={handleExportMarkdown}
              title="Xuất file Markdown (.md)"
              aria-label="Xuất Markdown"
            >
              <Download className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 hidden sm:inline-flex text-muted-foreground"
              onClick={() => {
                const sanitizedBodyHtml =
                  viewMode !== "edit" ? previewContainerRef.current?.innerHTML : undefined;
                printNoteToPdf({
                  title: title || note.title || "Ghi chú Second Brain",
                  sanitizedBodyHtml,
                  rawMarkdownFallback: content,
                  tags,
                  updatedAt: note.updated_at
                    ? format(parseISO(note.updated_at), "dd/MM/yyyy HH:mm", { locale: vi })
                    : undefined,
                });
              }}
              title="Xuất PDF / In ghi chú"
              aria-label="Xuất PDF"
            >
              <Printer className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              size="sm"
              className="h-8 text-xs gap-1"
              onClick={handleManualSave}
              disabled={isSaving}
              title="Lưu ngay (Ctrl+S)"
            >
              <Save className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Lưu</span>
            </Button>

            {onToggleInspector && (
              <Button
                type="button"
                variant={inspectorOpen ? "secondary" : "outline"}
                size="sm"
                className="h-8 text-xs gap-1 relative"
                onClick={onToggleInspector}
                title="Bảng Ngữ cảnh (Mục lục, Liên kết, Drive)"
                aria-label="Mở hoặc đóng bảng ngữ cảnh"
              >
                <PanelRight className="h-3.5 w-3.5" />
                {inspectorBadgeCount > 0 && (
                  <span className="px-1 py-0.2 rounded-full bg-primary/15 text-primary text-[10px] font-semibold">
                    {inspectorBadgeCount}
                  </span>
                )}
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              onClick={handleDeleteNoteClick}
              title="Xóa ghi chú"
              aria-label="Xóa ghi chú"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Clean Document Title + Inline Tags Header */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b bg-background space-y-2 shrink-0">
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setIsDirty(true);
            }}
            placeholder="Tiêu đề ghi chú..."
            className="w-full text-xl sm:text-2xl font-bold tracking-tight bg-transparent text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 bg-muted/80 px-2 py-0.5 rounded-md text-[11px] text-muted-foreground border border-border/50"
              >
                <span>#{t}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(t)}
                  className="hover:text-destructive"
                  aria-label={`Xóa nhãn ${t}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
            <input
              placeholder="+ #nhãn..."
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTag();
                }
              }}
              className="h-6 w-24 text-[11px] bg-transparent border-b border-transparent focus:border-primary px-1 focus:outline-none text-muted-foreground focus:text-foreground"
            />
          </div>
        </div>

        {/* Slim Toolbar (Edit / Split) OR Reader Controls (Preview) */}
        {viewMode !== "preview" ? (
          <div className="px-4 py-1 border-b bg-card/50 flex items-center gap-0.5 overflow-x-auto text-muted-foreground shrink-0 scrollbar-none">
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("**", "**")} title="In đậm">
              <Bold className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("*", "*")} title="In nghiêng">
              <Italic className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("==", "==")} title="Highlight">
              <Highlighter className="h-3.5 w-3.5" />
            </Button>
            <div className="w-px h-4 bg-border mx-1" />
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("# ")} title="H1">
              <Heading1 className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("## ")} title="H2">
              <Heading2 className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("### ")} title="H3">
              <Heading3 className="h-3.5 w-3.5" />
            </Button>
            <div className="w-px h-4 bg-border mx-1" />
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("- ")} title="Danh sách">
              <List className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("1. ")} title="Đánh số">
              <ListOrdered className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("- [ ] ")} title="Checklist">
              <CheckSquare className="h-3.5 w-3.5" />
            </Button>
            <div className="w-px h-4 bg-border mx-1" />
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("```typescript\n", "\n```")} title="Code">
              <Code className="h-3.5 w-3.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => insertSyntax("> ")} title="Trích dẫn">
              <Quote className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => insertSyntax("\n| Tiêu đề 1 | Tiêu đề 2 |\n|---|---|\n| Dữ liệu 1 | Dữ liệu 2 |\n")}
              title="Chèn bảng"
            >
              <TableIcon className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => insertSyntax("[[", "]]")}
              title="Chèn [[Wiki-link]]"
            >
              <Link2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] gap-1"
              onClick={() => {
                const ta = textareaRef.current;
                if (!ta) return;
                const pos = ta.selectionStart;
                const next = content.slice(0, pos) + "/" + content.slice(pos);
                setContent(next);
                setIsDirty(true);
                setAutocomplete({ kind: "slash", triggerIndex: pos, query: "" });
                setAutocompleteIdx(0);
                setTimeout(() => {
                  ta.focus();
                  ta.setSelectionRange(pos + 1, pos + 1);
                }, 0);
              }}
              title="Mở bảng lệnh nhanh (/)"
            >
              <Slash className="h-3 w-3" />
              <span className="hidden sm:inline">Lệnh nhanh</span>
            </Button>

            <div className="flex-1" />

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs gap-1 shrink-0"
              onClick={() => {
                setInspectorTab("drive");
                if (!inspectorOpen && onToggleInspector) onToggleInspector();
              }}
            >
              <Paperclip className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Drive ({note.attachments?.length || 0})</span>
            </Button>
          </div>
        ) : (
          <div className="px-4 py-1 border-b bg-card/50 flex items-center justify-between gap-2 text-[11px] text-muted-foreground shrink-0">
            <span>Chế độ đọc sạch</span>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 bg-muted/70 rounded p-0.5">
                {(["sm", "base", "lg"] as ReaderFontSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setReaderSize(sz)}
                    className={`px-1.5 py-0.5 rounded ${
                      readerSize === sz ? "bg-background text-foreground font-semibold" : ""
                    }`}
                  >
                    {sz === "sm" ? "Nhỏ" : sz === "base" ? "Vừa" : "Lớn"}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setReaderWidth((w) => (w === "prose" ? "full" : "prose"))}
                className="px-2 py-0.5 rounded border bg-background hover:bg-muted text-foreground"
              >
                {readerWidth === "prose" ? "Khung đọc 72ch" : "Toàn màn"}
              </button>
            </div>
          </div>
        )}

        {/* Main Body: Edit / Split / Preview */}
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          {viewMode !== "preview" && (
            <div
              className={`h-full flex flex-col p-4 sm:p-5 overflow-y-auto relative ${
                viewMode === "split" ? "w-1/2 border-r" : "w-full"
              }`}
            >
              <textarea
                ref={textareaRef}
                value={content}
                onChange={(e) => {
                  const val = e.target.value;
                  const pos = e.target.selectionStart;
                  setContent(val);
                  setIsDirty(true);
                  detectAutocomplete(val, pos);
                }}
                onKeyDown={(e) => {
                  if (!autocomplete || autocompleteOptions.length === 0) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setAutocompleteIdx((i) => (i + 1) % autocompleteOptions.length);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setAutocompleteIdx(
                      (i) => (i - 1 + autocompleteOptions.length) % autocompleteOptions.length
                    );
                  } else if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    applyAutocompleteChoice(autocompleteIdx);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setAutocomplete(null);
                  }
                }}
                placeholder="Gõ / để mở lệnh nhanh, [[ để liên kết ghi chú khác..."
                className="w-full flex-1 resize-none bg-transparent font-mono text-sm leading-relaxed focus:outline-none"
              />

              {/* Floating Slash Command & [[Wiki-link]] Popover */}
              {autocomplete && autocompleteOptions.length > 0 && (
                <div className="absolute left-5 bottom-5 z-20 w-72 max-h-64 overflow-y-auto rounded-xl border bg-popover/95 backdrop-blur-md shadow-xl p-1.5 space-y-0.5 text-xs">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                    <span>
                      {autocomplete.kind === "slash"
                        ? "Lệnh chèn nhanh (/)"
                        : "Liên kết ghi chú ([[Wiki-link]])"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutocomplete(null)}
                      className="hover:text-foreground"
                    >
                      Esc
                    </button>
                  </div>
                  {autocompleteOptions.map((opt, idx) => {
                    const active = idx === autocompleteIdx;
                    if (autocomplete.kind === "slash") {
                      const cmd = opt as SlashCommandItem;
                      return (
                        <button
                          key={cmd.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            applyAutocompleteChoice(idx);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 ${
                            active
                              ? "bg-primary text-primary-foreground"
                              : "hover:bg-muted text-foreground"
                          }`}
                        >
                          <span className="font-medium truncate">{cmd.label}</span>
                          <span
                            className={`text-[10px] truncate ${
                              active ? "opacity-85" : "text-muted-foreground"
                            }`}
                          >
                            {cmd.hint}
                          </span>
                        </button>
                      );
                    }
                    const target = opt as NoteWithDetails;
                    return (
                      <button
                        key={target.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyAutocompleteChoice(idx);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center gap-2 ${
                          active
                            ? "bg-primary text-primary-foreground"
                            : "hover:bg-muted text-foreground"
                        }`}
                      >
                        <Link2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                        <span className="font-medium truncate">{target.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {viewMode !== "edit" && (
            <div
              ref={previewContainerRef}
              className={`h-full p-4 sm:p-6 overflow-y-auto text-foreground ${
                viewMode === "split" ? "w-1/2" : "w-full"
              }`}
            >
              <div className={previewMaxWidthClass}>
                {content.trim() ? (
                  <div className={`space-y-3 ${previewTextClass}`}>
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      rehypePlugins={[[rehypeSanitize, WIKI_SANITIZE_SCHEMA]]}
                      components={{
                        input: ({ node, type, checked, ...rest }) => {
                          if (type !== "checkbox") {
                            return <input type={type} {...rest} />;
                          }
                          const line = node?.position?.start?.line;
                          const idx = line ? (checkboxIdxByLine.get(line) ?? -1) : -1;
                          return (
                            <input
                              type="checkbox"
                              checked={Boolean(checked)}
                              onChange={() => handleToggleMarkdownCheckbox(idx)}
                              className="mr-1.5 h-3.5 w-3.5 accent-primary cursor-pointer align-middle rounded"
                              aria-label="Đánh dấu hoàn thành mục kiểm tra"
                            />
                          );
                        },
                        h1: ({ node, children }) => {
                          const line = node?.position?.start?.line;
                          const id =
                            (line ? headingIdByLine.get(line) : undefined) ??
                            makeHeadingId(1, reactChildrenToText(children));
                          return (
                            <h1
                              id={id}
                              className="text-2xl font-extrabold mt-5 mb-2.5 text-foreground scroll-mt-4"
                            >
                              {children}
                            </h1>
                          );
                        },
                        h2: ({ node, children }) => {
                          const line = node?.position?.start?.line;
                          const id =
                            (line ? headingIdByLine.get(line) : undefined) ??
                            makeHeadingId(2, reactChildrenToText(children));
                          return (
                            <h2
                              id={id}
                              className="text-lg font-bold mt-4 mb-2 pb-1 border-b text-foreground scroll-mt-4"
                            >
                              {children}
                            </h2>
                          );
                        },
                        h3: ({ node, children }) => {
                          const line = node?.position?.start?.line;
                          const id =
                            (line ? headingIdByLine.get(line) : undefined) ??
                            makeHeadingId(3, reactChildrenToText(children));
                          return (
                            <h3
                              id={id}
                              className="text-base font-bold mt-3.5 mb-1 text-foreground scroll-mt-4"
                            >
                              {children}
                            </h3>
                          );
                        },
                        p: ({ children }) => (
                          <p className="my-2 leading-relaxed text-foreground">{children}</p>
                        ),
                        ul: ({ children }) => (
                          <ul className="list-disc pl-5 my-2 space-y-1">{children}</ul>
                        ),
                        ol: ({ children }) => (
                          <ol className="list-decimal pl-5 my-2 space-y-1">{children}</ol>
                        ),
                        li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                        blockquote: ({ children }) => (
                          <blockquote className="border-l-4 border-primary/40 pl-3 py-1 my-2 bg-muted/30 italic text-muted-foreground rounded-r-lg">
                            {children}
                          </blockquote>
                        ),
                        pre: ({ children }) => (
                          <pre className="bg-muted/80 p-3 rounded-lg overflow-x-auto font-mono text-xs my-3 border">
                            {children}
                          </pre>
                        ),
                        code: ({ children, className }) =>
                          className ? (
                            <code className="font-mono text-xs">{children}</code>
                          ) : (
                            <code className="bg-muted px-1 py-0.5 rounded font-mono text-xs">
                              {children}
                            </code>
                          ),
                        table: ({ children }) => (
                          <div className="overflow-x-auto my-3">
                            <table className="w-full border-collapse border border-border text-xs">
                              {children}
                            </table>
                          </div>
                        ),
                        th: ({ children }) => (
                          <th className="border border-border bg-muted/60 px-2.5 py-1.5 text-left font-semibold">
                            {children}
                          </th>
                        ),
                        td: ({ children }) => (
                          <td className="border border-border px-2.5 py-1.5">{children}</td>
                        ),
                        a: ({ href, children }) => {
                          const rawHref = typeof href === "string" ? href : "";
                          if (rawHref === HIGHLIGHT_HREF_MARKER) {
                            return (
                              <mark className="bg-amber-300/50 dark:bg-amber-500/30 text-foreground px-1 py-0.2 rounded">
                                {children}
                              </mark>
                            );
                          }
                          if (rawHref.startsWith(WIKI_LINK_HREF_PREFIX)) {
                            const rawEncodedTitle = rawHref.slice(WIKI_LINK_HREF_PREFIX.length);
                            const decodedTitle = safeDecodeURIComponent(rawEncodedTitle);
                            const exists = noteTitleMap.has(decodedTitle.trim().toLowerCase());
                            const toneClass = exists
                              ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/25"
                              : "bg-muted text-muted-foreground border-dashed border-border hover:bg-muted/80";
                            return (
                              <button
                                type="button"
                                onClick={() => handleWikiLinkNavigate(decodedTitle)}
                                title={
                                  exists
                                    ? `Mở "${decodedTitle}"`
                                    : `Bấm để tạo ghi chú "${decodedTitle}"`
                                }
                                className={`inline-flex items-center px-1.5 py-0.5 rounded border text-xs font-medium cursor-pointer transition-colors ${toneClass}`}
                              >
                                [[{children}]]
                              </button>
                            );
                          }
                          if (!isSafeHttpUrl(rawHref)) {
                            return <span className="text-muted-foreground">{children}</span>;
                          }
                          return (
                            <a
                              href={rawHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary underline hover:opacity-80"
                            >
                              {children}
                            </a>
                          );
                        },
                      }}
                    >
                      {preprocessedMarkdown}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <p className="text-muted-foreground italic text-sm">
                    Chưa có nội dung để hiển thị xem trước. Hãy gõ nội dung hoặc bấm{" "}
                    <code className="bg-muted px-1 rounded">/</code> bên trình soạn thảo.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Status Bar */}
        <div className="px-4 py-1.5 border-t bg-muted/30 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-muted-foreground shrink-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{wordCount} từ</span>
            <span>•</span>
            <span>~{readingTime} phút đọc</span>
            <span className="hidden sm:inline">•</span>
            <span className="hidden sm:inline opacity-75">Gõ / hoặc [[</span>
            {(() => {
              const safeSourceUrl = getSafeHttpUrl(note.source_url);
              if (!safeSourceUrl) return null;
              return (
                <>
                  <span>•</span>
                  <a
                    href={safeSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-teal-600 hover:underline flex items-center space-x-1 truncate max-w-[180px]"
                  >
                    <span>Nguồn bài viết</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {isDirty ? (
              <span className="text-amber-500 font-medium">Đang soạn...</span>
            ) : (
              <span className="text-emerald-500 flex items-center space-x-1">
                <CheckCircle2 className="h-3 w-3" />
                <span>Đã đồng bộ</span>
              </span>
            )}
            <span>•</span>
            <span>
              {mounted && isValid(parseISO(note.updated_at))
                ? format(parseISO(note.updated_at), "HH:mm, dd/MM", { locale: vi })
                : "—"}
            </span>
          </div>
        </div>
      </div>

      {/* Right Context Inspector (Docked on xl+, Slide-over Drawer on smaller screens) */}
      {inspectorOpen && !zenMode && (
        <>
          <div className="hidden xl:flex h-full shrink-0">
            <NoteContextInspector
              note={note}
              liveTitle={title}
              liveContent={content}
              allNotes={allNotes}
              notebooks={notebooks}
              projects={projects}
              cards={cards}
              contacts={contacts}
              notebookId={notebookId}
              onChangeNotebookId={(v) => {
                setNotebookId(v);
                setIsDirty(true);
              }}
              projectId={projectId}
              onChangeProjectId={(v) => {
                setProjectId(v);
                setIsDirty(true);
              }}
              linkedCardId={linkedCardId}
              onChangeLinkedCardId={(v) => {
                setLinkedCardId(v);
                setIsDirty(true);
              }}
              linkedContactId={linkedContactId}
              onChangeLinkedContactId={(v) => {
                setLinkedContactId(v);
                setIsDirty(true);
              }}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              onClose={onToggleInspector}
              onJumpToHeading={handleJumpToHeading}
              onSelectNote={(id) => onSelectNote?.(id)}
              onCreateWikiLinkedNote={(t) => onCreateWikiLinkedNote?.(t)}
              onConvertChecklistToTask={onConvertChecklistToTask}
              onAddAttachment={onAddAttachment}
              onRequestDeleteAttachment={handleDeleteAttachmentClick}
            />
          </div>

          <div className="xl:hidden absolute inset-0 z-30 flex justify-end bg-background/40 backdrop-blur-[1px]">
            <div className="w-full max-w-[300px] h-full shadow-2xl bg-card">
              <NoteContextInspector
                note={note}
                liveTitle={title}
                liveContent={content}
                allNotes={allNotes}
                notebooks={notebooks}
                projects={projects}
                cards={cards}
                contacts={contacts}
                notebookId={notebookId}
                onChangeNotebookId={(v) => {
                  setNotebookId(v);
                  setIsDirty(true);
                }}
                projectId={projectId}
                onChangeProjectId={(v) => {
                  setProjectId(v);
                  setIsDirty(true);
                }}
                linkedCardId={linkedCardId}
                onChangeLinkedCardId={(v) => {
                  setLinkedCardId(v);
                  setIsDirty(true);
                }}
                linkedContactId={linkedContactId}
                onChangeLinkedContactId={(v) => {
                  setLinkedContactId(v);
                  setIsDirty(true);
                }}
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                onClose={onToggleInspector}
                onJumpToHeading={(h) => {
                  handleJumpToHeading(h);
                  onToggleInspector?.();
                }}
                onSelectNote={(id) => {
                  onSelectNote?.(id);
                  onToggleInspector?.();
                }}
                onCreateWikiLinkedNote={(t) => {
                  onCreateWikiLinkedNote?.(t);
                  onToggleInspector?.();
                }}
                onConvertChecklistToTask={onConvertChecklistToTask}
                onAddAttachment={onAddAttachment}
                onRequestDeleteAttachment={handleDeleteAttachmentClick}
              />
            </div>
          </div>
        </>
      )}

      {/* Google Drive Safe Delete Modal */}
      <DriveDeleteConfirmModal
        isOpen={driveDeleteModalOpen}
        onOpenChange={setDriveDeleteModalOpen}
        entityTypeLabel={
          deleteTarget?.type === "note" ? "Ghi chú Second Brain" : "Tệp đính kèm ghi chú"
        }
        entityTitle={
          deleteTarget?.type === "note"
            ? note.title
            : deleteTarget?.type === "attachment"
            ? deleteTarget.name
            : "Tài liệu"
        }
        attachedFiles={
          deleteTarget?.type === "note"
            ? note.attachments
                .filter((a) => Boolean(a.drive_file_id))
                .map((a) => ({
                  id: a.drive_file_id!,
                  name: a.file_name,
                  webViewLink: a.file_url,
                }))
            : deleteTarget?.type === "attachment"
            ? [
                {
                  id: deleteTarget.fileId,
                  name: deleteTarget.name,
                },
              ]
            : []
        }
        onConfirm={handleDriveConfirm}
        onCancel={() => {
          setDeleteTarget(null);
          setDriveDeleteModalOpen(false);
        }}
      />
    </div>
  );
}

const WIKI_LINK_HREF_PREFIX = "#wikilink:";
const HIGHLIGHT_HREF_MARKER = "#highlight:1";

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function reactChildrenToText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(reactChildrenToText).join("");
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: unknown } }).props;
    return reactChildrenToText(props?.children);
  }
  return "";
}

const WIKI_SANITIZE_SCHEMA = {
  ...defaultSchema,
  clobberPrefix: "",
};

/**
 * Converts Obsidian-style [[Note Title]] and ==highlight== outside code blocks/inline code
 * into safe Markdown hash links rendered interactively by ReactMarkdown.
 */
function preprocessMarkdownDecorations(markdown: string): string {
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      const withLinks = segment.replace(/\[\[([^\]\n]+)\]\]/g, (_match, rawTitle) => {
        const title = String(rawTitle).trim();
        if (!title) return "";
        const safeLabel = title.replace(/[\[\]]/g, "");
        return `[${safeLabel}](${WIKI_LINK_HREF_PREFIX}${encodeURIComponent(title)})`;
      });
      return withLinks.replace(/==([^=\n]+)==/g, (_match, rawText) => {
        const safeLabel = String(rawText).replace(/[\[\]]/g, "");
        return `[${safeLabel}](${HIGHLIGHT_HREF_MARKER})`;
      });
    })
    .join("");
}
