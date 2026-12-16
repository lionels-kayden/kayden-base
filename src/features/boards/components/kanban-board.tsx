"use client";

import React, { useState, useMemo, useCallback } from "react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  closestCorners,
  pointerWithin,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  CollisionDetection,
  DragStartEvent,
  DragOverEvent,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { Plus, X } from "lucide-react";
import {
  KanbanList,
  KanbanCardWithDetails,
  BoardLabel,
} from "@/types/database.types";
import { KanbanListColumn, KanbanListPreview } from "./kanban-list";
import { KanbanCardPreview } from "./kanban-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface KanbanBoardProps {
  boardId: string;
  projectId: string;
  lists: KanbanList[];
  cards: KanbanCardWithDetails[];
  allBoardCards?: KanbanCardWithDetails[];
  labels: BoardLabel[];
  hourlyRate?: number;
  readOnly?: boolean;
  getCardHourlyRate?: (card: KanbanCardWithDetails) => number;
  onCardClick: (card: KanbanCardWithDetails) => void;
  onToggleCompleteCard?: (cardId: string, currentCompleted: boolean) => void;
  onCardTimeUpdated?: (
    cardId: string,
    totalSeconds: number,
    startedAt: string | null
  ) => void;
  onMoveCard: (cardId: string, targetListId: string, targetPosition: number) => Promise<void>;
  onMoveList: (listId: string, targetPosition: number) => Promise<void>;
  onQuickAddCard: (listId: string, title: string) => Promise<void>;
  onCreateList: (boardId: string, projectId: string, name: string) => Promise<void>;
  onUpdateList: (listId: string, updates: Partial<KanbanList>) => Promise<void>;
  onDeleteList: (listId: string) => Promise<void>;
}

export function KanbanBoard({
  boardId,
  projectId,
  lists,
  cards,
  allBoardCards,
  hourlyRate = 0,
  readOnly = false,
  getCardHourlyRate,
  onCardClick,
  onToggleCompleteCard,
  onCardTimeUpdated,
  onMoveCard,
  onMoveList,
  onQuickAddCard,
  onCreateList,
  onUpdateList,
  onDeleteList,
}: KanbanBoardProps) {
  const [activeItem, setActiveItem] = useState<{
    type: "Card" | "List";
    card?: KanbanCardWithDetails;
    list?: KanbanList;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    cardId: string;
    overListId: string;
  } | null>(null);

  const [isAddingList, setIsAddingList] = useState(false);
  const [newListTitle, setNewListTitle] = useState("");
  const [isSubmittingList, setIsSubmittingList] = useState(false);
  const isSubmittingListRef = React.useRef(false);

  // Deduplicate and strictly sort lists by position
  const dedupedLists = useMemo(() => {
    const seen = new Set<string>();
    return lists
      .filter((l) => {
        if (!l || !l.id || seen.has(l.id)) return false;
        seen.add(l.id);
        return true;
      })
      .sort((a, b) => a.position - b.position);
  }, [lists]);

  // Group unfiltered board cards by list_id so DnD positions never collide with filtered-out cards
  const allCardsByList = useMemo(() => {
    const source = allBoardCards ?? cards;
    const map = new Map<string, KanbanCardWithDetails[]>();
    dedupedLists.forEach((l) => map.set(l.id, []));
    const seenCardIds = new Set<string>();
    source.forEach((c) => {
      if (!c || !c.id || seenCardIds.has(c.id)) return;
      seenCardIds.add(c.id);
      const listCards = map.get(c.list_id);
      if (listCards) {
        listCards.push(c);
      }
    });
    map.forEach((cList) => cList.sort((a, b) => a.position - b.position));
    return map;
  }, [dedupedLists, allBoardCards, cards]);

  // Group visible cards by list_id (incorporating live cross-column dragPreview)
  const cardsByList = useMemo(() => {
    const map = new Map<string, KanbanCardWithDetails[]>();
    dedupedLists.forEach((l) => map.set(l.id, []));
    const seenCardIds = new Set<string>();
    cards.forEach((c) => {
      if (!c || !c.id || seenCardIds.has(c.id)) return;
      seenCardIds.add(c.id);
      const effectiveListId =
        dragPreview && dragPreview.cardId === c.id ? dragPreview.overListId : c.list_id;
      const listCards = map.get(effectiveListId);
      if (listCards) {
        listCards.push(c);
      }
    });
    // Ensure cards are sorted by position within each list
    map.forEach((cList) => cList.sort((a, b) => a.position - b.position));
    return map;
  }, [dedupedLists, cards, dragPreview]);

  // Configure Sensors (5px distance constraint prevents clicks from becoming drags; TouchSensor for mobile/tablet)
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 180,
        tolerance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Multi-container collision detection:
  // - When dragging a List column, match ONLY List droppables so horizontalListSortingStrategy
  //   smoothly shifts columns in real time even when columns contain tall Cards.
  // - When dragging a Card, prefer pointerWithin (handles empty lists cleanly) with closestCorners fallback.
  const collisionDetectionStrategy: CollisionDetection = useCallback((args) => {
    if (args.active.data.current?.type === "List") {
      const listContainers = args.droppableContainers.filter(
        (container) => container.data.current?.type === "List"
      );
      return closestCenter({
        ...args,
        droppableContainers: listContainers,
      });
    }

    const pointerCollisions = pointerWithin(args);
    if (pointerCollisions.length > 0) {
      return pointerCollisions;
    }
    return closestCorners(args);
  }, []);

  const computeTargetListPosition = useCallback(
    (sortedLists: KanbanList[], activeIndex: number, overIndex: number): number => {
      const reordered = arrayMove(sortedLists, activeIndex, overIndex);
      if (overIndex === 0) {
        const nextPos = reordered[1]?.position ?? 1000;
        return nextPos > 2 ? nextPos / 2 : nextPos - 1000;
      }
      if (overIndex === reordered.length - 1) {
        const prevPos = reordered[reordered.length - 2]?.position ?? 0;
        return prevPos + 1000;
      }
      const prevPos = reordered[overIndex - 1].position;
      const nextPos = reordered[overIndex + 1].position;
      if (Math.abs(nextPos - prevPos) < 1e-6) {
        return prevPos;
      }
      return (prevPos + nextPos) / 2;
    },
    []
  );

  const handleStepMoveList = useCallback(
    async (listId: string, direction: "left" | "right") => {
      const activeIndex = dedupedLists.findIndex((l) => l.id === listId);
      if (activeIndex === -1) return;
      const targetIndex = direction === "left" ? activeIndex - 1 : activeIndex + 1;
      if (targetIndex < 0 || targetIndex >= dedupedLists.length) return;
      const newPosition = computeTargetListPosition(dedupedLists, activeIndex, targetIndex);
      await onMoveList(listId, newPosition);
    },
    [dedupedLists, computeTargetListPosition, onMoveList]
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const { active } = event;
    const activeData = active.data.current;

    if (activeData?.type === "List") {
      setActiveItem({ type: "List", list: activeData.list });
    } else if (activeData?.type === "Card") {
      setActiveItem({ type: "Card", card: activeData.card });
    }
  }, []);

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const { active, over } = event;
      if (!over) return;

      const activeId = String(active.id);
      const overId = String(over.id);
      if (activeId === overId) return;

      const activeData = active.data.current;
      const overData = over.data.current;
      if (activeData?.type !== "Card") return;

      let overListId: string | null = null;
      if (overData?.type === "List") {
        overListId = overId;
      } else if (overData?.type === "Card" && overData.card?.list_id) {
        overListId = String(overData.card.list_id);
      }

      if (!overListId) return;

      setDragPreview((prev) => {
        if (prev?.cardId === activeId && prev.overListId === overListId) {
          return prev;
        }
        return { cardId: activeId, overListId: overListId! };
      });
    },
    []
  );

  const handleDragCancel = useCallback(() => {
    setActiveItem(null);
    setDragPreview(null);
  }, []);

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      setActiveItem(null);
      setDragPreview(null);

      if (!over) return;

      const activeId = String(active.id);
      const overId = String(over.id);

      const activeData = active.data.current;
      const overData = over.data.current;

      // 1. DRAGGING A LIST
      if (activeData?.type === "List") {
        // Resolve overListId even when pointer drops over a Card inside a target column
        const overListId =
          overData?.type === "Card" && overData.card?.list_id
            ? String(overData.card.list_id)
            : overId;

        if (activeId === overListId) return;

        const sortedLists = dedupedLists;
        const activeIndex = sortedLists.findIndex((l) => l.id === activeId);
        const overIndex = sortedLists.findIndex((l) => l.id === overListId);

        if (activeIndex === -1 || overIndex === -1 || activeIndex === overIndex) return;

        const newPosition = computeTargetListPosition(sortedLists, activeIndex, overIndex);
        await onMoveList(activeId, newPosition);
        return;
      }

      // 2. DRAGGING A CARD
      if (activeData?.type === "Card") {
        if (activeId === overId) return;

        const sourceCards = allBoardCards ?? cards;
        const activeCard = sourceCards.find((c) => c.id === activeId);
        if (!activeCard) return;

        let targetListId: string = activeCard.list_id;

        if (overData?.type === "List") {
          targetListId = overId;
        } else if (overData?.type === "Card") {
          const overCard = sourceCards.find((c) => c.id === overId);
          if (overCard) {
            targetListId = overCard.list_id;
          }
        }

        const fullTargetCards = allCardsByList.get(targetListId) || [];
        const isSameList = activeCard.list_id === targetListId;
        const targetCardsWithoutActive = fullTargetCards.filter((c) => c.id !== activeId);

        const computeTopPosition = (firstPos: number) =>
          firstPos > 2 ? firstPos / 2 : firstPos - 1000;

        let newPosition: number;

        if (overData?.type === "List" || targetCardsWithoutActive.length === 0) {
          const lastCard = targetCardsWithoutActive[targetCardsWithoutActive.length - 1];
          newPosition = lastCard ? lastCard.position + 1000 : 1000;
        } else if (isSameList) {
          // Direction-aware same-list reordering using unfiltered list indices
          const oldIndex = fullTargetCards.findIndex((c) => c.id === activeId);
          const overFullIndex = fullTargetCards.findIndex((c) => c.id === overId);
          if (oldIndex === -1 || overFullIndex === -1 || oldIndex === overFullIndex) return;

          if (oldIndex < overFullIndex) {
            // Dragged downwards: place AFTER overCard
            const overPos = fullTargetCards[overFullIndex].position;
            const afterCard = fullTargetCards[overFullIndex + 1];
            newPosition = afterCard ? (overPos + afterCard.position) / 2 : overPos + 1000;
          } else {
            // Dragged upwards: place BEFORE overCard
            const overPos = fullTargetCards[overFullIndex].position;
            const beforeCard = fullTargetCards[overFullIndex - 1];
            newPosition = beforeCard
              ? (beforeCard.position + overPos) / 2
              : computeTopPosition(overPos);
          }
        } else {
          // Cross-list drop onto a specific card: place before or after based on active vertical center vs over rect
          const overIdx = targetCardsWithoutActive.findIndex((c) => c.id === overId);
          if (overIdx === -1) {
            const lastCard = targetCardsWithoutActive[targetCardsWithoutActive.length - 1];
            newPosition = lastCard ? lastCard.position + 1000 : 1000;
          } else {
            const activeTop = active.rect.current.translated?.top;
            const overTop = over.rect?.top;
            const overHeight = over.rect?.height || 0;
            const dropBelow =
              activeTop !== undefined &&
              overTop !== undefined &&
              activeTop > overTop + overHeight / 2;

            const overPos = targetCardsWithoutActive[overIdx].position;
            if (dropBelow) {
              const afterCard = targetCardsWithoutActive[overIdx + 1];
              newPosition = afterCard ? (overPos + afterCard.position) / 2 : overPos + 1000;
            } else {
              const beforeCard = targetCardsWithoutActive[overIdx - 1];
              newPosition = beforeCard
                ? (beforeCard.position + overPos) / 2
                : computeTopPosition(overPos);
            }
          }
        }

        if (activeCard.list_id !== targetListId || Math.abs(activeCard.position - newPosition) > 1e-9) {
          await onMoveCard(activeId, targetListId, newPosition);
        }
      }
    },
    [dedupedLists, allBoardCards, cards, allCardsByList, computeTargetListPosition, onMoveList, onMoveCard]
  );

  const handleCreateListSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const title = newListTitle.trim();
    if (!title || isSubmittingListRef.current) return;

    try {
      isSubmittingListRef.current = true;
      setIsSubmittingList(true);
      await onCreateList(boardId, projectId, title);
      setNewListTitle("");
      setIsAddingList(false);
    } catch (err) {
      if (!(err instanceof Error && err.message === "__HANDLED__")) {
        toast.error("Không thể tạo danh sách.");
      }
    } finally {
      isSubmittingListRef.current = false;
      setIsSubmittingList(false);
    }
  };

  return (
    <DndContext
      id="kanban-dnd-context"
      sensors={sensors}
      collisionDetection={collisionDetectionStrategy}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      {/* Mobile Column Jump Bar (instant horizontal navigation on touchscreens) */}
      {dedupedLists.length > 0 && (
        <div
          aria-label="Chuyển nhanh cột Kanban"
          className="md:hidden flex items-center gap-1.5 overflow-x-auto pb-2 mb-1 no-scrollbar"
        >
          {dedupedLists.map((list) => {
            const count = (cardsByList.get(list.id) || []).length;
            return (
              <button
                key={list.id}
                type="button"
                onClick={() => {
                  document.getElementById(`kanban-col-${list.id}`)?.scrollIntoView({
                    behavior: "smooth",
                    inline: "start",
                    block: "nearest",
                  });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border/80 bg-card/80 hover:bg-accent text-xs font-medium whitespace-nowrap shrink-0 shadow-xs"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: list.color || "#3b82f6" }}
                />
                <span className="max-w-[120px] truncate">{list.name || "Danh sách"}</span>
                <span className="text-[10px] font-mono text-muted-foreground">({count})</span>
              </button>
            );
          })}
        </div>
      )}

      <div
        className={cn(
          "flex h-full w-full gap-4 overflow-x-auto pb-4 pt-1 items-start select-none",
          !activeItem && "snap-x snap-mandatory md:snap-none scroll-pl-1"
        )}
      >
        <SortableContext
          items={dedupedLists.map((l) => l.id)}
          strategy={horizontalListSortingStrategy}
        >
          {dedupedLists.map((list, idx) => (
            <KanbanListColumn
              key={list.id}
              list={list}
              cards={cardsByList.get(list.id) || []}
              hourlyRate={hourlyRate}
              getCardHourlyRate={getCardHourlyRate}
              isDropTarget={dragPreview?.overListId === list.id}
              canMoveLeft={idx > 0}
              canMoveRight={idx < dedupedLists.length - 1}
              onMoveLeft={() => handleStepMoveList(list.id, "left")}
              onMoveRight={() => handleStepMoveList(list.id, "right")}
              onCardClick={onCardClick}
              onToggleCompleteCard={onToggleCompleteCard}
              onCardTimeUpdated={onCardTimeUpdated}
              onQuickAddCard={onQuickAddCard}
              onUpdateList={onUpdateList}
              onDeleteList={onDeleteList}
            />
          ))}
        </SortableContext>

        {/* Add New List Button / Inline Form */}
        {!readOnly && (
        <div className="w-[84vw] max-w-[320px] sm:w-80 shrink-0 snap-start">
          {isAddingList ? (
            <div className="rounded-xl border bg-muted/60 p-3 shadow-xs space-y-3">
              <form onSubmit={handleCreateListSubmit} className="space-y-2">
                <Input
                  autoFocus
                  placeholder="Nhập tiêu đề danh sách..."
                  value={newListTitle}
                  onChange={(e) => setNewListTitle(e.target.value)}
                  className="bg-background text-sm"
                />
                <div className="flex items-center gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSubmittingList || !newListTitle.trim()}
                    className="text-xs"
                  >
                    {isSubmittingList ? "Đang tạo..." : "Thêm danh sách"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Hủy thêm danh sách"
                    onClick={() => {
                      setIsAddingList(false);
                      setNewListTitle("");
                    }}
                    className="h-8 w-8 p-0"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </form>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddingList(true)}
              className="flex w-full items-center gap-2 rounded-xl border border-dashed border-border/80 bg-background/50 hover:bg-muted/60 p-3 text-sm font-medium text-muted-foreground hover:text-foreground transition-all duration-200"
            >
              <Plus className="h-4 w-4" />
              <span>Thêm danh sách mới</span>
            </button>
          )}
        </div>
        )}
      </div>

      {/* Drag Overlay for smooth dragging preview (pure presentational components, no duplicate useSortable IDs) */}
      <DragOverlay>
        {activeItem?.type === "Card" && activeItem.card && (
          <div className="w-72 rotate-2 opacity-95">
            <KanbanCardPreview card={activeItem.card} />
          </div>
        )}
        {activeItem?.type === "List" && activeItem.list && (
          <div className="w-80 opacity-95 rotate-1">
            <KanbanListPreview
              list={activeItem.list}
              cards={cardsByList.get(activeItem.list.id) || []}
            />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

