"use client";

import React, { useEffect, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  MoreHorizontal,
  Plus,
  Trash2,
  Edit2,
  X,
  AlertTriangle,
  GripVertical,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { KanbanList, KanbanCardWithDetails } from "@/types/database.types";
import { KanbanCard } from "./kanban-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { toast } from "sonner";

interface KanbanListProps {
  list: KanbanList;
  cards: KanbanCardWithDetails[];
  hourlyRate?: number;
  getCardHourlyRate?: (card: KanbanCardWithDetails) => number;
  isDropTarget?: boolean;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  onCardClick: (card: KanbanCardWithDetails) => void;
  onToggleCompleteCard?: (cardId: string, currentCompleted: boolean) => void;
  onCardTimeUpdated?: (
    cardId: string,
    totalSeconds: number,
    startedAt: string | null
  ) => void;
  onQuickAddCard: (listId: string, title: string) => Promise<void>;
  onUpdateList: (listId: string, updates: Partial<KanbanList>) => Promise<void>;
  onDeleteList: (listId: string) => Promise<void>;
}

/**
 * Pure presentational column preview for DragOverlay (avoids duplicate useSortable IDs).
 */
export function KanbanListPreview({
  list,
  cards,
}: {
  list: KanbanList;
  cards: KanbanCardWithDetails[];
}) {
  return (
    <div className="flex flex-col w-80 shrink-0 rounded-xl bg-muted/90 border-2 border-primary/40 shadow-2xl overflow-hidden select-none">
      <div
        className="h-2 w-full shrink-0"
        style={{ backgroundColor: list.color || "#3b82f6" }}
      />
      <div className="flex items-center justify-between p-3 gap-2 border-b bg-background/95">
        <div className="flex items-center gap-2 min-w-0">
          <GripVertical className="h-4 w-4 text-primary shrink-0" />
          <h3 className="text-sm font-semibold truncate text-foreground">
            {list.name || "Danh sách"}
          </h3>
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 font-mono">
            {cards.length}
            {list.wip_limit ? `/${list.wip_limit}` : ""}
          </Badge>
        </div>
      </div>
      {cards.length > 0 && (
        <div className="p-2 space-y-1.5 bg-muted/60">
          {cards.slice(0, 2).map((c) => (
            <div
              key={c.id}
              className="rounded-lg border bg-card/90 px-2.5 py-2 text-xs font-medium text-foreground truncate shadow-xs"
            >
              {c.title}
            </div>
          ))}
          {cards.length > 2 && (
            <div className="text-[11px] text-center text-muted-foreground py-0.5">
              +{cards.length - 2} thẻ khác...
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const KanbanListColumn = React.memo(function KanbanListColumn({
  list,
  cards,
  hourlyRate = 0,
  getCardHourlyRate,
  isDropTarget = false,
  canMoveLeft = false,
  canMoveRight = false,
  onMoveLeft,
  onMoveRight,
  onCardClick,
  onToggleCompleteCard,
  onCardTimeUpdated,
  onQuickAddCard,
  onUpdateList,
  onDeleteList,
}: KanbanListProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isAddingCard, setIsAddingCard] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [isSubmittingCard, setIsSubmittingCard] = useState(false);
  const isSubmittingRef = React.useRef(false);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitle, setEditTitle] = useState(list.name || "Danh sách");

  const [wipInput, setWipInput] = useState<string>(
    list.wip_limit ? list.wip_limit.toString() : ""
  );

  useEffect(() => {
    setEditTitle(list.name || "Danh sách");
  }, [list.name]);

  useEffect(() => {
    setWipInput(
      list.wip_limit !== null && list.wip_limit !== undefined
        ? list.wip_limit.toString()
        : ""
    );
  }, [list.wip_limit]);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: list.id,
    data: {
      type: "List",
      list,
    },
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const isWipExceeded = list.wip_limit !== null && cards.length > list.wip_limit;

  const handleAddCardSubmit = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const title = newCardTitle.trim();
    if (!title || isSubmittingRef.current) return;

    try {
      isSubmittingRef.current = true;
      setIsSubmittingCard(true);
      await onQuickAddCard(list.id, title);
      setNewCardTitle("");
      setIsAddingCard(false);
    } catch (err) {
      if (!(err instanceof Error && err.message === "__HANDLED__")) {
        toast.error("Không thể thêm thẻ.");
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmittingCard(false);
    }
  };

  const handleSaveTitle = async () => {
    if (!editTitle.trim() || editTitle === list.name) {
      setIsEditingTitle(false);
      setEditTitle(list.name);
      return;
    }

    try {
      await onUpdateList(list.id, { name: editTitle.trim() });
      setIsEditingTitle(false);
    } catch {
      toast.error("Không thể đổi tên danh sách.");
    }
  };

  const handleSaveWipLimit = async () => {
    const limitNum = wipInput.trim() === "" ? null : parseInt(wipInput, 10);
    if (limitNum !== null && (isNaN(limitNum) || limitNum < 1)) {
      toast.error("Giới hạn WIP phải là số nguyên lớn hơn hoặc bằng 1.");
      return;
    }

    try {
      await onUpdateList(list.id, { wip_limit: limitNum });
      toast.success("Đã cập nhật giới hạn WIP.");
    } catch {
      toast.error("Không thể cập nhật giới hạn WIP.");
    }
  };

  return (
    <div
      id={`kanban-col-${list.id}`}
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex flex-col w-[84vw] max-w-[320px] sm:w-80 shrink-0 snap-start max-h-full rounded-xl bg-muted/50 border shadow-xs select-none transition-all",
        isDropTarget && !isDragging && "ring-2 ring-primary/60 border-primary/60 bg-primary/5",
        isDragging && "opacity-35 ring-2 ring-primary/50 border-dashed border-primary z-40"
      )}
    >
      {/* Top Color Accent Line (Also draggable to reorder column) */}
      <div
        {...listeners}
        title="Kéo thả để đổi vị trí cột"
        className="h-2 w-full shrink-0 rounded-t-xl cursor-grab active:cursor-grabbing touch-none"
        style={{ backgroundColor: list.color || "#3b82f6" }}
      />

      {/* Column Header (Full left zone is draggable; action menu sits outside to avoid nested buttons) */}
      <div className="flex items-center justify-between p-3 gap-2 border-b bg-background/50 shrink-0">
        <div
          {...attributes}
          {...listeners}
          aria-label={`Kéo thả đổi vị trí cột ${list.name || "Danh sách"}`}
          title="Kéo thả để đổi vị trí cột • Nhấn vào tên để sửa"
          className="flex items-center gap-1.5 flex-1 min-w-0 py-0.5 px-1 -ml-1 rounded-md cursor-grab active:cursor-grabbing touch-none hover:bg-muted/60 transition-colors"
        >
          <GripVertical className="h-4 w-4 text-muted-foreground shrink-0" />

          {isEditingTitle ? (
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={handleSaveTitle}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") handleSaveTitle();
                if (e.key === "Escape") {
                  setIsEditingTitle(false);
                  setEditTitle(list.name);
                }
              }}
              autoFocus
              className="text-sm font-semibold bg-background px-1.5 py-0.5 rounded border outline-none w-full select-text cursor-text"
            />
          ) : (
            <div
              onClick={(e) => {
                e.stopPropagation();
                setIsEditingTitle(true);
              }}
              className="group/title flex items-center gap-1.5 cursor-grab active:cursor-grabbing truncate"
              title="Kéo để đổi vị trí • Nhấn để đổi tên"
            >
              <h3 className="text-sm font-semibold truncate text-foreground">
                {list.name || "Danh sách"}
              </h3>
              <Edit2 className="h-3 w-3 text-muted-foreground opacity-0 group-hover/title:opacity-100 transition-opacity shrink-0" />
            </div>
          )}

          {/* Cards count & WIP */}
          <Badge
            variant={isWipExceeded ? "destructive" : "secondary"}
            className={cn(
              "text-[10px] px-1.5 py-0 h-4 font-mono shrink-0",
              isWipExceeded && "animate-pulse"
            )}
            title={
              isWipExceeded
                ? `Vượt quá giới hạn WIP (${cards.length}/${list.wip_limit})`
                : undefined
            }
          >
            {isWipExceeded && <AlertTriangle className="h-2.5 w-2.5 mr-0.5" />}
            {cards.length}
            {list.wip_limit ? `/${list.wip_limit}` : ""}
          </Badge>
        </div>

        {/* List Action Menu */}
        <Popover open={isMenuOpen} onOpenChange={setIsMenuOpen}>
          <PopoverTrigger
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={`Tùy chọn danh sách ${list.name || "Danh sách"}`}
            className="h-7 w-7 rounded-md p-0 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <MoreHorizontal className="h-4 w-4" />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-56 p-2 space-y-2 text-xs"
            onKeyDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="font-semibold px-2 py-1 text-muted-foreground">
              Tùy chọn danh sách
            </div>

            {(onMoveLeft || onMoveRight) && (
              <div className="grid grid-cols-2 gap-1.5 px-2 pb-1.5 border-b">
                <button
                  type="button"
                  disabled={!canMoveLeft}
                  onClick={() => {
                    onMoveLeft?.();
                    setIsMenuOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border bg-background hover:bg-muted text-[11px] font-medium disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>Sang trái</span>
                </button>
                <button
                  type="button"
                  disabled={!canMoveRight}
                  onClick={() => {
                    onMoveRight?.();
                    setIsMenuOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border bg-background hover:bg-muted text-[11px] font-medium disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <span>Sang phải</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            )}

            <div className="space-y-1.5 px-2">
              <label className="text-[11px] text-muted-foreground font-medium">
                Màu sắc cột:
              </label>
              <div className="flex items-center gap-1.5">
                {[
                  { hex: "#3b82f6", label: "Xanh dương" },
                  { hex: "#10b981", label: "Xanh ngọc" },
                  { hex: "#f59e0b", label: "Vàng hổ phách" },
                  { hex: "#ef4444", label: "Đỏ" },
                  { hex: "#8b5cf6", label: "Tím" },
                  { hex: "#ec4899", label: "Hồng" },
                  { hex: "#64748b", label: "Xám" },
                ].map(({ hex, label }) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Chọn màu cột ${label}`}
                    onClick={() => onUpdateList(list.id, { color: hex })}
                    style={{ backgroundColor: hex }}
                    className={cn(
                      "h-5 w-5 rounded-full border border-background shadow-xs transition-transform hover:scale-110",
                      list.color === hex && "ring-2 ring-primary ring-offset-1"
                    )}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1 px-2 pt-1 border-t">
              <label className="text-[11px] text-muted-foreground font-medium">
                Giới hạn WIP (Số thẻ tối đa):
              </label>
              <div className="flex items-center gap-1">
                <Input
                  type="number"
                  min="1"
                  placeholder="Không giới hạn"
                  value={wipInput}
                  onChange={(e) => setWipInput(e.target.value)}
                  className="h-7 text-xs"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleSaveWipLimit}
                  className="h-7 px-2 text-xs"
                >
                  Lưu
                </Button>
              </div>
            </div>

            <div className="pt-1 border-t">
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Bạn có chắc chắn muốn xoá danh sách "${list.name}" và toàn bộ thẻ bên trong?`)) {
                    onDeleteList(list.id);
                  }
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-destructive hover:bg-destructive/10 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xoá danh sách</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Cards Sortable Container */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2 min-h-[120px] max-h-[calc(100dvh-280px)]">
        <SortableContext
          items={cards.map((c) => c.id)}
          strategy={verticalListSortingStrategy}
        >
          {cards.map((card) => (
            <KanbanCard
              key={card.id}
              card={card}
              hourlyRate={getCardHourlyRate ? getCardHourlyRate(card) : hourlyRate}
              onClick={onCardClick}
              onToggleComplete={onToggleCompleteCard}
              onTimeUpdated={onCardTimeUpdated}
            />
          ))}
        </SortableContext>

        {cards.length === 0 && !isAddingCard && (
          <div className="h-24 flex items-center justify-center border border-dashed rounded-lg border-muted-foreground/20 text-muted-foreground/60 text-xs text-center p-2">
            Chưa có thẻ nào. Kéo thả hoặc nhấn thêm mới.
          </div>
        )}
      </div>

      {/* Column Footer: Quick Add Card Form */}
      <div className="p-2 border-t bg-background/30 shrink-0">
        {isAddingCard ? (
          <form onSubmit={handleAddCardSubmit} className="space-y-2">
            <textarea
              autoFocus
              value={newCardTitle}
              onChange={(e) => setNewCardTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleAddCardSubmit(e);
                }
                if (e.key === "Escape") {
                  setIsAddingCard(false);
                  setNewCardTitle("");
                }
              }}
              placeholder="Nhập tiêu đề công việc..."
              className="w-full min-h-[60px] p-2 text-xs rounded-md border bg-background focus:outline-none focus:ring-1 focus:ring-primary resize-none"
            />
            <div className="flex items-center gap-1.5">
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingCard || !newCardTitle.trim()}
                className="h-7 text-xs px-2.5"
              >
                {isSubmittingCard ? "Đang thêm..." : "Thêm thẻ"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Hủy thêm thẻ"
                onClick={() => {
                  setIsAddingCard(false);
                  setNewCardTitle("");
                }}
                className="h-7 w-7 p-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </form>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setIsAddingCard(true)}
            className="w-full justify-start text-xs text-muted-foreground hover:text-foreground h-8"
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Thêm thẻ mới
          </Button>
        )}
      </div>
    </div>
  );
});

