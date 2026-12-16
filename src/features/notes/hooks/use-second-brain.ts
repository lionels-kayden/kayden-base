"use client";

import { useState, useMemo, useCallback, useEffect } from "react";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  isWorkspaceBlankMode,
} from "@/lib/offline/local-persistence";
import { NoteWithDetails, NotebookWithNotesCount } from "@/types/database.types";
import { findSearchSnippet } from "../utils/second-brain-utils";
import { format, isValid, parseISO } from "date-fns";

export type NoteSortOption = "updated" | "title" | "words";

export interface UseSecondBrainProps {
  initialNotes: NoteWithDetails[];
  initialNotebooks: NotebookWithNotesCount[];
  isDemo?: boolean;
}

export function useSecondBrain({
  initialNotes,
  initialNotebooks,
  isDemo = true,
}: UseSecondBrainProps) {
  const [demoNotes, setDemoNotes] = useLocalPersistentState<NoteWithDetails[]>(
    DEMO_STORAGE_KEYS.NOTES_LIST,
    () => (isDemo && !isWorkspaceBlankMode() ? initialNotes : [])
  );
  const [prodNotes, setProdNotes] = useState<NoteWithDetails[]>(() =>
    isDemo ? [] : initialNotes
  );
  const notes = isDemo ? demoNotes : prodNotes;
  const setNotes = isDemo ? setDemoNotes : setProdNotes;

  const [demoNotebooks, setDemoNotebooks] = useLocalPersistentState<NotebookWithNotesCount[]>(
    DEMO_STORAGE_KEYS.NOTES_NOTEBOOKS,
    () => (isDemo && !isWorkspaceBlankMode() ? initialNotebooks : [])
  );
  const [prodNotebooks, setProdNotebooks] = useState<NotebookWithNotesCount[]>(() =>
    isDemo ? [] : initialNotebooks
  );
  const notebooks = isDemo ? demoNotebooks : prodNotebooks;
  const setNotebooks = isDemo ? setDemoNotebooks : setProdNotebooks;

  const [activeNoteId, setActiveNoteId] = useState<string | null>(
    notes.length > 0 ? notes[0].id : initialNotes.length > 0 ? initialNotes[0].id : null
  );

  // Reconcile activeNoteId whenever notes list changes (e.g., deletion or remote load)
  useEffect(() => {
    if (notes.length === 0) {
      if (activeNoteId !== null) setActiveNoteId(null);
      return;
    }
    if (!activeNoteId || !notes.some((n) => n.id === activeNoteId)) {
      setActiveNoteId(notes[0].id);
    }
  }, [notes, activeNoteId]);

  // Filters & sorting
  const [selectedNotebookId, setSelectedNotebookId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedNoteType, setSelectedNoteType] = useState<string | null>(null);
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState<NoteSortOption>("updated");
  const [resurfaceOffset, setResurfaceOffset] = useState(0);

  // Extract all unique tags across notes with counts
  const allTagsWithCounts = useMemo(() => {
    const tagCountMap: Record<string, number> = {};
    notes.forEach((note) => {
      note.tags.forEach((tag) => {
        const clean = tag.trim().toLowerCase();
        if (clean) {
          tagCountMap[clean] = (tagCountMap[clean] || 0) + 1;
        }
      });
    });
    return Object.entries(tagCountMap)
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
  }, [notes]);

  // Compute filtered & sorted notes list + diacritic-insensitive search snippets
  const { filteredNotes, searchSnippetsById } = useMemo(() => {
    const snippets: Record<string, { snippet: string; highlightTerm: string }> = {};
    const scores = new Map<string, number>();

    const matches = notes.filter((note) => {
      if (showArchived ? !note.is_archived : note.is_archived) return false;

      // 1. Diacritic-insensitive search term
      if (searchTerm.trim()) {
        const res = findSearchSnippet(note, searchTerm);
        if (!res.matched) return false;
        scores.set(note.id, res.score);
        snippets[note.id] = {
          snippet: res.snippet,
          highlightTerm: res.highlightTerm,
        };
      }

      // 2. Notebook
      if (selectedNotebookId && note.notebook_id !== selectedNotebookId) {
        return false;
      }

      // 3. Tag
      if (
        selectedTag &&
        !note.tags.map((t) => t.toLowerCase()).includes(selectedTag.toLowerCase())
      ) {
        return false;
      }

      // 4. Note type
      if (selectedNoteType && note.note_type !== selectedNoteType) {
        return false;
      }

      // 5. Pinned
      if (onlyPinned && !note.is_pinned) {
        return false;
      }

      return true;
    });

    const sorted = [...matches].sort((a, b) => {
      if (searchTerm.trim()) {
        const scoreDiff = (scores.get(b.id) || 0) - (scores.get(a.id) || 0);
        if (scoreDiff !== 0) return scoreDiff;
      }

      if (sortBy === "title") {
        return a.title.localeCompare(b.title, "vi");
      }
      if (sortBy === "words") {
        return (b.word_count || 0) - (a.word_count || 0);
      }

      // Default: pinned first, then newest updated_at
      if (a.is_pinned !== b.is_pinned) {
        return a.is_pinned ? -1 : 1;
      }
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });

    return { filteredNotes: sorted, searchSnippetsById: snippets };
  }, [notes, searchTerm, selectedNotebookId, selectedTag, selectedNoteType, onlyPinned, showArchived, sortBy]);

  // All YYYY-MM-DD dates with a Daily Journal entry
  const journalDatesSet = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      if (n.note_type === "daily_journal" && n.journal_date) {
        set.add(n.journal_date);
      }
    }
    return set;
  }, [notes]);

  // Deterministic older note resurfacing ("Nhắc lại tri thức")
  const resurfaceCandidate = useMemo(() => {
    const pool = notes.filter((n) => !n.is_archived && n.id !== activeNoteId);
    if (pool.length === 0) return null;
    const sortedOldest = [...pool].sort(
      (a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()
    );
    const idx = ((resurfaceOffset % sortedOldest.length) + sortedOldest.length) % sortedOldest.length;
    return sortedOldest[idx];
  }, [notes, activeNoteId, resurfaceOffset]);

  const shuffleResurface = useCallback(() => {
    setResurfaceOffset((prev) => prev + 1);
  }, []);

  // Get currently active note
  const activeNote = useMemo(() => {
    return notes.find((n) => n.id === activeNoteId) || null;
  }, [notes, activeNoteId]);

  // Daily Journal handler
  const openDailyJournal = useCallback(
    (targetDate?: string) => {
      const dateStr = targetDate || format(new Date(), "yyyy-MM-dd");
      const parsedTarget = parseISO(dateStr);
      const dateFormatted = format(
        isValid(parsedTarget) ? parsedTarget : new Date(),
        "dd/MM/yyyy"
      );

      // Check if daily journal already exists for this date
      const existing = notes.find(
        (n) => n.note_type === "daily_journal" && n.journal_date === dateStr
      );

      setSelectedNoteType("daily_journal");
      setSelectedNotebookId(null);
      setSelectedTag(null);
      setOnlyPinned(false);

      if (existing) {
        setActiveNoteId(existing.id);
        return existing;
      } else {
        // Create draft journal note in local state (prefixed draft- so server inserts on first save)
        const newJournal: NoteWithDetails = {
          id: `draft-journal-${dateStr}`,
          user_id: isDemo ? "demo-user" : "current-user",
          notebook_id: null,
          project_id: null,
          linked_card_id: null,
          linked_contact_id: null,
          title: `Nhật ký ngày ${dateFormatted}`,
          content: `# Nhật ký ngày ${dateFormatted}\n\n## 🎯 Mục tiêu quan trọng hôm nay (Top 3)\n- [ ] 1. \n- [ ] 2. \n- [ ] 3. \n\n## 📝 Ghi chú làm việc & Suy ngẫm\n\n\n## 🙏 3 Điều biết ơn hôm nay\n1. \n2. \n3. \n\n## 💡 Bài học rút ra\n`,
          excerpt: `Nhật ký ngày ${dateFormatted} - Mục tiêu và suy ngẫm cá nhân`,
          note_type: "daily_journal",
          journal_date: dateStr,
          source_url: null,
          tags: ["nhat-ky", "daily"],
          is_pinned: true,
          is_archived: false,
          word_count: 50,
          embedding: null,
          attached_drive_file_ids: [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          attachments: [],
        };

        setNotes((prev) => [newJournal, ...prev]);
        setActiveNoteId(newJournal.id);
        return newJournal;
      }
    },
    [notes, isDemo, setNotes]
  );

  return {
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

    // Filters & sorting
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

    // Helpers
    openDailyJournal,
  };
}
