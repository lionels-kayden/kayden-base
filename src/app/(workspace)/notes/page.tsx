"use client";

import { useState, useEffect, useMemo, useRef, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { useAuthUser } from "@/features/auth";
import { enqueueOfflineMutation } from "@/lib/offline/sync-engine";
import {
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  appendStoredItem,
} from "@/lib/offline/local-persistence";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  getNotesBootstrapAction,
  type NotesBootstrapPayload,
} from "@/features/workspace/bootstrap-actions";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import { createPersonalTaskAction } from "@/features/calendar/actions";
import {
  NotesNavigationRail,
  SecondBrainWorkspaceView,
} from "@/features/notes/components/notes-navigation-rail";
import { NotesFeedList } from "@/features/notes/components/notes-feed-list";
import { useSecondBrain } from "@/features/notes/hooks/use-second-brain";
import { generateDemoNotebooks, generateDemoNotes } from "@/features/notes/demo-seed";
import {
  buildNoteFromTemplate,
  NoteTemplateId,
  parseImportedMarkdown,
} from "@/features/notes/utils/second-brain-utils";
import type { ClipUrlOptions } from "@/features/notes/components/web-clipper-modal";
import {
  saveNoteAction,
  deleteNoteAction,
  togglePinNoteAction,
  createNotebookAction,
  updateNotebookAction,
  deleteNotebookAction,
  clipWebUrlWithAiAction,
  askSecondBrainRagAction,
  addNoteAttachmentAction,
  deleteNoteAttachmentAction,
} from "@/features/notes/actions";

const MarkdownNoteEditor = dynamic(
  () =>
    import("@/features/notes/components/markdown-note-editor").then(
      (m) => m.MarkdownNoteEditor
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex-1 rounded-xl border border-border/60 bg-card/40 animate-pulse min-h-[320px]" />
    ),
  }
);
import type {
  CreateNoteInput,
  CreateNotebookInput,
  CreateAttachmentInput,
  RagQueryInput,
} from "@/features/notes/schemas";
import {
  KanbanCard,
  CRMContact,
  RagCitation,
  TransactionWithDetails,
  NoteWithDetails,
  NotebookWithNotesCount,
  Project,
} from "@/types/database.types";
import { toast } from "sonner";

const WebClipperModal = dynamic(
  () =>
    import("@/features/notes/components/web-clipper-modal").then(
      (m) => m.WebClipperModal
    ),
  { ssr: false }
);

const SecondBrainRagDrawer = dynamic(
  () =>
    import("@/features/notes/components/second-brain-rag-drawer").then(
      (m) => m.SecondBrainRagDrawer
    ),
  { ssr: false }
);

const KnowledgeGraphView = dynamic(
  () =>
    import("@/features/notes/components/knowledge-graph-view").then(
      (m) => m.KnowledgeGraphView
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
        Đang dựng bản đồ tri thức 2D...
      </div>
    ),
  }
);

function NotesPageContent() {
  const { user } = useAuthUser();
  const isDemo = isLocalDemoMode();
  const searchParams = useSearchParams();
  const deepLinkedNoteId = searchParams.get("noteId");

  const [workspaceView, setWorkspaceView] = useState<SecondBrainWorkspaceView>("studio");
  const [mobilePane, setMobilePane] = useState<"list" | "editor">(
    deepLinkedNoteId ? "editor" : "list"
  );
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const handledNoteIdRef = useRef<string | null>(null);
  const [ragDrawerOpen, setRagDrawerOpen] = useState(false);
  const [webClipperOpen, setWebClipperOpen] = useState(false);
  const [ragMounted, setRagMounted] = useState(false);
  const [linkedProjects, setLinkedProjects] = useState<Pick<Project, "id" | "name" | "color">[]>([]);
  const [linkedCards, setLinkedCards] = useState<Pick<KanbanCard, "id" | "title">[]>([]);
  const [linkedContacts, setLinkedContacts] = useState<Pick<CRMContact, "id" | "full_name">[]>([]);

  // Auto-open right context inspector on wide desktop screens (>= 1536px) so 1366px laptops keep spacious split canvas
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 1536) {
      setInspectorOpen(true);
    }
  }, []);

  const initialDemoNotes = useMemo(() => (isDemo ? generateDemoNotes() : []), [isDemo]);
  const initialDemoNotebooks = useMemo(() => (isDemo ? generateDemoNotebooks() : []), [isDemo]);

  // Hook for Second Brain State & Filter Engine
  const {
    notes,
    setNotes,
    notebooks,
    setNotebooks,
    activeNoteId,
    setActiveNoteId,
    activeNote,
    filteredNotes,
    searchSnippetsById,
    allTagsWithCounts,
    journalDatesSet,
    resurfaceCandidate,
    shuffleResurface,
    selectedNotebookId,
    setSelectedNotebookId,
    selectedTag,
    setSelectedTag,
    selectedNoteType,
    setSelectedNoteType,
    onlyPinned,
    setOnlyPinned,
    showArchived,
    setShowArchived,
    searchTerm,
    setSearchTerm,
    sortBy,
    setSortBy,
    openDailyJournal,
  } = useSecondBrain({
    initialNotes: initialDemoNotes,
    initialNotebooks: initialDemoNotebooks,
    isDemo,
  });

  // Derive live note counts per notebook
  const notebooksWithLiveCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    notes.forEach((n) => {
      if (n.notebook_id && !n.is_archived) {
        counts[n.notebook_id] = (counts[n.notebook_id] || 0) + 1;
      }
    });
    return notebooks.map((nb) => ({
      ...nb,
      notes_count: counts[nb.id] || 0,
    }));
  }, [notebooks, notes]);

  // Deep-link note selection from Global Search (?noteId=...)
  useEffect(() => {
    if (!deepLinkedNoteId) {
      handledNoteIdRef.current = null;
      return;
    }
    if (
      handledNoteIdRef.current !== deepLinkedNoteId &&
      notes.some((n) => n.id === deepLinkedNoteId)
    ) {
      handledNoteIdRef.current = deepLinkedNoteId;
      setWorkspaceView("studio");
      setActiveNoteId(deepLinkedNoteId);
      setMobilePane("editor");
    }
  }, [deepLinkedNoteId, notes, setActiveNoteId]);

  // Initial Data Fetch + cross-module link targets (single round-trip + SWR cache)
  useEffect(() => {
    if (isDemo) {
      const demoProjects = peekStoredItem<Project[]>(DEMO_STORAGE_KEYS.BOARDS_PROJECTS, []);
      const demoCards = peekStoredItem<KanbanCard[]>(DEMO_STORAGE_KEYS.BOARDS_CARDS, []);
      const demoContacts = peekStoredItem<CRMContact[]>(DEMO_STORAGE_KEYS.CRM_CONTACTS, []);
      setLinkedProjects(
        demoProjects.map((p) => ({ id: p.id, name: p.name, color: p.color }))
      );
      setLinkedCards(demoCards.map((c) => ({ id: c.id, title: c.title })));
      setLinkedContacts(
        demoContacts.map((ct) => ({ id: ct.id, full_name: ct.full_name }))
      );
      return;
    }

    const cached =
      getWorkspaceCache<NotesBootstrapPayload>(user?.id, "notes") ??
      readWorkspaceDiskCache<NotesBootstrapPayload>(user?.id, "notes");
    if (cached) {
      setNotebooks(cached.notebooks);
      setNotes(cached.notes);
      setActiveNoteId((prev) => prev || (cached.notes.length > 0 ? cached.notes[0].id : null));
      setLinkedProjects(cached.linkedProjects);
      setLinkedCards(cached.linkedCards);
      setLinkedContacts(cached.linkedContacts);
    }

    let cancelled = false;
    async function loadNotesBootstrap() {
      try {
        const res = await fetchRustBootstrapWithFallback<NotesBootstrapPayload>(
          "/api/v1/bootstrap/notes",
          () => getNotesBootstrapAction()
        );
        if (cancelled) return;
        if (res.success && res.data) {
          const d = res.data;
          setNotebooks(d.notebooks);
          setNotes(d.notes);
          setActiveNoteId((prev) => prev || (d.notes.length > 0 ? d.notes[0].id : null));
          setLinkedProjects(d.linkedProjects);
          setLinkedCards(d.linkedCards);
          setLinkedContacts(d.linkedContacts);
          setWorkspaceCache<NotesBootstrapPayload>(user?.id, "notes", d);
        } else if (res.error) {
          toast.error(res.error);
        }
      } catch {
        if (!cancelled) {
          toast.error("Không thể tải dữ liệu Second Brain.");
        }
      }
    }

    loadNotesBootstrap();
    return () => {
      cancelled = true;
    };
  }, [isDemo, user?.id, setNotebooks, setNotes, setActiveNoteId]);

  // Convert Markdown checklist item directly to a Personal Task (Calendar Backlog)
  const handleConvertChecklistToTask = async (
    taskTitle: string,
    projectId?: string | null
  ) => {
    const cleanTitle = taskTitle.trim();
    if (!cleanTitle) return;

    if (isDemo) {
      const nowIso = new Date().toISOString();
      appendStoredItem(
        DEMO_STORAGE_KEYS.CALENDAR_TASKS,
        {
          id: `task-note-${Date.now()}`,
          user_id: "demo-user",
          project_id: projectId || null,
          title: cleanTitle,
          description: activeNote ? `Trích xuất từ ghi chú: ${activeNote.title}` : "",
          status: "todo",
          priority: "medium",
          due_date: null,
          reminder_at: null,
          estimated_minutes: 30,
          is_recurring: false,
          recurrence_rule: null,
          google_calendar_event_id: null,
          completed_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        true
      );
      toast.success(`Đã đẩy "${cleanTitle}" vào danh sách Công việc!`);
      return;
    }

    const res = await createPersonalTaskAction({
      title: cleanTitle,
      description: activeNote ? `Trích xuất từ ghi chú: ${activeNote.title}` : "",
      project_id: projectId || null,
      status: "todo",
      priority: "medium",
      estimated_minutes: 30,
      is_recurring: false,
    });

    if (res.success) {
      toast.success(`Đã đẩy "${cleanTitle}" vào Công việc của bạn!`);
    } else {
      toast.error(res.error || "Không thể tạo công việc từ checklist.");
    }
  };

  // Save Note (Create or Update)
  const handleSaveNote = async (data: CreateNoteInput, noteId?: string): Promise<boolean> => {
    const words = data.content.trim() ? data.content.trim().split(/\s+/).length : 0;
    const cleanExcerpt =
      data.excerpt ||
      data.content
        .replace(/#+\s+/g, "")
        .replace(/[*_~`]/g, "")
        .slice(0, 160)
        .trim();

    if (isDemo) {
      if (noteId) {
        setNotes((prev) =>
          prev.map((n) =>
            n.id === noteId
              ? {
                ...n,
                ...data,
                excerpt: cleanExcerpt,
                word_count: words,
                updated_at: new Date().toISOString(),
              }
              : n
          )
        );
      } else {
        const createdLocal: NoteWithDetails = {
          id: `note-${Date.now()}`,
          user_id: "demo-user",
          notebook_id: data.notebook_id || null,
          project_id: data.project_id || null,
          linked_card_id: data.linked_card_id || null,
          linked_contact_id: data.linked_contact_id || null,
          title: data.title,
          content: data.content,
          excerpt: cleanExcerpt,
          note_type: data.note_type,
          journal_date: data.journal_date || null,
          source_url: data.source_url || null,
          tags: data.tags,
          is_pinned: data.is_pinned,
          is_archived: data.is_archived,
          word_count: words,
          embedding: null,
          attached_drive_file_ids: data.attached_drive_file_ids || [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          attachments: [],
        };
        setNotes((prev) => [createdLocal, ...prev]);
        setActiveNoteId(createdLocal.id);
      }
      return true;
    }

    try {
      const isDraft = !noteId || noteId.startsWith("draft-");
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const offlineId = isDraft ? crypto.randomUUID() : noteId!;
        const offlineNow = new Date().toISOString();
        const existingNote = noteId ? notes.find((n) => n.id === noteId) : undefined;
        const offlineNote: NoteWithDetails = {
          id: offlineId,
          user_id: user?.id || "",
          notebook_id: data.notebook_id || null,
          project_id: data.project_id || null,
          linked_card_id: data.linked_card_id || null,
          linked_contact_id: data.linked_contact_id || null,
          title: data.title,
          content: data.content,
          excerpt: cleanExcerpt,
          note_type: data.note_type,
          journal_date: data.journal_date || null,
          source_url: data.source_url || null,
          tags: data.tags,
          is_pinned: data.is_pinned,
          is_archived: data.is_archived,
          word_count: words,
          embedding: null,
          attached_drive_file_ids: data.attached_drive_file_ids || [],
          created_at: existingNote?.created_at || offlineNow,
          updated_at: offlineNow,
          attachments: existingNote?.attachments || [],
        };
        if (noteId) {
          setNotes((prev) => prev.map((n) => (n.id === noteId ? offlineNote : n)));
          if (isDraft) setActiveNoteId(offlineId);
        } else {
          setNotes((prev) => [offlineNote, ...prev]);
          setActiveNoteId(offlineId);
        }
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "notes",
          action: isDraft ? "INSERT" : "UPDATE",
          entityId: offlineId,
          payload: {
            ...data,
            excerpt: cleanExcerpt,
            word_count: words,
            updated_at: offlineNow,
            ...(isDraft ? { created_at: offlineNow } : {}),
          },
        });
        toast.info("Đang ngoại tuyến — đã lưu ghi chú vào hàng đợi đồng bộ!");
        return true;
      }

      const res = await saveNoteAction(data, isDraft ? undefined : noteId);
      if (res.success && res.note) {
        if (noteId) {
          setNotes((prev) => prev.map((n) => (n.id === noteId ? res.note! : n)));
          if (isDraft) {
            setActiveNoteId(res.note.id);
          }
        } else {
          setNotes((prev) => [res.note!, ...prev]);
          setActiveNoteId(res.note.id);
        }
        return true;
      } else {
        toast.error(res.error || "Không thể lưu ghi chú.");
        return false;
      }
    } catch {
      toast.error("Lỗi kết nối khi lưu ghi chú.");
      return false;
    }
  };

  const handleDeleteNote = async (noteId: string, deleteFromDrive: boolean) => {
    const isDraft = noteId.startsWith("draft-");
    if (isDemo || isDraft) {
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      toast.success(
        deleteFromDrive
          ? "Đã xóa ghi chú và tệp trên Google Drive!"
          : "Đã xóa ghi chú khỏi Second Brain!"
      );
      return;
    }

    try {
      const res = await deleteNoteAction(noteId, deleteFromDrive);
      if (res.success) {
        setNotes((prev) => prev.filter((n) => n.id !== noteId));
        toast.success(
          deleteFromDrive
            ? "Đã xóa ghi chú và tệp trên Google Drive!"
            : "Đã xóa ghi chú khỏi Second Brain!"
        );
      } else {
        toast.error(res.error || "Không thể xóa ghi chú.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa ghi chú.");
    }
  };

  const handleToggleArchive = async (noteId: string, isArchived: boolean) => {
    const targetNote = notes.find((n) => n.id === noteId);
    if (!targetNote) return;

    const ok = await handleSaveNote(
      {
        title: targetNote.title,
        content: targetNote.content,
        notebook_id: targetNote.notebook_id || null,
        project_id: targetNote.project_id || null,
        linked_card_id: targetNote.linked_card_id || null,
        linked_contact_id: targetNote.linked_contact_id || null,
        tags: targetNote.tags,
        is_pinned: isArchived ? false : targetNote.is_pinned,
        is_archived: isArchived,
        note_type: targetNote.note_type,
        journal_date: targetNote.journal_date,
        source_url: targetNote.source_url,
      },
      noteId
    );
    if (ok) {
      toast.success(
        isArchived ? "Đã chuyển ghi chú vào mục Lưu trữ." : "Đã khôi phục ghi chú!"
      );
    }
  };

  const handleTogglePin = async (noteId: string, isPinned: boolean) => {
    const isDraft = noteId.startsWith("draft-");
    const targetNote = notes.find((n) => n.id === noteId);

    setNotes((prev) =>
      prev.map((n) => (n.id === noteId ? { ...n, is_pinned: isPinned } : n))
    );

    if (isDemo) {
      toast.success(isPinned ? "Đã ghim ghi chú!" : "Đã bỏ ghim ghi chú!");
      return;
    }

    if (isDraft) {
      if (!targetNote || !targetNote.title.trim()) {
        toast.info("Hãy đặt tiêu đề cho bản nháp để lưu và ghim lên hệ thống.");
        return;
      }
      const savedOk = await handleSaveNote(
        {
          title: targetNote.title.trim(),
          content: targetNote.content,
          notebook_id: targetNote.notebook_id || null,
          project_id: targetNote.project_id || null,
          linked_card_id: targetNote.linked_card_id || null,
          linked_contact_id: targetNote.linked_contact_id || null,
          tags: targetNote.tags,
          is_pinned: isPinned,
          is_archived: targetNote.is_archived || false,
          note_type: targetNote.note_type,
          journal_date: targetNote.journal_date,
          source_url: targetNote.source_url,
        },
        noteId
      );
      if (savedOk) {
        toast.success(isPinned ? "Đã lưu và ghim ghi chú!" : "Đã bỏ ghim ghi chú!");
      }
      return;
    }

    try {
      const res = await togglePinNoteAction(noteId, isPinned);
      if (res.success) {
        toast.success(isPinned ? "Đã ghim ghi chú!" : "Đã bỏ ghim ghi chú!");
      } else {
        setNotes((prev) =>
          prev.map((n) => (n.id === noteId ? { ...n, is_pinned: !isPinned } : n))
        );
        toast.error(res.error || "Không thể cập nhật trạng thái ghim.");
      }
    } catch {
      setNotes((prev) =>
        prev.map((n) => (n.id === noteId ? { ...n, is_pinned: !isPinned } : n))
      );
      toast.error("Lỗi kết nối khi ghim ghi chú.");
    }
  };

  const handleCreateFromTemplate = (templateId: NoteTemplateId) => {
    if (templateId === "daily_journal") {
      openDailyJournal();
      setWorkspaceView("studio");
      setMobilePane("editor");
      return;
    }

    const tpl = buildNoteFromTemplate(templateId);
    const newNote: NoteWithDetails = {
      id: isDemo ? `note-${Date.now()}` : `draft-note-${Date.now()}`,
      user_id: isDemo ? "demo-user" : "current-user",
      notebook_id: selectedNotebookId || null,
      project_id: null,
      linked_card_id: null,
      linked_contact_id: null,
      title: tpl.title,
      content: tpl.content,
      excerpt: tpl.content.slice(0, 120),
      note_type: tpl.note_type,
      journal_date: tpl.journal_date,
      source_url: null,
      tags: tpl.tags,
      is_pinned: false,
      is_archived: false,
      word_count: tpl.content.trim().split(/\s+/).length,
      embedding: null,
      attached_drive_file_ids: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      attachments: [],
    };

    setNotes((prev) => [newNote, ...prev]);
    setActiveNoteId(newNote.id);
    setWorkspaceView("studio");
    setMobilePane("editor");
  };

  const handleQuickCapture = async (quickText: string) => {
    const cleanTitle = quickText.slice(0, 120).trim();
    if (!cleanTitle) return;

    const ok = await handleSaveNote({
      title: cleanTitle,
      content: `# ${cleanTitle}\n\n- Ý tưởng ghi nhanh từ Inbox\n`,
      notebook_id: selectedNotebookId || null,
      project_id: null,
      linked_card_id: null,
      linked_contact_id: null,
      note_type: "note",
      journal_date: null,
      source_url: null,
      tags: ["quick-note"],
      is_pinned: false,
      is_archived: false,
    });

    if (ok) {
      setWorkspaceView("studio");
      toast.success("Đã lưu nhanh ý tưởng vào Second Brain!");
    }
  };

  const handleImportMarkdownFile = async (fileOrFiles: File | File[]) => {
    const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
    if (files.length === 0) return;

    let importedCount = 0;
    for (const file of files) {
      try {
        const raw = await file.text();
        const parsed = parseImportedMarkdown(file.name, raw);
        const ok = await handleSaveNote({
          title: parsed.title,
          content: parsed.content,
          notebook_id: selectedNotebookId || null,
          project_id: null,
          linked_card_id: null,
          linked_contact_id: null,
          note_type: "note",
          journal_date: null,
          source_url: null,
          tags: parsed.tags,
          is_pinned: false,
          is_archived: false,
        });
        if (ok) importedCount++;
      } catch {
        // continue remaining files
      }
    }

    if (importedCount > 0) {
      setWorkspaceView("studio");
      setMobilePane("editor");
      toast.success(
        files.length === 1
          ? `Đã nhập tệp "${files[0].name}" thành công!`
          : `Đã nhập ${importedCount}/${files.length} tệp Markdown vào Second Brain!`
      );
    } else {
      toast.error("Không thể đọc tệp Markdown đã chọn.");
    }
  };

  const handleExportObsidianZip = async () => {
    if (notes.length === 0) {
      toast.info("Chưa có ghi chú nào để xuất.");
      return;
    }
    const { exportNotesAsObsidianZip } = await import(
      "@/features/notes/utils/obsidian-bundle"
    );
    exportNotesAsObsidianZip(notes, notebooksWithLiveCounts);
    toast.success(`Đã xuất gói Obsidian (${notes.length} ghi chú)!`);
  };

  const handleCreateWikiLinkedNote = async (wikiTitle: string) => {
    const cleanTitle = wikiTitle.trim();
    if (!cleanTitle) return;
    const ok = await handleSaveNote({
      title: cleanTitle,
      content: `# ${cleanTitle}\n\nLiên kết từ [[${activeNote?.title || "Second Brain"}]]\n\n`,
      notebook_id: selectedNotebookId || null,
      project_id: null,
      linked_card_id: null,
      linked_contact_id: null,
      note_type: "note",
      journal_date: null,
      source_url: null,
      tags: [],
      is_pinned: false,
      is_archived: false,
    });
    if (ok) {
      setWorkspaceView("studio");
      setMobilePane("editor");
      toast.success(`Đã tạo ghi chú mới "${cleanTitle}"!`);
    }
  };

  const handleSaveNotebook = async (data: CreateNotebookInput, id?: string) => {
    if (isDemo) {
      if (id) {
        setNotebooks((prev) =>
          prev.map((nb) =>
            nb.id === id
              ? {
                  ...nb,
                  name: data.name,
                  icon: data.icon,
                  color: data.color,
                  is_default: data.is_default,
                  updated_at: new Date().toISOString(),
                }
              : nb
          )
        );
        toast.success("Đã cập nhật sổ tay!");
        return;
      }
      const newNb: NotebookWithNotesCount = {
        id: `nb-${Date.now()}`,
        user_id: "demo-user",
        name: data.name,
        icon: data.icon,
        color: data.color,
        is_default: data.is_default,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        notes_count: 0,
      };
      setNotebooks((prev) => [...prev, newNb]);
      toast.success("Đã tạo sổ tay mới!");
      return;
    }

    try {
      if (id) {
        const res = await updateNotebookAction({
          id,
          name: data.name,
          icon: data.icon,
          color: data.color,
          is_default: data.is_default,
        });
        if (res.success) {
          setNotebooks((prev) =>
            prev.map((nb) =>
              nb.id === id
                ? {
                    ...nb,
                    name: data.name,
                    icon: data.icon,
                    color: data.color,
                    is_default: data.is_default,
                    updated_at: new Date().toISOString(),
                  }
                : nb
            )
          );
          toast.success("Đã cập nhật sổ tay!");
        } else {
          toast.error(res.error || "Không thể cập nhật sổ tay.");
        }
        return;
      }

      const res = await createNotebookAction(data);
      if (res.success && res.notebook) {
        setNotebooks((prev) => [...prev, { ...res.notebook!, notes_count: 0 }]);
        toast.success("Đã tạo sổ tay mới!");
      } else {
        toast.error(res.error || "Không thể tạo sổ tay mới.");
      }
    } catch {
      toast.error(id ? "Lỗi kết nối khi cập nhật sổ tay." : "Lỗi kết nối khi tạo sổ tay.");
    }
  };

  const handleDeleteNotebook = async (id: string) => {
    if (!confirm("Bạn có chắc chắn muốn xóa sổ tay này?")) return;

    if (isDemo) {
      setNotebooks((prev) => prev.filter((nb) => nb.id !== id));
      setNotes((prev) =>
        prev.map((n) => (n.notebook_id === id ? { ...n, notebook_id: null } : n))
      );
      if (selectedNotebookId === id) setSelectedNotebookId(null);
      toast.success("Đã xóa sổ tay!");
      return;
    }

    try {
      const res = await deleteNotebookAction(id);
      if (res.success) {
        setNotebooks((prev) => prev.filter((nb) => nb.id !== id));
        setNotes((prev) =>
          prev.map((n) => (n.notebook_id === id ? { ...n, notebook_id: null } : n))
        );
        if (selectedNotebookId === id) setSelectedNotebookId(null);
        toast.success("Đã xóa sổ tay!");
      } else {
        toast.error(res.error || "Không thể xóa sổ tay.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa sổ tay.");
    }
  };

  const handleClipUrl = async (
    url: string,
    rawContent?: string,
    notebookId?: string,
    options?: ClipUrlOptions
  ): Promise<NoteWithDetails | null> => {
    const mode = options?.mode || (isDemo ? "quick" : "ai");

    if (mode === "quick" || isDemo) {
      const resolvedTitle =
        options?.customTitle?.trim() || `Web Clip: ${url.replace(/^https?:\/\//, "").slice(0, 120)}`;
      const mergedTags = Array.from(
        new Set(["web-clip", "doc-sau", ...(options?.customTags || [])])
      );
      const bodySnippet =
        rawContent || "Liên kết được lưu nhanh vào Second Brain để đọc và tổng hợp sau.";
      const markdownContent = `# ${resolvedTitle}\n\n> 🔗 **Nguồn gốc:** [${url}](${url})\n\n## 💡 Ghi chú & Trích đoạn\n${bodySnippet}\n\n## 🏷️ Nhãn phân loại\n${mergedTags.map((t) => `#${t}`).join(" ")}`;

      if (isDemo) {
        const clippedNote: NoteWithDetails = {
          id: `clip-${Date.now()}`,
          user_id: "demo-user",
          notebook_id: notebookId || null,
          project_id: null,
          linked_card_id: null,
          linked_contact_id: null,
          title: resolvedTitle,
          content: markdownContent,
          excerpt: bodySnippet.slice(0, 160),
          note_type: "web_clip",
          journal_date: null,
          source_url: url,
          tags: mergedTags,
          is_pinned: false,
          is_archived: false,
          word_count: bodySnippet.split(/\s+/).length + 25,
          embedding: null,
          attached_drive_file_ids: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          attachments: [],
        };
        setNotes((prev) => [clippedNote, ...prev]);
        setActiveNoteId(clippedNote.id);
        setWorkspaceView("studio");
        setMobilePane("editor");
        return clippedNote;
      }

      // Production Quick Clip: saves directly via saveNoteAction with ZERO LLM calls
      const res = await saveNoteAction({
        title: resolvedTitle,
        content: markdownContent,
        excerpt: bodySnippet.slice(0, 160),
        notebook_id: notebookId || null,
        project_id: null,
        linked_card_id: null,
        linked_contact_id: null,
        note_type: "web_clip",
        journal_date: null,
        source_url: url,
        tags: mergedTags,
        is_pinned: false,
        is_archived: false,
      });

      if (res.success && res.note) {
        setNotes((prev) => [res.note!, ...prev]);
        setActiveNoteId(res.note.id);
        setWorkspaceView("studio");
        setMobilePane("editor");
        return res.note;
      }
      toast.error(res.error || "Không thể lưu liên kết web.");
      return null;
    }

    const res = await clipWebUrlWithAiAction({
      url,
      raw_content: rawContent,
      target_notebook_id: notebookId || null,
    });

    if (res.success && res.note) {
      let finalNote = res.note;
      if (options?.customTags && options.customTags.length > 0) {
        const mergedTags = Array.from(
          new Set([...(res.note.tags || []), ...options.customTags])
        );
        const tagRes = await saveNoteAction(
          {
            title: res.note.title,
            content: res.note.content,
            excerpt: res.note.excerpt,
            notebook_id: res.note.notebook_id,
            project_id: res.note.project_id,
            linked_card_id: res.note.linked_card_id,
            linked_contact_id: res.note.linked_contact_id,
            tags: mergedTags,
            is_pinned: res.note.is_pinned,
            is_archived: res.note.is_archived,
            note_type: res.note.note_type,
            journal_date: res.note.journal_date,
            source_url: res.note.source_url,
          },
          res.note.id
        );
        if (tagRes.success && tagRes.note) {
          finalNote = tagRes.note;
        }
      }
      setNotes((prev) => [finalNote, ...prev]);
      setActiveNoteId(finalNote.id);
      setWorkspaceView("studio");
      setMobilePane("editor");
      return finalNote;
    }

    toast.error(res.error || "Không thể chắt lọc bài viết từ URL này.");
    return null;
  };

  const handleAskRag = async (
    input: RagQueryInput
  ): Promise<{ answer: string; citations: RagCitation[] } | null> => {
    if (isDemo) {
      const stopWords = new Set([
        "là", "gì", "của", "và", "các", "những", "cho", "về", "với", "trong", "đã", "có",
        "tôi", "bạn", "hãy", "tìm", "lại", "tóm", "tắt", "tổng", "hợp", "nào", "này",
      ]);
      const tokens = input.query
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stopWords.has(w));

      const matchedNotes = notes
        .map((n) => {
          const hay = `${n.title} ${n.content} ${n.tags.join(" ")}`.toLowerCase();
          const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 1 : acc), 0);
          return { note: n, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 4);

      const matchedCards = input.include_cards
        ? (
            (peekStoredItem<KanbanCard[]>(DEMO_STORAGE_KEYS.BOARDS_CARDS, []) ||
              linkedCards) as Array<Pick<KanbanCard, "id" | "title"> & { description?: string | null }>
          )
            .map((c) => {
              const hay = `${c.title} ${c.description || ""}`.toLowerCase();
              const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 1 : acc), 0);
              return { card: c, score };
            })
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3)
        : [];

      const matchedContacts = input.include_contacts
        ? (
            (peekStoredItem<CRMContact[]>(DEMO_STORAGE_KEYS.CRM_CONTACTS, []) ||
              linkedContacts) as Array<
              Pick<CRMContact, "id" | "full_name"> & {
                company?: string | null;
                notes_and_preferences?: string | null;
              }
            >
          )
            .map((c) => {
              const hay = `${c.full_name} ${c.company || ""} ${c.notes_and_preferences || ""}`.toLowerCase();
              const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 1 : acc), 0);
              return { contact: c, score };
            })
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3)
        : [];

      const matchedTxs = input.include_finance
        ? peekStoredItem<TransactionWithDetails[]>(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, [])
            .map((tx) => {
              const hay = `${tx.merchant_or_payee || ""} ${tx.note || ""} ${tx.category?.name || ""} ${tx.amount} ${tx.currency}`.toLowerCase();
              const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 1 : acc), 0);
              return { tx, score };
            })
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3)
        : [];

      const citations: RagCitation[] = [
        ...matchedNotes.map(({ note }) => ({
          id: note.id,
          title: note.title,
          type: "note" as const,
          excerpt: note.excerpt || note.content.slice(0, 140),
          url: note.source_url || undefined,
        })),
        ...matchedCards.map(({ card }) => ({
          id: card.id,
          title: card.title,
          type: "card" as const,
          excerpt: card.description?.slice(0, 120) || "Thẻ công việc 4gaBoards",
        })),
        ...matchedContacts.map(({ contact }) => ({
          id: contact.id,
          title: contact.full_name,
          type: "contact" as const,
          excerpt: contact.company || "Liên hệ CRM & Network",
        })),
        ...matchedTxs.map(({ tx }) => ({
          id: tx.id,
          title: tx.merchant_or_payee || tx.note || tx.category?.name || "Giao dịch Tài chính",
          type: "transaction" as const,
          excerpt: `${tx.type === "income" ? "+" : "-"}${Number(tx.amount).toLocaleString("vi-VN")} ${tx.currency}`,
        })),
      ].slice(0, input.match_count || 8);

      if (citations.length === 0) {
        return {
          answer: `Tôi đã tìm trong **${notes.length} ghi chú** cùng các phân hệ đang bật (${
            [
              input.include_cards ? "4gaBoards" : null,
              input.include_finance ? "Finance" : null,
              input.include_contacts ? "CRM" : null,
            ]
              .filter(Boolean)
              .join(", ") || "chỉ Ghi chú"
          }) nhưng chưa thấy nội dung nào khớp với *"**${input.query}**"*.\n\n**Gợi ý:** Thử hỏi về *AES-256*, *RAG*, *4gaBoards*, *chi tiêu*, hoặc *Nhật ký*.`,
          citations: [],
        };
      }

      const summarySections: string[] = [];
      if (matchedNotes.length > 0) {
        summarySections.push(
          `**Ghi chú liên quan:**\n${matchedNotes
            .map(({ note }) => `- **${note.title}**: ${note.excerpt || note.content.slice(0, 140)}`)
            .join("\n")}`
        );
      }
      if (matchedCards.length > 0) {
        summarySections.push(
          `**Thẻ 4gaBoards:**\n${matchedCards
            .map(({ card }) => `- **${card.title}**`)
            .join("\n")}`
        );
      }
      if (matchedContacts.length > 0) {
        summarySections.push(
          `**Đối tác CRM:**\n${matchedContacts
            .map(({ contact }) => `- **${contact.full_name}**${contact.company ? ` (${contact.company})` : ""}`)
            .join("\n")}`
        );
      }
      if (matchedTxs.length > 0) {
        summarySections.push(
          `**Giao dịch Tài chính:**\n${matchedTxs
            .map(({ tx }) => `- **${tx.merchant_or_payee || tx.note || tx.category?.name || "Giao dịch"}**: ${Number(tx.amount).toLocaleString("vi-VN")} ${tx.currency}`)
            .join("\n")}`
        );
      }

      return {
        answer: `Đã tìm thấy **${citations.length} nguồn dữ liệu** khớp với *"**${input.query}**"*:\n\n${summarySections.join("\n\n")}\n\nBấm vào các **Nguồn trích dẫn** bên dưới để mở thẳng mục tương ứng.`,
        citations,
      };
    }

    try {
      const res = await askSecondBrainRagAction(input);
      if (res.success && res.answer) {
        return {
          answer: res.answer,
          citations: res.citations || [],
        };
      }
      if (res.error) toast.error(res.error);
      return null;
    } catch {
      return null;
    }
  };

  const handleAddAttachment = async (input: CreateAttachmentInput): Promise<boolean> => {
    if (isDemo) {
      const localAtt = {
        id: `att-${Date.now()}`,
        note_id: input.note_id,
        user_id: "demo-user",
        file_name: input.file_name,
        file_type: input.file_type,
        file_size: input.file_size,
        drive_file_id: input.drive_file_id || null,
        file_url: input.file_url,
        created_at: new Date().toISOString(),
      };
      setNotes((prev) =>
        prev.map((n) => {
          if (n.id !== input.note_id) return n;
          const nextDriveIds =
            localAtt.drive_file_id && !n.attached_drive_file_ids.includes(localAtt.drive_file_id)
              ? [...n.attached_drive_file_ids, localAtt.drive_file_id]
              : n.attached_drive_file_ids;
          return {
            ...n,
            attached_drive_file_ids: nextDriveIds,
            attachments: [...n.attachments, localAtt],
          };
        })
      );
      return true;
    }

    if (input.note_id.startsWith("draft-")) {
      toast.warning("Vui lòng lưu ghi chú trước khi đính kèm tệp.");
      return false;
    }

    try {
      const res = await addNoteAttachmentAction(input);
      if (res.success && res.attachment) {
        setNotes((prev) =>
          prev.map((n) => {
            if (n.id !== input.note_id) return n;
            const dfId = res.attachment!.drive_file_id;
            const nextDriveIds =
              dfId && !n.attached_drive_file_ids.includes(dfId)
                ? [...n.attached_drive_file_ids, dfId]
                : n.attached_drive_file_ids;
            return {
              ...n,
              attached_drive_file_ids: nextDriveIds,
              attachments: [...n.attachments, res.attachment!],
            };
          })
        );
        return true;
      } else {
        toast.error(res.error || "Không thể thêm tệp đính kèm.");
        return false;
      }
    } catch {
      toast.error("Lỗi kết nối khi thêm tệp đính kèm.");
      return false;
    }
  };

  const handleDeleteAttachment = async (
    attachmentId: string,
    deleteFromDrive: boolean
  ) => {
    const removeAttachmentLocally = () => {
      setNotes((prev) =>
        prev.map((n) => {
          const removed = n.attachments.find((a) => a.id === attachmentId);
          if (!removed) return n;
          return {
            ...n,
            attached_drive_file_ids: removed.drive_file_id
              ? n.attached_drive_file_ids.filter((id) => id !== removed.drive_file_id)
              : n.attached_drive_file_ids,
            attachments: n.attachments.filter((a) => a.id !== attachmentId),
          };
        })
      );
    };

    if (isDemo) {
      removeAttachmentLocally();
      toast.success(
        deleteFromDrive
          ? "Đã xóa tệp đính kèm và dọn dẹp Google Drive!"
          : "Đã xóa tệp đính kèm khỏi ghi chú!"
      );
      return;
    }

    try {
      const res = await deleteNoteAttachmentAction(attachmentId, deleteFromDrive);
      if (res.success) {
        removeAttachmentLocally();
        toast.success(
          deleteFromDrive
            ? "Đã xóa tệp đính kèm và dọn dẹp Google Drive!"
            : "Đã xóa tệp đính kèm khỏi ghi chú!"
        );
      } else {
        toast.error(res.error || "Không thể xóa tệp đính kèm.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa tệp đính kèm.");
    }
  };

  const showLeftPanels = !zenMode && !panelsCollapsed;

  return (
    <div className="flex flex-col md:flex-row flex-1 h-[calc(100dvh-6rem)] md:h-[calc(100dvh-3rem)] overflow-hidden rounded-xl border bg-background shadow-xs -mx-4 sm:mx-0">
      {/* Pane 1 + Pane 2: Rail & Feed List */}
      {showLeftPanels && (
        <div
          className={`${
            workspaceView === "graph"
              ? "flex md:flex"
              : mobilePane === "list"
              ? "flex flex-col md:flex-row flex-1 md:flex-initial min-h-0"
              : "hidden md:flex"
          } md:h-full shrink-0 overflow-hidden`}
        >
          <NotesNavigationRail
            allNotes={notes}
            notebooks={notebooksWithLiveCounts}
            allTagsWithCounts={allTagsWithCounts}
            journalDatesSet={journalDatesSet}
            resurfaceCandidate={resurfaceCandidate}
            onShuffleResurface={shuffleResurface}
            onSelectNote={(id) => {
              setActiveNoteId(id);
              setWorkspaceView("studio");
              setMobilePane("editor");
            }}
            workspaceView={workspaceView}
            onChangeWorkspaceView={(view) => {
              setWorkspaceView(view);
              if (view === "studio") setMobilePane("editor");
            }}
            selectedNotebookId={selectedNotebookId}
            onSelectNotebook={(id) => {
              if (id && showArchived) setShowArchived(false);
              setSelectedNotebookId(id);
            }}
            selectedTag={selectedTag}
            onSelectTag={(tag) => {
              if (tag && showArchived) setShowArchived(false);
              setSelectedTag(tag);
            }}
            selectedNoteType={selectedNoteType}
            onSelectNoteType={(type) => {
              if (type && showArchived) setShowArchived(false);
              setSelectedNoteType(type);
            }}
            onlyPinned={onlyPinned}
            onTogglePinned={() => {
              setShowArchived(false);
              setOnlyPinned(!onlyPinned);
            }}
            showArchived={showArchived}
            onToggleArchived={() => {
              setOnlyPinned(false);
              setSelectedNotebookId(null);
              setSelectedTag(null);
              setSelectedNoteType(null);
              setShowArchived(!showArchived);
            }}
            onOpenDailyJournal={(dateStr) => {
              setShowArchived(false);
              openDailyJournal(dateStr);
              setWorkspaceView("studio");
              setMobilePane("editor");
            }}
            onOpenWebClipper={() => setWebClipperOpen(true)}
            onOpenRagDrawer={() => {
              setRagMounted(true);
              setRagDrawerOpen(true);
            }}
            onSaveNotebook={handleSaveNotebook}
            onDeleteNotebook={handleDeleteNotebook}
          />

          {workspaceView === "studio" && (
            <NotesFeedList
              notes={filteredNotes}
              notebooks={notebooksWithLiveCounts}
              activeNoteId={activeNoteId}
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              searchSnippetsById={searchSnippetsById}
              sortBy={sortBy}
              onSortChange={setSortBy}
              onSelectNote={(id) => {
                setActiveNoteId(id);
                setMobilePane("editor");
              }}
              onNewNoteFromTemplate={handleCreateFromTemplate}
              onQuickCapture={handleQuickCapture}
              onImportMarkdownFile={handleImportMarkdownFile}
              onExportObsidianZip={handleExportObsidianZip}
            />
          )}
        </div>
      )}

      {/* Pane 3 + Pane 4: Either 2D Knowledge Graph OR Markdown Writing Canvas + Inspector */}
      {workspaceView === "graph" ? (
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          <KnowledgeGraphView
            notes={notes}
            notebooks={notebooksWithLiveCounts}
            activeNoteId={activeNoteId}
            onOpenNoteInStudio={(id) => {
              setActiveNoteId(id);
              setWorkspaceView("studio");
              setMobilePane("editor");
            }}
            onSelectTagFilter={(tag) => {
              setSelectedTag(tag);
              setWorkspaceView("studio");
              setMobilePane("list");
            }}
          />
        </div>
      ) : (
        <div
          className={`${
            mobilePane === "editor" || !showLeftPanels ? "flex" : "hidden"
          } md:flex flex-1 min-w-0 h-full`}
        >
          <MarkdownNoteEditor
            note={activeNote}
            allNotes={notes}
            notebooks={notebooksWithLiveCounts}
            projects={linkedProjects}
            cards={linkedCards}
            contacts={linkedContacts}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
            onTogglePin={handleTogglePin}
            onToggleArchive={handleToggleArchive}
            onAddAttachment={handleAddAttachment}
            onDeleteAttachment={handleDeleteAttachment}
            onSelectNote={(id) => {
              setActiveNoteId(id);
              setMobilePane("editor");
            }}
            onCreateWikiLinkedNote={handleCreateWikiLinkedNote}
            onConvertChecklistToTask={handleConvertChecklistToTask}
            onBackToList={() => setMobilePane("list")}
            panelsCollapsed={panelsCollapsed}
            onTogglePanels={() => setPanelsCollapsed((v) => !v)}
            zenMode={zenMode}
            onToggleZenMode={() => setZenMode((v) => !v)}
            inspectorOpen={inspectorOpen}
            onToggleInspector={() => setInspectorOpen((v) => !v)}
          />
        </div>
      )}

      {/* Web Clipper Modal (Quick 0-AI & AI modes) */}
      {webClipperOpen && (
        <WebClipperModal
          open={webClipperOpen}
          onOpenChange={setWebClipperOpen}
          notebooks={notebooksWithLiveCounts}
          onClipUrl={handleClipUrl}
        />
      )}

      {/* Second Brain RAG Assistant Drawer */}
      {ragMounted && (
        <SecondBrainRagDrawer
          isOpen={ragDrawerOpen}
          onClose={() => setRagDrawerOpen(false)}
          onAskRag={handleAskRag}
          onSelectNoteCitation={(noteId) => {
            setActiveNoteId(noteId);
            setWorkspaceView("studio");
            setMobilePane("editor");
            setRagDrawerOpen(false);
            toast.info("Đã mở văn bản gốc từ trích dẫn RAG!");
          }}
        />
      )}
    </div>
  );
}

export default function NotesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[calc(100dvh-6rem)] md:h-[calc(100dvh-3rem)] items-center justify-center text-sm text-muted-foreground">
          Đang tải Second Brain Studio...
        </div>
      }
    >
      <NotesPageContent />
    </Suspense>
  );
}
