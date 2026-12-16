"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  KanbanList,
  KanbanCardWithDetails,
  BoardLabel,
} from "@/types/database.types";
import {
  getBoardCardsAction,
  getBoardListsAction,
  updateCardPositionAction,
  updateListPositionAction,
} from "../actions";
import { toast } from "sonner";

interface UseBoardRealtimeProps {
  boardId: string;
  initialLists: KanbanList[];
  initialCards: KanbanCardWithDetails[];
  initialLabels: BoardLabel[];
}

export function useBoardRealtime({
  boardId,
  initialLists,
  initialCards,
  initialLabels,
}: UseBoardRealtimeProps) {
  const [lists, setLists] = useState<KanbanList[]>(initialLists);
  const [cards, setCards] = useState<KanbanCardWithDetails[]>(initialCards);
  const [labels, setLabels] = useState<BoardLabel[]>(initialLabels);
  const [isLoading, setIsLoading] = useState(false);

  const listsRef = useRef(lists);
  listsRef.current = lists;

  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  // Sync when initial props change
  useEffect(() => {
    setLists(initialLists);
    setCards(initialCards);
    setLabels(initialLabels);
  }, [initialLists, initialCards, initialLabels]);

  // Refresh lists and cards
  const refreshBoard = useCallback(async () => {
    if (!boardId) return;
    setIsLoading(true);
    try {
      const [listsRes, cardsRes] = await Promise.all([
        getBoardListsAction(boardId),
        getBoardCardsAction(boardId),
      ]);

      if (listsRes.success && listsRes.lists) {
        setLists(listsRes.lists);
      }
      if (cardsRes.success && cardsRes.cards) {
        setCards(cardsRes.cards);
      }
    } catch (err: any) {
      console.error("Lỗi khi tải lại dữ liệu bảng:", err);
    } finally {
      setIsLoading(false);
    }
  }, [boardId]);

  const refreshBoardRef = useRef(refreshBoard);
  refreshBoardRef.current = refreshBoard;

  // Supabase Realtime Subscription (skipped in Demo Mode; pauses channel after 60s hidden to save Free-tier slots)
  useEffect(() => {
    if (!boardId || isLocalDemoMode()) return;

    const supabase = createClient();
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;
    let hiddenTimer: number | null = null;
    let pausedByVisibility = false;

    const createSubscribedChannel = () => {
      const ch = supabase
        .channel(`board-realtime-${boardId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "lists",
            filter: `board_id=eq.${boardId}`,
          },
          (payload) => {
            if (payload.eventType === "INSERT") {
              const newList = payload.new as KanbanList;
              setLists((prev) => {
                if (prev.some((l) => l.id === newList.id)) return prev;
                return [...prev, newList].sort((a, b) => a.position - b.position);
              });
            } else if (payload.eventType === "UPDATE") {
              const updated = payload.new as KanbanList;
              setLists((prev) =>
                prev
                  .map((l) => (l.id === updated.id ? { ...l, ...updated } : l))
                  .sort((a, b) => a.position - b.position)
              );
            } else if (payload.eventType === "DELETE") {
              const deletedId = (payload.old as { id: string }).id;
              setLists((prev) => prev.filter((l) => l.id !== deletedId));
              setCards((prev) => prev.filter((c) => c.list_id !== deletedId));
            }
          }
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "cards",
            filter: `board_id=eq.${boardId}`,
          },
          async (payload) => {
            if (payload.eventType === "INSERT") {
              const newCard = payload.new as KanbanCardWithDetails;
              setCards((prev) => {
                if (prev.some((c) => c.id === newCard.id)) return prev;
                return [
                  ...prev,
                  {
                    ...newCard,
                    assignees: [],
                    labels: [],
                    checklists: [],
                    attachments: [],
                  },
                ].sort((a, b) => a.position - b.position);
              });
            } else if (payload.eventType === "UPDATE") {
              const updated = payload.new as Partial<KanbanCardWithDetails> & { id: string };
              setCards((prev) =>
                prev
                  .map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
                  .sort((a, b) => a.position - b.position)
              );
            } else if (payload.eventType === "DELETE") {
              const deletedId = (payload.old as { id: string }).id;
              setCards((prev) => prev.filter((c) => c.id !== deletedId));
            }
          }
        )
        .subscribe();
      return ch;
    };

    if (document.visibilityState === "hidden") {
      pausedByVisibility = true;
    } else {
      activeChannel = createSubscribedChannel();
    }

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (hiddenTimer === null && activeChannel) {
          hiddenTimer = window.setTimeout(() => {
            hiddenTimer = null;
            if (document.visibilityState === "hidden" && activeChannel) {
              supabase.removeChannel(activeChannel);
              activeChannel = null;
              pausedByVisibility = true;
            }
          }, 60_000);
        }
      } else if (document.visibilityState === "visible") {
        if (hiddenTimer !== null) {
          window.clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        if (pausedByVisibility || !activeChannel) {
          pausedByVisibility = false;
          activeChannel = createSubscribedChannel();
          refreshBoardRef.current().catch(() => {});
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
      }
      if (activeChannel) {
        supabase.removeChannel(activeChannel);
        activeChannel = null;
      }
    };
  }, [boardId]);

  // Optimistic Move Card
  const moveCardOptimistic = useCallback(
    async (cardId: string, targetListId: string, targetPosition: number) => {
      const prevCards = [...cardsRef.current];

      // Optimistic update
      setCards((prev) =>
        prev
          .map((card) => {
            if (card.id === cardId) {
              return {
                ...card,
                list_id: targetListId,
                position: targetPosition,
              };
            }
            return card;
          })
          .sort((a, b) => a.position - b.position)
      );

      // Server update
      const res = await updateCardPositionAction(cardId, targetListId, targetPosition);
      if (!res.success) {
        toast.error(res.error || "Không thể di chuyển thẻ, đang hoàn tác...");
        setCards(prevCards);
      }
    },
    []
  );

  // Optimistic Move List
  const moveListOptimistic = useCallback(
    async (listId: string, targetPosition: number) => {
      const prevLists = [...listsRef.current];

      setLists((prev) =>
        prev
          .map((l) => (l.id === listId ? { ...l, position: targetPosition } : l))
          .sort((a, b) => a.position - b.position)
      );

      const res = await updateListPositionAction(listId, targetPosition);
      if (!res.success) {
        toast.error(res.error || "Không thể sắp xếp danh sách, đang hoàn tác...");
        setLists(prevLists);
      }
    },
    []
  );

  // Local helper mutators
  const addCardLocal = useCallback((card: KanbanCardWithDetails) => {
    setCards((prev) => [...prev, card].sort((a, b) => a.position - b.position));
  }, []);

  const updateCardLocal = useCallback(
    (cardId: string, updates: Partial<KanbanCardWithDetails>) => {
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, ...updates } : c))
      );
    },
    []
  );

  const deleteCardLocal = useCallback((cardId: string) => {
    setCards((prev) => prev.filter((c) => c.id !== cardId));
  }, []);

  const addListLocal = useCallback((list: KanbanList) => {
    setLists((prev) => [...prev, list].sort((a, b) => a.position - b.position));
  }, []);

  const updateListLocal = useCallback(
    (listId: string, updates: Partial<KanbanList>) => {
      setLists((prev) =>
        prev
          .map((l) => (l.id === listId ? { ...l, ...updates } : l))
          .sort((a, b) => a.position - b.position)
      );
    },
    []
  );

  const deleteListLocal = useCallback((listId: string) => {
    setLists((prev) => prev.filter((l) => l.id !== listId));
    setCards((prev) => prev.filter((c) => c.list_id !== listId));
  }, []);

  return {
    lists,
    cards,
    labels,
    isLoading,
    refreshBoard,
    moveCardOptimistic,
    moveListOptimistic,
    addCardLocal,
    updateCardLocal,
    deleteCardLocal,
    addListLocal,
    updateListLocal,
    deleteListLocal,
    setLabels,
  };
}

