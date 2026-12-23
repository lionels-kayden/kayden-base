"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuthUser } from "@/features/auth/hooks/use-auth-user";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  dedupeById,
  peekStoredItem,
  setStoredItem,
} from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { enqueueOfflineMutation } from "@/lib/offline/sync-engine";
import { createClient } from "@/lib/supabase/client";
import {
  Project,
  Board,
  KanbanList,
  KanbanCardWithDetails,
  BoardLabel,
  ProjectMemberWithProfile,
  CalendarEvent,
} from "@/types/database.types";
import {
  getWorkspaceCache,
  readWorkspaceDiskCache,
  readWorkspaceUiState,
  saveWorkspaceUiState,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  getBoardsBootstrapAction,
  type BoardsBootstrapPayload,
} from "@/features/workspace/bootstrap-actions";
import { fetchRustBootstrapWithFallback } from "@/lib/rust-api/client";
import {
  getProjectsAction,
  getProjectByIdAction,
  getProjectMembersAction,
  createProjectAction,
  updateProjectAction,
  deleteProjectAction,
  createBoardAction,
  updateBoardAction,
  deleteBoardAction,
  createBoardLabelAction,
  deleteBoardLabelAction,
  createListAction,
  updateListAction,
  deleteListAction,
  createCardAction,
  updateCardPositionAction,
  updateListPositionAction,
  updateCardDetailsAction,
  getBoardCardsAction,
  getCardLocationAction,
  getBoardLabelsAction,
  getBoardListsAction,
} from "@/features/boards/actions";
import { KanbanBoard } from "@/features/boards/components/kanban-board";
import {
  BoardHeaderFilter,
  type BoardFilterState,
} from "@/features/boards/components/board-header-filter";
import { ProjectSidebarSelector } from "@/features/boards/components/project-sidebar-selector";

const BoardTableView = dynamic(
  () =>
    import("@/features/boards/components/board-table-view").then(
      (m) => m.BoardTableView
    ),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl border bg-card/40 p-8 flex items-center justify-center text-xs text-muted-foreground animate-pulse">
        Đang tải chế độ Bảng...
      </div>
    ),
  }
);

const CardDetailModal = dynamic(
  () =>
    import("@/features/boards/components/card-detail-modal").then(
      (m) => m.CardDetailModal
    ),
  { ssr: false }
);

const ProjectMembersModal = dynamic(
  () =>
    import("@/features/boards/components/project-members-modal").then(
      (m) => m.ProjectMembersModal
    ),
  { ssr: false }
);
import { Loader2, Sparkles, FolderPlus, Plus, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { isPast, isToday, isThisWeek, parseISO, addMinutes } from "date-fns";

export default function BoardsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[calc(100vh-140px)] w-full items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <BoardsPageContent />
    </Suspense>
  );
}

function BoardsPageContent() {
  const { user } = useAuthUser();
  const isDemo = isLocalDemoMode();
  const searchParams = useSearchParams();
  const router = useRouter();

  const cachedBoards = useMemo(
    () =>
      !isDemo
        ? getWorkspaceCache<BoardsBootstrapPayload>(user?.id, "boards")
        : undefined,
    [isDemo, user?.id]
  );

  const [isLoading, setIsLoading] = useState(!isDemo && !cachedBoards);
  const [demoProjects, setDemoProjects] = useLocalPersistentState<Project[]>(
    DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
    () => []
  );
  const [demoBoards, setDemoBoards] = useLocalPersistentState<Board[]>(
    DEMO_STORAGE_KEYS.BOARDS_BOARDS,
    () => []
  );
  const [demoLists, setDemoLists] = useLocalPersistentState<KanbanList[]>(
    DEMO_STORAGE_KEYS.BOARDS_LISTS,
    () => []
  );
  const [demoCards, setDemoCards] = useLocalPersistentState<KanbanCardWithDetails[]>(
    DEMO_STORAGE_KEYS.BOARDS_CARDS,
    () => []
  );
  const [demoLabels, setDemoLabels] = useLocalPersistentState<BoardLabel[]>(
    DEMO_STORAGE_KEYS.BOARDS_LABELS,
    () => []
  );
  const [demoMembers, setDemoMembers] = useLocalPersistentState<ProjectMemberWithProfile[]>(
    DEMO_STORAGE_KEYS.BOARDS_MEMBERS,
    () => []
  );

  const [prodProjects, setProdProjects] = useState<Project[]>(() => cachedBoards?.projects ?? []);
  const [prodBoards, setProdBoards] = useState<Board[]>(() => cachedBoards?.boards ?? []);
  const [prodLists, setProdLists] = useState<KanbanList[]>(() => cachedBoards?.lists ?? []);
  const [prodCards, setProdCards] = useState<KanbanCardWithDetails[]>(() => cachedBoards?.cards ?? []);
  const [prodLabels, setProdLabels] = useState<BoardLabel[]>(() => cachedBoards?.labels ?? []);
  const [prodMembers, setProdMembers] = useState<ProjectMemberWithProfile[]>(() => cachedBoards?.members ?? []);

  const projects = isDemo ? demoProjects : prodProjects;
  const setProjects = isDemo ? setDemoProjects : setProdProjects;
  const boards = isDemo ? demoBoards : prodBoards;
  const setBoards = isDemo ? setDemoBoards : setProdBoards;
  const lists = isDemo ? demoLists : prodLists;
  const setLists = isDemo ? setDemoLists : setProdLists;
  const cards = isDemo ? demoCards : prodCards;
  const setCards = isDemo ? setDemoCards : setProdCards;
  const labels = isDemo ? demoLabels : prodLabels;
  const setLabels = isDemo ? setDemoLabels : setProdLabels;
  const members = isDemo ? demoMembers : prodMembers;
  const setMembers = isDemo ? setDemoMembers : setProdMembers;

  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    () => (isDemo ? demoProjects[0]?.id || "" : cachedBoards?.selectedProjectId || "")
  );
  const [selectedBoardId, setSelectedBoardId] = useState<string>(
    () => (isDemo ? demoBoards[0]?.id || "" : cachedBoards?.selectedBoardId || "")
  );
  const [isSwitchingBoard, setIsSwitchingBoard] = useState(false);
  const [isQuickCardDialogOpen, setIsQuickCardDialogOpen] = useState(false);
  const [quickCardTitle, setQuickCardTitle] = useState("");
  const [quickCardListId, setQuickCardListId] = useState("");

  // Reconcile orphaned boards/lists/cards in local mode
  useEffect(() => {
    if (!isDemo) return;
    if (projects.length === 0) return;
    const knownProjectIds = new Set(projects.map((p) => p.id));
    const targetFallbackProjectId = projects[0]?.id;
    if (!targetFallbackProjectId) return;

    setBoards((prev) => {
      const deduped = dedupeById(prev);
      let changed = false;
      const reconciled = deduped.map((b) => {
        if (!b.project_id || !knownProjectIds.has(b.project_id)) {
          changed = true;
          return { ...b, project_id: targetFallbackProjectId };
        }
        return b;
      });
      return changed ? reconciled : deduped.length !== prev.length ? deduped : prev;
    });

    setLists((prev) => {
      const deduped = dedupeById(prev);
      let changed = false;
      const reconciled = deduped.map((l) => {
        if (!l.project_id || !knownProjectIds.has(l.project_id)) {
          changed = true;
          return { ...l, project_id: targetFallbackProjectId };
        }
        return l;
      });
      return changed ? reconciled : deduped.length !== prev.length ? deduped : prev;
    });

    setCards((prev) => {
      const deduped = dedupeById(prev);
      let changed = false;
      const reconciled = deduped.map((c) => {
        if (!c.project_id || !knownProjectIds.has(c.project_id)) {
          changed = true;
          return { ...c, project_id: targetFallbackProjectId };
        }
        return c;
      });
      return changed ? reconciled : deduped.length !== prev.length ? deduped : prev;
    });
  }, [isDemo, projects, setBoards, setLists, setCards]);

  // Derived: boards strictly belonging to the active project
  const projectBoards = useMemo(() => {
    return dedupeById(boards.filter((b) => b.project_id === selectedProjectId));
  }, [boards, selectedProjectId]);

  // Sync selected project: must exist in projects (prefer saved UI project before falling back to [0])
  useEffect(() => {
    if (projects.length > 0) {
      if (!selectedProjectId || !projects.some((p) => p.id === selectedProjectId)) {
        const saved = readWorkspaceUiState<{ projectId?: string }>(user?.id, "boards");
        const preferred =
          saved?.projectId && projects.some((p) => p.id === saved.projectId)
            ? saved.projectId
            : projects[0].id;
        setSelectedProjectId(preferred);
      }
    } else if (!isDemo && !isLoading) {
      setSelectedProjectId("");
    }
  }, [projects, selectedProjectId, user?.id, isDemo, isLoading]);

  // Sync selected board: must belong to the active project's boards (prefer saved UI board before [0])
  useEffect(() => {
    if (projectBoards.length > 0) {
      if (!selectedBoardId || !projectBoards.some((b) => b.id === selectedBoardId)) {
        const saved = readWorkspaceUiState<{ projectId?: string; boardId?: string }>(
          user?.id,
          "boards"
        );
        const preferred =
          saved?.boardId && projectBoards.some((b) => b.id === saved.boardId)
            ? saved.boardId
            : projectBoards[0].id;
        setSelectedBoardId(preferred);
      }
    } else if (!isDemo && !isLoading) {
      setSelectedBoardId("");
    }
  }, [projectBoards, selectedBoardId, user?.id, isDemo, isLoading]);

  // Derived: lists strictly belonging to the active board
  const currentBoardLists = useMemo(() => {
    return dedupeById(
      lists
        .filter((l) => l.board_id === selectedBoardId)
        .sort((a, b) => a.position - b.position)
    );
  }, [lists, selectedBoardId]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // Modals & View Mode
  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const uiHydratedRef = useRef(false);
  const latestStateRef = useRef({
    projects,
    boards,
    members,
    lists,
    cards,
    labels,
    selectedProjectId,
    selectedBoardId,
    viewMode,
  });
  latestStateRef.current = {
    projects,
    boards,
    members,
    lists,
    cards,
    labels,
    selectedProjectId,
    selectedBoardId,
    viewMode,
  };

  // Restore saved active project, board tab, and viewMode on mount (hydration safe)
  useEffect(() => {
    const saved = readWorkspaceUiState<{
      projectId?: string;
      boardId?: string;
      viewMode?: "kanban" | "table";
    }>(user?.id, "boards");
    if (saved) {
      if (saved.viewMode === "kanban" || saved.viewMode === "table") {
        setViewMode(saved.viewMode);
      }
      if (isDemo) {
        if (saved.projectId && demoProjects.some((p) => p.id === saved.projectId)) {
          setSelectedProjectId(saved.projectId);
          if (
            saved.boardId &&
            demoBoards.some(
              (b) => b.id === saved.boardId && b.project_id === saved.projectId
            )
          ) {
            setSelectedBoardId(saved.boardId);
          }
        }
      }
    }
    uiHydratedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, user?.id]);

  // Persist active project, board tab, and viewMode whenever user switches (never overwrite during empty hydration)
  useEffect(() => {
    if (!uiHydratedRef.current) return;
    if (isLoading) return;
    if (projects.length === 0 && boards.length === 0) return;
    const validProject =
      selectedProjectId && projects.some((p) => p.id === selectedProjectId)
        ? selectedProjectId
        : undefined;
    const validBoard =
      selectedBoardId && boards.some((b) => b.id === selectedBoardId)
        ? selectedBoardId
        : undefined;
    if (!validProject && !validBoard && viewMode === "kanban") return;
    const existing = readWorkspaceUiState<{
      projectId?: string;
      boardId?: string;
      viewMode?: "kanban" | "table";
    }>(user?.id, "boards");
    saveWorkspaceUiState(user?.id, "boards", {
      projectId: validProject ?? existing?.projectId,
      boardId: validBoard ?? existing?.boardId,
      viewMode,
    });
  }, [user?.id, isLoading, projects, boards, selectedProjectId, selectedBoardId, viewMode]);

  // Keep both main "boards" snapshot and per-board snapshot fresh after edits/realtime updates
  useEffect(() => {
    if (isDemo || isLoading || !selectedProjectId || !selectedBoardId) return;
    const timer = window.setTimeout(() => {
      const s = latestStateRef.current;
      setWorkspaceCache(user?.id, "boards", {
        projects: s.projects,
        selectedProjectId: s.selectedProjectId,
        members: s.members,
        boards: s.boards,
        selectedBoardId: s.selectedBoardId,
        lists: s.lists,
        cards: s.cards,
        labels: s.labels,
      });
      setWorkspaceCache(
        user?.id,
        "boards",
        { lists: s.lists, cards: s.cards, labels: s.labels },
        `board:${s.selectedBoardId}`
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isDemo, isLoading, user?.id, selectedProjectId, selectedBoardId, lists, cards, labels]);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [isNewBoardModalOpen, setIsNewBoardModalOpen] = useState(false);
  const [selectedCardForModal, setSelectedCardForModal] = useState<KanbanCardWithDetails | null>(null);
  const [isCardModalOpen, setIsCardModalOpen] = useState(false);
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);

  // Deep-link support from Global Search (?cardId=...) without re-open trap on close
  const handledDeepLinkRef = useRef<string | null>(null);
  const deepLinkLookupAttemptedRef = useRef<string | null>(null);
  const deepLinkedCardId = searchParams.get("cardId");

  // Filters
  const [filterState, setFilterState] = useState<BoardFilterState>({
    search: "",
    priority: "all",
    labelId: "all",
    assigneeId: "all",
    onlyMyCards: false,
    dueDate: "all",
  });

  // Load user projects + last active board in a single round-trip bootstrap call
  const loadData = useCallback(async (preferredProjectId?: string, preferredBoardId?: string) => {
    if (isDemo) {
      setIsLoading(false);
      return;
    }

    const savedUi = readWorkspaceUiState<{
      projectId?: string;
      boardId?: string;
      viewMode?: "kanban" | "table";
    }>(user?.id, "boards");
    const targetProjectId = preferredProjectId ?? savedUi?.projectId;
    const targetBoardId = preferredBoardId ?? savedUi?.boardId;

    const existingCache =
      getWorkspaceCache<BoardsBootstrapPayload>(user?.id, "boards") ??
      readWorkspaceDiskCache<BoardsBootstrapPayload>(user?.id, "boards");
    if (existingCache) {
      const boardKey = targetBoardId || existingCache.selectedBoardId;
      const boardCache = boardKey
        ? getWorkspaceCache<{ lists: KanbanList[]; cards: KanbanCardWithDetails[]; labels: BoardLabel[] }>(
            user?.id,
            "boards",
            `board:${boardKey}`
          ) ??
          readWorkspaceDiskCache<{ lists: KanbanList[]; cards: KanbanCardWithDetails[]; labels: BoardLabel[] }>(
            user?.id,
            "boards",
            `board:${boardKey}`
          )
        : undefined;

      setProjects(existingCache.projects);
      setSelectedProjectId(
        targetProjectId && existingCache.projects.some((p) => p.id === targetProjectId)
          ? targetProjectId
          : existingCache.selectedProjectId
      );
      setMembers(existingCache.members);
      setBoards(existingCache.boards);
      setSelectedBoardId(
        targetBoardId && existingCache.boards.some((b) => b.id === targetBoardId)
          ? targetBoardId
          : existingCache.selectedBoardId
      );
      setLists(boardCache?.lists ?? existingCache.lists);
      setCards(boardCache?.cards ?? existingCache.cards);
      setLabels(boardCache?.labels ?? existingCache.labels);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    try {
      const qs = new URLSearchParams();
      if (targetProjectId) qs.set("project_id", targetProjectId);
      if (targetBoardId) qs.set("board_id", targetBoardId);
      const boardsPath = qs.toString()
        ? `/api/v1/bootstrap/boards?${qs.toString()}`
        : "/api/v1/bootstrap/boards";
      const res = await fetchRustBootstrapWithFallback<BoardsBootstrapPayload>(
        boardsPath,
        () => getBoardsBootstrapAction(targetProjectId, targetBoardId)
      );
      if (res.success && res.data) {
        const d = res.data;
        setProjects(d.projects);
        setSelectedProjectId(d.selectedProjectId);
        setMembers(d.members);
        setBoards(d.boards);
        setSelectedBoardId(d.selectedBoardId);
        setLists(d.lists);
        setCards(d.cards);
        setLabels(d.labels);
        setWorkspaceCache<BoardsBootstrapPayload>(user?.id, "boards", d);
        if (d.selectedBoardId) {
          setWorkspaceCache(
            user?.id,
            "boards",
            { lists: d.lists, cards: d.cards, labels: d.labels },
            `board:${d.selectedBoardId}`
          );
        }
        saveWorkspaceUiState(user?.id, "boards", {
          projectId: d.selectedProjectId || undefined,
          boardId: d.selectedBoardId || undefined,
          viewMode: latestStateRef.current.viewMode,
        });
      } else if (res.error) {
        toast.error(res.error);
      }
    } catch (err: any) {
      console.error("Lỗi khi tải dữ liệu Kanban:", err);
      toast.error("Không thể tải dữ liệu Kanban.");
    } finally {
      setIsLoading(false);
    }
  }, [isDemo, user?.id, setProjects, setBoards, setLists, setCards, setLabels, setMembers]);

  useEffect(() => {
    if (!isLocalDemoMode()) {
      loadData();
    }
  }, [loadData]);

  const projectSelectSeqRef = useRef(0);
  const boardSelectSeqRef = useRef(0);
  const lastHiddenAtRef = useRef<number | null>(null);

  // Handle switching board (guarded against out-of-order concurrent fetches + per-board SWR cache)
  const handleSelectBoard = useCallback(async (boardId: string) => {
    setSelectedBoardId(boardId);
    setFilterState((prev) => ({ ...prev, labelId: "all" }));
    saveWorkspaceUiState(user?.id, "boards", {
      projectId: latestStateRef.current.selectedProjectId || undefined,
      boardId: boardId || undefined,
      viewMode: latestStateRef.current.viewMode,
    });
    if (isLocalDemoMode() || !boardId) return;

    const cachedBoard =
      getWorkspaceCache<{ lists: KanbanList[]; cards: KanbanCardWithDetails[]; labels: BoardLabel[] }>(
        user?.id,
        "boards",
        `board:${boardId}`
      ) ??
      readWorkspaceDiskCache<{ lists: KanbanList[]; cards: KanbanCardWithDetails[]; labels: BoardLabel[] }>(
        user?.id,
        "boards",
        `board:${boardId}`
      );
    if (cachedBoard) {
      setLists(cachedBoard.lists);
      setCards(cachedBoard.cards);
      setLabels(cachedBoard.labels);
      setWorkspaceCache(user?.id, "boards", {
        ...latestStateRef.current,
        selectedBoardId: boardId,
        lists: cachedBoard.lists,
        cards: cachedBoard.cards,
        labels: cachedBoard.labels,
      });
    } else {
      setIsSwitchingBoard(true);
    }

    const seq = ++boardSelectSeqRef.current;
    try {
      const [bLists, bCards, bLabels] = await Promise.all([
        getBoardListsAction(boardId),
        getBoardCardsAction(boardId),
        getBoardLabelsAction(boardId),
      ]);
      if (seq !== boardSelectSeqRef.current) return;
      const nextLists = bLists.lists || [];
      const nextCards = bCards.cards || [];
      const nextLabels = bLabels.labels || [];
      setLists(nextLists);
      setCards(nextCards);
      setLabels(nextLabels);
      setWorkspaceCache(
        user?.id,
        "boards",
        { lists: nextLists, cards: nextCards, labels: nextLabels },
        `board:${boardId}`
      );
      setWorkspaceCache(user?.id, "boards", {
        ...latestStateRef.current,
        selectedBoardId: boardId,
        lists: nextLists,
        cards: nextCards,
        labels: nextLabels,
      });
    } catch {
      if (seq === boardSelectSeqRef.current) {
        toast.error("Không thể tải thông tin bảng.");
      }
    } finally {
      if (seq === boardSelectSeqRef.current) {
        setIsSwitchingBoard(false);
      }
    }
  }, [user?.id, setLists, setCards, setLabels]);

  // Live Supabase Realtime sync for active board in Production mode
  useEffect(() => {
    if (isDemo || !selectedBoardId) return;
    const supabase = createClient();
    let syncTimer: number | null = null;
    const scheduleRefresh = () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(async () => {
        const [bLists, bCards, bLabels] = await Promise.all([
          getBoardListsAction(selectedBoardId),
          getBoardCardsAction(selectedBoardId),
          getBoardLabelsAction(selectedBoardId),
        ]);
        if (bLists.success && bLists.lists) setLists(bLists.lists);
        if (bCards.success && bCards.cards) setCards(bCards.cards);
        if (bLabels.success && bLabels.labels) setLabels(bLabels.labels);
      }, 350);
    };

    const channel = supabase
      .channel(`boards-page-rt-${selectedBoardId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "lists", filter: `board_id=eq.${selectedBoardId}` },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cards", filter: `board_id=eq.${selectedBoardId}` },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      supabase.removeChannel(channel);
    };
  }, [isDemo, selectedBoardId, setLists, setCards, setLabels]);

  // Catch up board state if tab was suspended > 60s in Production mode
  useEffect(() => {
    if (isDemo || typeof window === "undefined") return;
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        lastHiddenAtRef.current = Date.now();
      } else if (document.visibilityState === "visible" && lastHiddenAtRef.current) {
        const hiddenMs = Date.now() - lastHiddenAtRef.current;
        lastHiddenAtRef.current = null;
        if (hiddenMs > 60_000) {
          if (selectedBoardId) {
            handleSelectBoard(selectedBoardId);
          } else {
            loadData();
          }
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [isDemo, selectedBoardId, handleSelectBoard, loadData]);

  // Handle switching project (guarded against out-of-order responses)
  const handleSelectProject = useCallback(async (projId: string, preferredBoardId?: string) => {
    setSelectedProjectId(projId);
    setFilterState((prev) => ({ ...prev, labelId: "all", assigneeId: "all" }));
    const savedUi = readWorkspaceUiState<{
      projectId?: string;
      boardId?: string;
      viewMode?: "kanban" | "table";
    }>(user?.id, "boards");
    const fallbackBoardId =
      preferredBoardId ?? (savedUi?.projectId === projId ? savedUi.boardId : undefined);

    if (isLocalDemoMode()) {
      const pBoards = boards.filter((b) => b.project_id === projId);
      if (pBoards.length > 0) {
        const target =
          (fallbackBoardId ? pBoards.find((b) => b.id === fallbackBoardId)?.id : undefined) ||
          pBoards[0].id;
        setSelectedBoardId(target);
        saveWorkspaceUiState(user?.id, "boards", {
          projectId: projId,
          boardId: target,
          viewMode: latestStateRef.current.viewMode,
        });
      }
      return;
    }
    const seq = ++projectSelectSeqRef.current;
    try {
      const details = await getProjectByIdAction(projId);
      if (seq !== projectSelectSeqRef.current) return;
      if (details.success) {
        const nextMembers = details.members || [];
        setMembers(nextMembers);
        const bList = details.boards || [];
        setBoards(bList);
        if (bList.length > 0) {
          const targetBoardId =
            (fallbackBoardId ? bList.find((b) => b.id === fallbackBoardId)?.id : undefined) ||
            bList[0].id;
          setWorkspaceCache(user?.id, "boards", {
            ...latestStateRef.current,
            selectedProjectId: projId,
            members: nextMembers,
            boards: bList,
            selectedBoardId: targetBoardId,
          });
          handleSelectBoard(targetBoardId);
        } else {
          boardSelectSeqRef.current++;
          setSelectedBoardId("");
          setLists([]);
          setCards([]);
          setLabels([]);
          saveWorkspaceUiState(user?.id, "boards", {
            projectId: projId,
            boardId: undefined,
            viewMode: latestStateRef.current.viewMode,
          });
          setWorkspaceCache(user?.id, "boards", {
            ...latestStateRef.current,
            selectedProjectId: projId,
            members: nextMembers,
            boards: [],
            selectedBoardId: "",
            lists: [],
            cards: [],
            labels: [],
          });
        }
      }
    } catch {
      if (seq === projectSelectSeqRef.current) {
        toast.error("Không thể tải thông tin dự án.");
      }
    }
  }, [user?.id, boards, handleSelectBoard, setMembers, setBoards, setLists, setCards, setLabels]);

  // Deep-link handler supporting cross-project/cross-board card lookup in Production mode
  useEffect(() => {
    if (!deepLinkedCardId) {
      handledDeepLinkRef.current = null;
      deepLinkLookupAttemptedRef.current = null;
      return;
    }
    if (handledDeepLinkRef.current === deepLinkedCardId) return;
    const found = cards.find((c) => c.id === deepLinkedCardId);
    if (found) {
      handledDeepLinkRef.current = deepLinkedCardId;
      if (found.project_id && found.project_id !== selectedProjectId) {
        setSelectedProjectId(found.project_id);
      }
      if (found.board_id && found.board_id !== selectedBoardId) {
        setSelectedBoardId(found.board_id);
      }
      setSelectedCardForModal(found);
      setIsCardModalOpen(true);
      router.replace("/boards");
      return;
    }

    if (!isDemo && !isLoading && deepLinkLookupAttemptedRef.current !== deepLinkedCardId) {
      deepLinkLookupAttemptedRef.current = deepLinkedCardId;
      getCardLocationAction(deepLinkedCardId)
        .then((loc) => {
          if (loc.success && loc.card) {
            handleSelectProject(loc.card.project_id, loc.card.board_id);
          }
        })
        .catch(() => {});
    }
  }, [
    deepLinkedCardId,
    cards,
    isDemo,
    isLoading,
    selectedProjectId,
    selectedBoardId,
    router,
    handleSelectProject,
  ]);

  // Project mutations
  const handleCreateProject = async (data: any) => {
    if (isLocalDemoMode()) {
      const projectId = `proj-${crypto.randomUUID()}`;
      const defaultBoardId = `board-${crypto.randomUUID()}`;
      const ownerId = user?.id || "demo-current-user";
      const ownerEmail = user?.email || "user@workspace.local";
      const nowIso = new Date().toISOString();

      const newProject: Project = {
        id: projectId,
        owner_id: ownerId,
        name: data.name,
        description: data.description || "",
        color: data.color || "#3b82f6",
        currency: data.currency || "VND",
        total_budget: Number(data.total_budget || 0),
        default_hourly_rate: Number(data.default_hourly_rate || 0),
        google_drive_folder_id: null,
        google_calendar_id: null,
        is_archived: false,
        created_at: nowIso,
        updated_at: nowIso,
      };

      const defaultBoard: Board = {
        id: defaultBoardId,
        project_id: projectId,
        name: "Bảng công việc chính",
        position: 1000,
        background_style: "default",
        is_starred: true,
        created_at: nowIso,
      };

      const starterLists: KanbanList[] = [
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: defaultBoardId,
          project_id: projectId,
          name: "Cần làm",
          position: 1000,
          color: "#3b82f6",
          wip_limit: 10,
          created_at: nowIso,
        },
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: defaultBoardId,
          project_id: projectId,
          name: "Đang thực hiện",
          position: 2000,
          color: "#f59e0b",
          wip_limit: 5,
          created_at: nowIso,
        },
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: defaultBoardId,
          project_id: projectId,
          name: "Kiểm thử",
          position: 3000,
          color: "#8b5cf6",
          wip_limit: 5,
          created_at: nowIso,
        },
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: defaultBoardId,
          project_id: projectId,
          name: "Hoàn thành",
          position: 4000,
          color: "#10b981",
          wip_limit: null,
          created_at: nowIso,
        },
      ];

      const starterLabels: BoardLabel[] = [
        { id: `lbl-${crypto.randomUUID()}`, board_id: defaultBoardId, name: "Khẩn cấp", color: "#ef4444" },
        { id: `lbl-${crypto.randomUUID()}`, board_id: defaultBoardId, name: "Tính năng", color: "#3b82f6" },
        { id: `lbl-${crypto.randomUUID()}`, board_id: defaultBoardId, name: "Giao diện", color: "#a855f7" },
        { id: `lbl-${crypto.randomUUID()}`, board_id: defaultBoardId, name: "Bảo mật", color: "#10b981" },
      ];

      const ownerMember: ProjectMemberWithProfile = {
        id: `mem-${crypto.randomUUID()}`,
        project_id: projectId,
        user_id: ownerId,
        role: "owner",
        hourly_rate: Number(data.default_hourly_rate || 0),
        joined_at: nowIso,
        profile: {
          id: ownerId,
          email: ownerEmail,
          full_name:
            (user?.user_metadata?.full_name as string | undefined) || "Người dùng",
          avatar_url: (user?.user_metadata?.avatar_url as string | undefined) || null,
        },
      };

      setProjects((prev) => dedupeById([...prev, newProject]));
      setBoards((prev) => dedupeById([...prev, defaultBoard]));
      setLists((prev) => dedupeById([...prev, ...starterLists]));
      setLabels((prev) => dedupeById([...prev, ...starterLabels]));
      setMembers((prev) => dedupeById([...prev, ownerMember]));

      setSelectedProjectId(projectId);
      setSelectedBoardId(defaultBoardId);
      setFilterState((prev) => ({ ...prev, labelId: "all", assigneeId: "all" }));

      toast.success(`Đã tạo dự án "${data.name}"!`);
      return;
    }
    const res = await createProjectAction(data);
    if (res.success && res.project) {
      toast.success(`Đã tạo dự án "${res.project.name}"!`);
      await loadData(res.project.id);
    } else {
      toast.error(res.error || "Không thể tạo dự án.");
    }
  };

  const handleUpdateProject = async (projectId: string, data: any) => {
    if (isLocalDemoMode()) {
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, ...data, updated_at: new Date().toISOString() } : p))
      );
      toast.success("Đã cập nhật dự án thành công.");
      return;
    }
    const res = await updateProjectAction(projectId, data);
    if (res.success && res.project) {
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? res.project! : p))
      );
      toast.success("Đã cập nhật dự án thành công.");
    } else {
      toast.error(res.error || "Không thể cập nhật dự án.");
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    if (isLocalDemoMode()) {
      const remaining = projects.filter((p) => p.id !== projectId);
      setProjects(remaining);

      const removedBoardIds = new Set(boards.filter((b) => b.project_id === projectId).map((b) => b.id));
      const removedCardIds = new Set(
        cards
          .filter((c) => c.project_id === projectId || removedBoardIds.has(c.board_id))
          .map((c) => c.id)
      );
      setBoards((prev) => prev.filter((b) => b.project_id !== projectId));
      setLists((prev) => prev.filter((l) => l.project_id !== projectId && !removedBoardIds.has(l.board_id)));
      setCards((prev) => prev.filter((c) => c.project_id !== projectId && !removedBoardIds.has(c.board_id)));
      setLabels((prev) => prev.filter((lbl) => !removedBoardIds.has(lbl.board_id)));
      setMembers((prev) => prev.filter((m) => m.project_id !== projectId));

      // If user deleted the last remaining project, persist empty arrays for boards keys only
      // without enabling global blank mode (preserving Finance, Notes, Vault, Habits, CRM, Pomodoro)
      if (remaining.length === 0) {
        for (const key of [
          DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
          DEMO_STORAGE_KEYS.BOARDS_BOARDS,
          DEMO_STORAGE_KEYS.BOARDS_LISTS,
          DEMO_STORAGE_KEYS.BOARDS_CARDS,
          DEMO_STORAGE_KEYS.BOARDS_LABELS,
          DEMO_STORAGE_KEYS.BOARDS_MEMBERS,
        ]) {
          setStoredItem(key, [], true);
        }
      }

      // Clean up calendar projects, cards, events & tasks linked to this project or its cards
      const storedCalProjects = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_PROJECTS, null);
      if (Array.isArray(storedCalProjects) && storedCalProjects.length > 0) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_PROJECTS,
          storedCalProjects.filter((p) => p.id !== projectId),
          true
        );
      }
      const storedCalCards = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_CARDS, null);
      if (Array.isArray(storedCalCards) && storedCalCards.length > 0) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_CARDS,
          storedCalCards.filter(
            (c) =>
              c.project_id !== projectId &&
              !removedBoardIds.has(c.board_id) &&
              !removedCardIds.has(c.id)
          ),
          true
        );
      }
      const storedEvents = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, null);
      if (Array.isArray(storedEvents) && storedEvents.length > 0) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
          storedEvents.filter(
            (ev) => ev.project_id !== projectId && (!ev.card_id || !removedCardIds.has(ev.card_id))
          ),
          true
        );
      }
      const storedTasks = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_TASKS, null);
      if (Array.isArray(storedTasks) && storedTasks.length > 0) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_TASKS,
          storedTasks.filter((t) => t.project_id !== projectId),
          true
        );
      }

      if (remaining.length > 0) {
        setSelectedProjectId(remaining[0].id);
      } else {
        setSelectedProjectId("");
        setSelectedBoardId("");
      }

      toast.success("Đã xoá dự án.");
      return;
    }
    const res = await deleteProjectAction(projectId);
    if (res.success) {
      toast.success("Đã xoá dự án.");
      await loadData();
    } else {
      toast.error(res.error || "Không thể xoá dự án.");
    }
  };

  const handleClearAllProjects = async () => {
    if (!isDemo) {
      const results = await Promise.all(projects.map((p) => deleteProjectAction(p.id)));
      const failed = results.filter((r) => !r.success).length;
      if (failed > 0) {
        toast.error(`Không thể xoá ${failed} dự án trên máy chủ.`);
      }
      await loadData();
      return;
    }
    setProjects([]);
    setBoards([]);
    setLists([]);
    setCards([]);
    setLabels([]);
    setMembers([]);
    for (const key of [
      DEMO_STORAGE_KEYS.BOARDS_PROJECTS,
      DEMO_STORAGE_KEYS.BOARDS_BOARDS,
      DEMO_STORAGE_KEYS.BOARDS_LISTS,
      DEMO_STORAGE_KEYS.BOARDS_CARDS,
      DEMO_STORAGE_KEYS.BOARDS_LABELS,
      DEMO_STORAGE_KEYS.BOARDS_MEMBERS,
    ]) {
      setStoredItem(key, [], true);
    }

    const storedCalProjects = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_PROJECTS, null);
    if (Array.isArray(storedCalProjects)) {
      setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_PROJECTS, [], true);
    }
    const storedCalCards = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_CARDS, null);
    if (Array.isArray(storedCalCards)) {
      setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_CARDS, [], true);
    }
    const storedEvents = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, null);
    if (Array.isArray(storedEvents) && storedEvents.length > 0) {
      setStoredItem(
        DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
        storedEvents.filter((ev) => !ev.card_id && !ev.project_id),
        true
      );
    }

    setSelectedProjectId("");
    setSelectedBoardId("");
    toast.success("Đã xóa trắng toàn bộ dự án và bảng công việc.");
  };

  // Board mutations
  const handleCreateBoard = async (projectId: string, data: any) => {
    if (isLocalDemoMode()) {
      const newBoardId = `board-${crypto.randomUUID()}`;
      const projectBoardCount = boards.filter((b) => b.project_id === projectId).length;
      const newBoard: Board = {
        id: newBoardId,
        project_id: projectId,
        name: data.name || "Bảng mới",
        position: (projectBoardCount + 1) * 1000,
        background_style: "default",
        is_starred: false,
        created_at: new Date().toISOString(),
      };
      const starterLists: KanbanList[] = [
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: newBoardId,
          project_id: projectId,
          name: "Cần làm",
          position: 1000,
          color: "#3b82f6",
          wip_limit: 10,
          created_at: new Date().toISOString(),
        },
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: newBoardId,
          project_id: projectId,
          name: "Đang thực hiện",
          position: 2000,
          color: "#f59e0b",
          wip_limit: 5,
          created_at: new Date().toISOString(),
        },
        {
          id: `list-${crypto.randomUUID()}`,
          board_id: newBoardId,
          project_id: projectId,
          name: "Hoàn thành",
          position: 3000,
          color: "#10b981",
          wip_limit: null,
          created_at: new Date().toISOString(),
        },
      ];
      const starterLabels: BoardLabel[] = [
        { id: `lbl-${crypto.randomUUID()}`, board_id: newBoardId, name: "Khẩn cấp", color: "#ef4444" },
        { id: `lbl-${crypto.randomUUID()}`, board_id: newBoardId, name: "Tính năng", color: "#3b82f6" },
        { id: `lbl-${crypto.randomUUID()}`, board_id: newBoardId, name: "Giao diện", color: "#a855f7" },
        { id: `lbl-${crypto.randomUUID()}`, board_id: newBoardId, name: "Bảo mật", color: "#10b981" },
      ];
      setBoards((prev) => dedupeById([...prev, newBoard]));
      setLists((prev) => dedupeById([...prev, ...starterLists]));
      setLabels((prev) => dedupeById([...prev, ...starterLabels]));
      setSelectedBoardId(newBoardId);
      setFilterState((prev) => ({ ...prev, labelId: "all" }));
      toast.success(`Đã tạo bảng "${newBoard.name}"!`);
      return;
    }
    const res = await createBoardAction(projectId, data);
    if (res.success && res.board) {
      toast.success(`Đã tạo bảng "${res.board.name}"!`);
      await handleSelectProject(projectId, res.board.id);
    } else {
      toast.error(res.error || "Không thể tạo bảng.");
    }
  };

  const handleUpdateBoard = async (boardId: string, data: Partial<Board>) => {
    if (isLocalDemoMode()) {
      setBoards((prev) =>
        prev.map((b) => (b.id === boardId ? { ...b, ...data } : b))
      );
      toast.success("Đã cập nhật bảng Kanban!");
      return;
    }
    const res = await updateBoardAction(boardId, data);
    if (res.success && res.board) {
      setBoards((prev) =>
        prev.map((b) => (b.id === boardId ? { ...b, ...res.board! } : b))
      );
      toast.success("Đã cập nhật bảng Kanban!");
    } else {
      toast.error(res.error || "Không thể cập nhật bảng.");
    }
  };

  const handleDeleteBoard = async (boardId: string) => {
    if (isLocalDemoMode()) {
      const removedCardIds = new Set(
        cards.filter((c) => c.board_id === boardId).map((c) => c.id)
      );
      const nextBoards = boards.filter((b) => b.id !== boardId);
      setBoards(nextBoards);
      setLists((prev) => prev.filter((l) => l.board_id !== boardId));
      setCards((prev) => prev.filter((c) => c.board_id !== boardId));
      setLabels((prev) => prev.filter((lbl) => lbl.board_id !== boardId));

      const storedCalCards = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_CARDS, null);
      if (Array.isArray(storedCalCards)) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_CARDS,
          storedCalCards.filter((c) => c.board_id !== boardId && !removedCardIds.has(c.id))
        );
      }
      const storedEvents = peekStoredItem<any[] | null>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, null);
      if (Array.isArray(storedEvents)) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
          storedEvents.filter((ev) => !ev.card_id || !removedCardIds.has(ev.card_id))
        );
      }

      const remainingProjectBoards = nextBoards.filter((b) => b.project_id === selectedProjectId);
      setSelectedBoardId(remainingProjectBoards[0]?.id || "");
      toast.success("Đã xoá bảng Kanban.");
      return;
    }

    const res = await deleteBoardAction(boardId);
    if (res.success) {
      toast.success("Đã xoá bảng Kanban.");
      await handleSelectProject(selectedProjectId);
    } else {
      toast.error(res.error || "Không thể xoá bảng.");
    }
  };

  const handleCreateLabel = async (name: string, color: string) => {
    if (!selectedBoardId) return;
    if (isLocalDemoMode()) {
      const newLabel: BoardLabel = {
        id: `lbl-${crypto.randomUUID()}`,
        board_id: selectedBoardId,
        name,
        color,
      };
      setLabels((prev) => dedupeById([...prev, newLabel]));
      toast.success(`Đã tạo nhãn "${name}"!`);
      return;
    }
    const res = await createBoardLabelAction(selectedBoardId, name, color);
    if (res.success && res.label) {
      setLabels((prev) => dedupeById([...prev, res.label!]));
      toast.success(`Đã tạo nhãn "${name}"!`);
    } else {
      toast.error(res.error || "Không thể tạo nhãn.");
    }
  };

  const handleDeleteLabel = async (labelId: string) => {
    if (isLocalDemoMode()) {
      setLabels((prev) => prev.filter((l) => l.id !== labelId));
      setCards((prev) =>
        prev.map((c) => ({
          ...c,
          labels: (c.labels || []).filter((l) => l.id !== labelId),
        }))
      );
      if (filterState.labelId === labelId) {
        setFilterState((prev) => ({ ...prev, labelId: "all" }));
      }
      toast.success("Đã xoá nhãn.");
      return;
    }
    const res = await deleteBoardLabelAction(labelId);
    if (res.success) {
      setLabels((prev) => prev.filter((l) => l.id !== labelId));
      setCards((prev) =>
        prev.map((c) => ({
          ...c,
          labels: (c.labels || []).filter((l) => l.id !== labelId),
        }))
      );
      if (filterState.labelId === labelId) {
        setFilterState((prev) => ({ ...prev, labelId: "all" }));
      }
      toast.success("Đã xoá nhãn.");
    } else {
      toast.error(res.error || "Không thể xoá nhãn.");
    }
  };

  // Card DnD & list mutations (with rollback on server error)
  const handleMoveCard = async (
    cardId: string,
    targetListId: string,
    targetPosition: number
  ) => {
    const previousCards = cards;
    setCards((prev) =>
      prev
        .map((c) =>
          c.id === cardId
            ? { ...c, list_id: targetListId, position: targetPosition }
            : c
        )
        .sort((a, b) => a.position - b.position)
    );

    const isDemoProject = isDemo || selectedProjectId.startsWith("seed-");
    if (!isDemoProject) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "cards",
          action: "UPDATE",
          entityId: cardId,
          payload: {
            list_id: targetListId,
            position: targetPosition,
            updated_at: new Date().toISOString(),
          },
        });
        toast.info("Đang ngoại tuyến — đã xếp đổi vị trí thẻ vào hàng đợi đồng bộ!");
        return;
      }
      const res = await updateCardPositionAction(cardId, targetListId, targetPosition);
      if (!res.success) {
        setCards(previousCards);
        toast.error(res.error || "Lỗi khi đồng bộ vị trí thẻ.");
      }
    }
  };

  const handleMoveList = async (listId: string, targetPosition: number) => {
    const previousLists = lists;
    setLists((prev) =>
      prev
        .map((l) => (l.id === listId ? { ...l, position: targetPosition } : l))
        .sort((a, b) => a.position - b.position)
    );

    const isDemoProject = isDemo || selectedProjectId.startsWith("seed-");
    if (!isDemoProject) {
      const res = await updateListPositionAction(listId, targetPosition);
      if (!res.success) {
        setLists(previousLists);
        toast.error(res.error || "Lỗi khi đồng bộ thứ tự cột.");
      }
    }
  };

  const handleQuickAddCard = async (listId: string, title: string) => {
    const isDemo = isLocalDemoMode() || selectedProjectId.startsWith("seed-");
    if (isDemo) {
      const cardId = `card-${crypto.randomUUID()}`;
      const maxPos = cards
        .filter((c) => c.list_id === listId)
        .reduce((m, c) => Math.max(m, c.position || 0), 0);

      const newCard: KanbanCardWithDetails = {
        id: cardId,
        board_id: selectedBoardId,
        list_id: listId,
        project_id: selectedProjectId,
        creator_id: user?.id || "demo-current-user",
        title: title.trim(),
        description: "",
        position: maxPos + 1000,
        priority: "medium",
        due_date: null,
        is_completed: false,
        cover_attachment_id: null,
        stopwatch_total_seconds: 0,
        stopwatch_started_at: null,
        estimated_seconds: null,
        checklist_total: 0,
        checklist_completed: 0,
        google_calendar_event_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assignees: [],
        labels: [],
        checklists: [],
        attachments: [],
      };
      setCards((prev) => dedupeById([...prev, newCard]));
      const calCards = peekStoredItem<KanbanCardWithDetails[] | null>(
        DEMO_STORAGE_KEYS.CALENDAR_CARDS,
        null
      );
      if (Array.isArray(calCards)) {
        setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_CARDS, dedupeById([...calCards, newCard]), true);
      }
      toast.success("Đã thêm thẻ mới!");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const offlineId = crypto.randomUUID();
      const offlineNow = new Date().toISOString();
      const maxPos = cards
        .filter((c) => c.list_id === listId)
        .reduce((m, c) => Math.max(m, c.position || 0), 0);
      const offlineCard: KanbanCardWithDetails = {
        id: offlineId,
        board_id: selectedBoardId,
        list_id: listId,
        project_id: selectedProjectId,
        creator_id: user?.id || "",
        title: title.trim(),
        description: "",
        position: maxPos + 1000,
        priority: "medium",
        due_date: null,
        is_completed: false,
        cover_attachment_id: null,
        stopwatch_total_seconds: 0,
        stopwatch_started_at: null,
        estimated_seconds: null,
        checklist_total: 0,
        checklist_completed: 0,
        google_calendar_event_id: null,
        created_at: offlineNow,
        updated_at: offlineNow,
        assignees: [],
        labels: [],
        checklists: [],
        attachments: [],
      };
      setCards((prev) => dedupeById([...prev, offlineCard]));
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "cards",
        action: "INSERT",
        entityId: offlineId,
        payload: offlineCard as unknown as Record<string, unknown>,
      });
      toast.info("Đang ngoại tuyến — đã lưu thẻ mới vào hàng đợi đồng bộ!");
      return;
    }

    const res = await createCardAction(
      selectedBoardId,
      listId,
      selectedProjectId,
      title
    );
    if (res.success && res.card) {
      setCards((prev) => dedupeById([...prev, res.card!]));
      toast.success("Đã thêm thẻ mới!");
    } else {
      toast.error(res.error || "Không thể thêm thẻ mới.");
      throw new Error("__HANDLED__");
    }
  };

  const handleCreateList = async (boardId: string, projectId: string, name: string) => {
    const isDemo = isLocalDemoMode() || projectId.startsWith("seed-");
    if (isDemo) {
      const listId = `list-${crypto.randomUUID()}`;
      const boardLists = lists.filter((l) => l.board_id === boardId);
      const newList: KanbanList = {
        id: listId,
        board_id: boardId,
        project_id: projectId,
        name: name.trim() || "Cột mới",
        position: (boardLists[boardLists.length - 1]?.position || 0) + 1000,
        color: "#3b82f6",
        wip_limit: null,
        created_at: new Date().toISOString(),
      };
      setLists((prev) => dedupeById([...prev, newList]));
      toast.success(`Đã tạo cột "${newList.name}"!`);
      return;
    }

    const res = await createListAction(boardId, projectId, name);
    if (res.success && res.list) {
      setLists((prev) => dedupeById([...prev, res.list!]));
      toast.success(`Đã tạo cột "${res.list.name}"!`);
    } else {
      toast.error(res.error || "Không thể tạo danh sách.");
      throw new Error("__HANDLED__");
    }
  };

  const handleUpdateList = async (listId: string, updates: Partial<KanbanList>) => {
    const previousLists = lists;
    setLists((prev) =>
      prev.map((l) => (l.id === listId ? { ...l, ...updates } : l))
    );
    const isDemoProject = isDemo || selectedProjectId.startsWith("seed-");
    if (!isDemoProject) {
      const res = await updateListAction(listId, updates);
      if (!res.success) {
        setLists(previousLists);
        toast.error(res.error || "Không thể cập nhật danh sách.");
      }
    }
  };

  const handleDeleteList = async (listId: string) => {
    const previousLists = lists;
    const previousCards = cards;
    setLists((prev) => prev.filter((l) => l.id !== listId));
    setCards((prev) => prev.filter((c) => c.list_id !== listId));
    const isDemoProject = isDemo || selectedProjectId.startsWith("seed-");
    if (!isDemoProject) {
      const res = await deleteListAction(listId);
      if (!res.success) {
        setLists(previousLists);
        setCards(previousCards);
        toast.error(res.error || "Không thể xoá danh sách.");
        return;
      }
    }
    toast.success("Đã xoá danh sách.");
  };

  const handleToggleCompleteCard = async (cardId: string, currentCompleted: boolean) => {
    const previousCards = cards;
    const nextCompleted = !currentCompleted;
    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, is_completed: nextCompleted } : c))
    );

    const isDemoProject = isDemo || selectedProjectId.startsWith("seed-");
    if (!isDemoProject) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueOfflineMutation({
          userId: user?.id,
          entityType: "cards",
          action: "UPDATE",
          entityId: cardId,
          payload: {
            is_completed: nextCompleted,
            updated_at: new Date().toISOString(),
          },
        });
        toast.info("Đang ngoại tuyến — đã xếp cập nhật thẻ vào hàng đợi đồng bộ!");
        return;
      }
      const res = await updateCardDetailsAction(cardId, { is_completed: nextCompleted });
      if (!res.success) {
        setCards(previousCards);
        toast.error(res.error || "Không thể cập nhật trạng thái thẻ.");
      }
    }
  };

  const handleCardTimeUpdated = useCallback(
    (cardId: string, totalSeconds: number, startedAt: string | null) => {
      setCards((prev) =>
        prev.map((c) =>
          c.id === cardId
            ? {
              ...c,
              stopwatch_total_seconds: totalSeconds,
              stopwatch_started_at: startedAt,
            }
            : c
        )
      );
      setSelectedCardForModal((prev) =>
        prev && prev.id === cardId
          ? {
            ...prev,
            stopwatch_total_seconds: totalSeconds,
            stopwatch_started_at: startedAt,
          }
          : prev
      );
    },
    [setCards]
  );

  // Handle ?action=new-card from CommandPalette (uses Radix Dialog instead of window.prompt)
  useEffect(() => {
    const action = searchParams.get("action");
    if (action !== "new-card" || isLoading) return;
    if (currentBoardLists.length === 0) {
      toast.warning("Vui lòng tạo ít nhất 1 cột trong bảng trước khi tạo thẻ mới.");
      router.replace("/boards");
      return;
    }
    const defaultList = currentBoardLists[0];
    setQuickCardListId(defaultList.id);
    setQuickCardTitle("");
    setIsQuickCardDialogOpen(true);
    router.replace("/boards");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentBoardLists.length, isLoading]);

  // Scoped labels & members for the currently active board/project
  const currentBoardLabels = useMemo(
    () => labels.filter((l) => l.board_id === selectedBoardId),
    [labels, selectedBoardId]
  );
  const currentProjectMembers = useMemo(
    () => members.filter((m) => m.project_id === selectedProjectId),
    [members, selectedProjectId]
  );

  const activeMemberRole = useMemo(() => {
    if (!user?.id) return null;
    const match = currentProjectMembers.find((m) => m.user_id === user.id);
    return match?.role || null;
  }, [currentProjectMembers, user?.id]);

  const isViewer = !isDemo && activeMemberRole === "viewer";

  const handleMoveCardToList = async (cardId: string, targetListId: string) => {
    if (isViewer) return;
    const maxPos = cards
      .filter((c) => c.list_id === targetListId)
      .reduce((m, c) => Math.max(m, c.position || 0), 0);
    setSelectedCardForModal((prev) =>
      prev && prev.id === cardId ? { ...prev, list_id: targetListId } : prev
    );
    await handleMoveCard(cardId, targetListId, maxPos + 1000);
  };

  const handleRefreshMembers = async (projectId: string) => {
    if (isDemo) return;
    const res = await getProjectMembersAction(projectId);
    if (res.success && res.members) {
      setMembers(res.members);
    }
  };

  // Card detail modal handlers
  const handleOpenCardModal = (card: KanbanCardWithDetails) => {
    setSelectedCardForModal(card);
    setIsCardModalOpen(true);
  };

  const handleCardUpdated = (updates: Partial<KanbanCardWithDetails>) => {
    const targetId = selectedCardForModal?.id;
    if (!targetId) return;
    setSelectedCardForModal((prev) =>
      prev && prev.id === targetId ? { ...prev, ...updates } : prev
    );
    setCards((prev) =>
      prev.map((c) => (c.id === targetId ? { ...c, ...updates } : c))
    );

    if (isDemo) {
      const calCards = peekStoredItem<KanbanCardWithDetails[] | null>(
        DEMO_STORAGE_KEYS.CALENDAR_CARDS,
        null
      );
      if (Array.isArray(calCards)) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_CARDS,
          calCards.map((c) => (c.id === targetId ? { ...c, ...updates } : c)),
          true
        );
      }
    }

    if (isDemo && ("due_date" in updates || "title" in updates)) {
      const calEvents = peekStoredItem<CalendarEvent[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
      if (calEvents.some((ev) => ev.card_id === targetId)) {
        if (updates.due_date === null) {
          setStoredItem(
            DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
            calEvents.filter((ev) => ev.card_id !== targetId)
          );
        } else {
          const nextCal = calEvents.map((ev) => {
            if (ev.card_id !== targetId) return ev;
            const nextStart = updates.due_date || ev.start_time;
            const dStart = parseISO(nextStart);
            const durMs = Math.max(
              30 * 60_000,
              new Date(ev.end_time).getTime() - new Date(ev.start_time).getTime()
            );
            const nextEnd = !isNaN(dStart.getTime())
              ? addMinutes(dStart, Math.round(durMs / 60_000)).toISOString()
              : ev.end_time;
            return {
              ...ev,
              title: updates.title ?? ev.title,
              start_time: nextStart,
              end_time: nextEnd,
              updated_at: new Date().toISOString(),
            };
          });
          setStoredItem(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, nextCal);
        }
      }
    }
  };

  const handleCardDeleted = (cardId: string) => {
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    if (isDemo) {
      const calCards = peekStoredItem<KanbanCardWithDetails[] | null>(
        DEMO_STORAGE_KEYS.CALENDAR_CARDS,
        null
      );
      if (Array.isArray(calCards)) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_CARDS,
          calCards.filter((c) => c.id !== cardId),
          true
        );
      }
      const calEvents = peekStoredItem<CalendarEvent[]>(DEMO_STORAGE_KEYS.CALENDAR_EVENTS, []);
      if (calEvents.some((ev) => ev.card_id === cardId)) {
        setStoredItem(
          DEMO_STORAGE_KEYS.CALENDAR_EVENTS,
          calEvents.filter((ev) => ev.card_id !== cardId)
        );
      }
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(`workspace_demo_card_comments_${cardId}`);
        } catch {
          // ignore storage errors
        }
      }
    }
  };

  // Calculate filtered cards strictly for current board
  const filteredCards = useMemo(() => {
    const currentListIds = new Set(currentBoardLists.map((l) => l.id));
    const seenCardIds = new Set<string>();

    return cards.filter((card) => {
      if (!card || !card.id || seenCardIds.has(card.id)) return false;

      // Board isolation: only cards belonging to this board or its lists
      const belongsToBoard =
        card.board_id === selectedBoardId || currentListIds.has(card.list_id);
      if (!belongsToBoard) return false;

      seenCardIds.add(card.id);

      // 1. Text search
      if (filterState.search.trim()) {
        const query = filterState.search.toLowerCase();
        const matchesTitle = (card.title || "").toLowerCase().includes(query);
        const matchesDesc = (card.description || "").toLowerCase().includes(query);
        if (!matchesTitle && !matchesDesc) return false;
      }

      // 2. Priority
      const cardPriority = card.priority || "medium";
      if (filterState.priority !== "all" && cardPriority !== filterState.priority) {
        return false;
      }

      // 3. Label
      if (filterState.labelId !== "all") {
        const hasLabel = (card.labels || []).some((l) => l.id === filterState.labelId);
        if (!hasLabel) return false;
      }

      // 4. Assignee
      if (filterState.assigneeId !== "all") {
        const hasAssignee = (card.assignees || []).some((a) => a.user_id === filterState.assigneeId);
        if (!hasAssignee) return false;
      }

      // 5. Only my cards
      if (filterState.onlyMyCards && user?.id) {
        const isMyCard =
          card.creator_id === user.id ||
          (card.assignees || []).some((a) => a.user_id === user.id);
        if (!isMyCard) return false;
      }

      // 6. Due date (cards without a due_date must be excluded when filtering by dueDate)
      if (filterState.dueDate !== "all") {
        if (!card.due_date) return false;
        const d = parseISO(card.due_date);
        if (filterState.dueDate === "overdue" && (!isPast(d) || isToday(d))) return false;
        if (filterState.dueDate === "today" && !isToday(d)) return false;
        if (filterState.dueDate === "week" && !isThisWeek(d)) return false;
      }

      return true;
    });
  }, [cards, currentBoardLists, selectedBoardId, filterState, user?.id]);

  const activeProject = projects.find((p) => p.id === selectedProjectId);
  const activeHourlyRate = activeProject?.default_hourly_rate ?? 0;

  const resolveCardHourlyRate = useCallback(
    (card: KanbanCardWithDetails): number => {
      if (card.assignees && card.assignees.length > 0) {
        const firstAssignee = members.find((m) => m.user_id === card.assignees![0].user_id);
        if (firstAssignee?.hourly_rate && firstAssignee.hourly_rate > 0) {
          return firstAssignee.hourly_rate;
        }
      }
      return activeHourlyRate;
    },
    [members, activeHourlyRate]
  );

  const hasRunningStopwatchInProject = useMemo(() => {
    const projectBoardIds = new Set(projectBoards.map((b) => b.id));
    return cards.some(
      (c) =>
        (projectBoardIds.has(c.board_id) || c.project_id === selectedProjectId) &&
        Boolean(c.stopwatch_started_at)
    );
  }, [cards, projectBoards, selectedProjectId]);

  const [liveNowMs, setLiveNowMs] = useState<number>(0);
  useEffect(() => {
    if (!mounted || !hasRunningStopwatchInProject) return;
    setLiveNowMs(Date.now());
    const id = window.setInterval(() => {
      setLiveNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [mounted, hasRunningStopwatchInProject]);

  // Calculate total burned labor VND from all cards in project (gate active stopwatch elapsed delta behind mounted for SSR hydration safety)
  const totalBurnedLaborVnd = useMemo(() => {
    const projectBoardIds = new Set(projectBoards.map((b) => b.id));
    const effectiveNow = liveNowMs || Date.now();

    return cards
      .filter((c) => projectBoardIds.has(c.board_id) || c.project_id === selectedProjectId)
      .reduce((sum, card) => {
        let seconds = card.stopwatch_total_seconds || 0;
        if (mounted && card.stopwatch_started_at) {
          const start = new Date(card.stopwatch_started_at).getTime();
          if (Number.isFinite(start)) {
            seconds += Math.max(0, Math.floor((effectiveNow - start) / 1000));
          }
        }
        const rate = resolveCardHourlyRate(card);
        return sum + Math.round((seconds / 3600) * rate);
      }, 0);
  }, [cards, selectedProjectId, projectBoards, mounted, liveNowMs, resolveCardHourlyRate]);

  const handleCreateFromTemplate = async (template: "feature" | "bug" | "meeting") => {
    const firstList = currentBoardLists[0];
    if (!firstList || !selectedBoardId || !selectedProjectId) {
      toast.warning("Vui lòng tạo ít nhất 1 cột trong bảng trước khi tạo thẻ từ mẫu.");
      return;
    }

    const templateMap = {
      feature: {
        title: "[Feature] Tính năng mới cần triển khai",
        description:
          "## Mục tiêu\n- Mô tả ngắn gọn giá trị cho người dùng\n\n## Tiêu chí nghiệm thu (AC)\n- [ ] Hoàn thiện giao diện & luồng xử lý\n- [ ] Kiểm thử trên Demo & Production",
        priority: "high" as const,
      },
      bug: {
        title: "[Bug] Sửa lỗi phát sinh trên hệ thống",
        description:
          "## Các bước tái hiện\n1. ...\n\n## Hành vi mong muốn\n- ...\n\n## Nguyên nhân gốc & hướng sửa\n- ...",
        priority: "urgent" as const,
      },
      meeting: {
        title: "[Action] Đầu việc cần xử lý sau cuộc họp",
        description:
          "## Bối cảnh cuộc họp\n- Người liên quan:\n- Deadline cam kết:\n\n## Việc cần làm\n- [ ] Gửi biên bản & chốt bước tiếp theo",
        priority: "medium" as const,
      },
    };

    const chosen = templateMap[template];
    const maxPos = cards
      .filter((c) => c.list_id === firstList.id)
      .reduce((m, c) => Math.max(m, c.position || 0), 0);

    if (isDemo) {
      const nowIso = new Date().toISOString();
      const newCard: KanbanCardWithDetails = {
        id: `card-tpl-${Date.now()}`,
        list_id: firstList.id,
        board_id: selectedBoardId,
        project_id: selectedProjectId,
        creator_id: user?.id || "demo-user",
        title: chosen.title,
        description: chosen.description,
        position: maxPos + 1000,
        priority: chosen.priority,
        due_date: null,
        is_completed: false,
        cover_attachment_id: null,
        stopwatch_total_seconds: 0,
        stopwatch_started_at: null,
        estimated_seconds: 3600,
        checklist_total: 0,
        checklist_completed: 0,
        google_calendar_event_id: null,
        created_at: nowIso,
        updated_at: nowIso,
        assignees: [],
        labels: [],
      };
      setCards((prev) => [...prev, newCard]);
      setSelectedCardForModal(newCard);
      setIsCardModalOpen(true);
      toast.success(`Đã tạo thẻ từ mẫu vào cột "${firstList.name}"!`);
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const offlineId = crypto.randomUUID();
      const offlineNow = new Date().toISOString();
      const offlineCard: KanbanCardWithDetails = {
        id: offlineId,
        board_id: selectedBoardId,
        list_id: firstList.id,
        project_id: selectedProjectId,
        creator_id: user?.id || "",
        title: chosen.title,
        description: chosen.description,
        position: maxPos + 1000,
        priority: chosen.priority,
        due_date: null,
        is_completed: false,
        cover_attachment_id: null,
        stopwatch_total_seconds: 0,
        stopwatch_started_at: null,
        estimated_seconds: 3600,
        checklist_total: 0,
        checklist_completed: 0,
        google_calendar_event_id: null,
        created_at: offlineNow,
        updated_at: offlineNow,
        assignees: [],
        labels: [],
      };
      setCards((prev) => dedupeById([...prev, offlineCard]));
      setSelectedCardForModal(offlineCard);
      setIsCardModalOpen(true);
      await enqueueOfflineMutation({
        userId: user?.id,
        entityType: "cards",
        action: "INSERT",
        entityId: offlineId,
        payload: offlineCard as unknown as Record<string, unknown>,
      });
      toast.info("Đang ngoại tuyến — đã lưu thẻ mẫu vào hàng đợi đồng bộ!");
      return;
    }

    const res = await createCardAction(
      selectedBoardId,
      firstList.id,
      selectedProjectId,
      chosen.title,
      chosen.priority,
      maxPos + 1000
    );

    if (res.success && res.card) {
      const descRes = await updateCardDetailsAction(res.card.id, {
        description: chosen.description,
      });
      if (!descRes.success) {
        toast.error(descRes.error || "Đã tạo thẻ nhưng không thể cập nhật mô tả mẫu.");
      }
      const created: KanbanCardWithDetails = {
        ...res.card,
        description: descRes.success ? chosen.description : res.card.description || "",
        assignees: [],
        labels: [],
      };
      setCards((prev) => [...prev, created]);
      setSelectedCardForModal(created);
      setIsCardModalOpen(true);
      if (descRes.success) {
        toast.success(`Đã tạo thẻ từ mẫu vào cột "${firstList.name}"!`);
      }
    } else {
      toast.error(res.error || "Không thể tạo thẻ từ mẫu.");
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-[calc(100vh-140px)] w-full items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm font-medium text-muted-foreground">
            Đang tải Projects & Kanban Boards...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[calc(100dvh-6rem)] md:h-[calc(100dvh-3rem)] w-full space-y-3">
      {/* Project & Board Switcher Header */}
      <ProjectSidebarSelector
        projects={projects}
        selectedProjectId={selectedProjectId}
        selectedBoardId={selectedBoardId}
        boards={projectBoards}
        members={currentProjectMembers}
        onSelectProject={handleSelectProject}
        onSelectBoard={handleSelectBoard}
        onCreateProject={handleCreateProject}
        onUpdateProject={handleUpdateProject}
        onDeleteProject={handleDeleteProject}
        onClearAllProjects={handleClearAllProjects}
        onCreateBoard={handleCreateBoard}
        onUpdateBoard={handleUpdateBoard}
        onDeleteBoard={handleDeleteBoard}
        onOpenMembersModal={() => setIsMembersModalOpen(true)}
        readOnly={isViewer}
        isNewProjectOpen={isNewProjectModalOpen}
        onNewProjectOpenChange={setIsNewProjectModalOpen}
        isNewBoardOpen={isNewBoardModalOpen}
        onNewBoardOpenChange={setIsNewBoardModalOpen}
      />

      {isViewer && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <span className="font-semibold">Chế độ Chỉ xem (Viewer):</span>
          <span>Bạn chỉ có quyền xem bảng dự án này và không thể chỉnh sửa nội dung.</span>
        </div>
      )}

      {/* Main Workspace Body */}
      {projects.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center rounded-2xl border border-dashed bg-card/40 my-auto">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-4 shadow-xs">
            <FolderPlus className="h-8 w-8" />
          </div>
          <h2 className="text-xl font-bold tracking-tight text-foreground">
            Không gian làm việc đang trống
          </h2>
          <p className="mt-2 text-sm text-muted-foreground max-w-md">
            Chưa có dự án hay bảng công việc nào. Hãy khởi tạo dự án đầu tiên của bạn để bắt đầu quản lý công việc và quy trình Kanban.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              onClick={() => setIsNewProjectModalOpen(true)}
              className="gap-2 shadow-xs"
            >
              <Plus className="h-4 w-4" />
              <span>Tạo Dự Án Đầu Tiên</span>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Filter Bar & Budget Burn Card */}
          <BoardHeaderFilter
            project={activeProject}
            labels={currentBoardLabels}
            members={currentProjectMembers}
            currentUserId={user?.id}
            filterState={filterState}
            onFilterChange={setFilterState}
            totalBurnedLaborVnd={totalBurnedLaborVnd}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onCreateFromTemplate={handleCreateFromTemplate}
            onCreateLabel={handleCreateLabel}
            onDeleteLabel={handleDeleteLabel}
            readOnly={isViewer}
          />

          {/* Main Kanban Interactive Drag-and-Drop or Table View Area */}
          <div className="flex-1 min-h-0 overflow-x-hidden md:overflow-hidden">
            {isSwitchingBoard ? (
              <div className="flex h-full items-center justify-center rounded-xl border bg-card/40 p-8">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  <span>Đang chuyển bảng Kanban...</span>
                </div>
              </div>
            ) : projectBoards.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed bg-card/30 p-8 text-center space-y-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <LayoutGrid className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-foreground">
                    Dự án &quot;{activeProject?.name || "Hiện tại"}&quot; chưa có Bảng Kanban nào
                  </h3>
                  <p className="text-xs text-muted-foreground max-w-sm">
                    Khởi tạo bảng đầu tiên để bắt đầu thêm các cột quy trình và thẻ công việc kéo thả.
                  </p>
                </div>
                <Button
                  onClick={() => setIsNewBoardModalOpen(true)}
                  className="gap-2 text-xs"
                >
                  <Plus className="h-4 w-4" />
                  <span>Tạo Bảng Kanban Đầu Tiên</span>
                </Button>
              </div>
            ) : currentBoardLists.length > 0 ? (
              viewMode === "table" ? (
                <BoardTableView
                  lists={currentBoardLists}
                  cards={filteredCards}
                  hourlyRate={activeHourlyRate}
                  readOnly={isViewer}
                  getCardHourlyRate={resolveCardHourlyRate}
                  onCardClick={handleOpenCardModal}
                  onToggleCompleteCard={handleToggleCompleteCard}
                  onMoveCardToList={handleMoveCardToList}
                />
              ) : (
                <KanbanBoard
                  boardId={selectedBoardId}
                  projectId={selectedProjectId}
                  lists={currentBoardLists}
                  cards={filteredCards}
                  allBoardCards={cards.filter((c) => c.board_id === selectedBoardId)}
                  labels={currentBoardLabels}
                  hourlyRate={activeHourlyRate}
                  readOnly={isViewer}
                  getCardHourlyRate={resolveCardHourlyRate}
                  onCardClick={handleOpenCardModal}
                  onToggleCompleteCard={handleToggleCompleteCard}
                  onCardTimeUpdated={handleCardTimeUpdated}
                  onMoveCard={handleMoveCard}
                  onMoveList={handleMoveList}
                  onQuickAddCard={handleQuickAddCard}
                  onCreateList={handleCreateList}
                  onUpdateList={handleUpdateList}
                  onDeleteList={handleDeleteList}
                />
              )
            ) : (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center space-y-3">
                <p className="text-base font-semibold">Chưa có danh sách nào trong bảng này</p>
                <p className="text-xs text-muted-foreground max-w-sm">
                  Tạo cột đầu tiên (VD: Cần làm, Đang thực hiện, Hoàn thành) để bắt đầu quản lý công việc kéo thả.
                </p>
                <Button
                  size="sm"
                  onClick={() =>
                    handleCreateList(selectedBoardId, selectedProjectId, "Cần làm").catch(() => {})
                  }
                  className="text-xs"
                >
                  Tạo cột &quot;Cần làm&quot;
                </Button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Quick Create Card Dialog (from Command Palette ?action=new-card) */}
      <Dialog open={isQuickCardDialogOpen} onOpenChange={setIsQuickCardDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const clean = quickCardTitle.trim();
              if (!clean || !quickCardListId) return;
              setIsQuickCardDialogOpen(false);
              await handleQuickAddCard(quickCardListId, clean);
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Tạo thẻ Kanban mới</DialogTitle>
              <DialogDescription>
                Thẻ sẽ được thêm vào cột &quot;
                {currentBoardLists.find((l) => l.id === quickCardListId)?.name || currentBoardLists[0]?.name || "Đầu tiên"}
                &quot;.
              </DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              placeholder="Nhập tiêu đề công việc..."
              value={quickCardTitle}
              onChange={(e) => setQuickCardTitle(e.target.value)}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsQuickCardDialogOpen(false)}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={!quickCardTitle.trim()}>
                Tạo thẻ
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Card Detail Modal */}
      {isCardModalOpen && (
        <CardDetailModal
          card={selectedCardForModal}
          isOpen={isCardModalOpen}
          onClose={() => setIsCardModalOpen(false)}
          lists={currentBoardLists}
          labels={currentBoardLabels}
          members={currentProjectMembers}
          hourlyRate={selectedCardForModal ? resolveCardHourlyRate(selectedCardForModal) : activeHourlyRate}
          readOnly={isViewer}
          onMoveCardToList={handleMoveCardToList}
          onCardUpdated={handleCardUpdated}
          onCardDeleted={handleCardDeleted}
        />
      )}

      {/* Project Members Modal */}
      {activeProject && isMembersModalOpen && (
        <ProjectMembersModal
          key={activeProject.id}
          isOpen={isMembersModalOpen}
          onClose={() => setIsMembersModalOpen(false)}
          project={activeProject}
          members={currentProjectMembers}
          onMembersUpdated={() => handleRefreshMembers(activeProject.id)}
          onDemoMembersChange={isDemo ? setMembers : undefined}
        />
      )}
    </div>
  );
}
