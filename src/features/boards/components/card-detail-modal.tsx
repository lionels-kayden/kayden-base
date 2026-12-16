"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { isSafeHttpUrl } from "@/lib/security/validators";
import {
  X,
  Play,
  Pause,
  RotateCcw,
  CheckSquare,
  Square,
  Plus,
  Trash2,
  Paperclip,
  Calendar,
  Tag,
  Users,
  MessageSquare,
  FileText,
  Clock,
  ExternalLink,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  Timer,
} from "lucide-react";
import {
  KanbanCardWithDetails,
  KanbanList,
  BoardLabel,
  ProjectMemberWithProfile,
  CardComment,
} from "@/types/database.types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { useCardStopwatch } from "../hooks/use-card-stopwatch";
import {
  updateCardDetailsAction,
  deleteCardAction,
  addCardChecklistAction,
  toggleCardChecklistAction,
  deleteCardChecklistAction,
  toggleCardAssigneeAction,
  toggleCardLabelAction,
  addCardAttachmentAction,
  deleteCardAttachmentAction,
  getCardCommentsAction,
  addCardCommentAction,
} from "../actions";
import {
  DriveDeleteConfirmModal,
  AttachedDriveFile,
} from "@/components/shared/drive-delete-modal";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { format, isValid, parseISO } from "date-fns";

function toLocalDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = parseISO(iso);
  return isValid(parsed) ? format(parsed, "yyyy-MM-dd") : "";
}

function toLocalTimeInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = parseISO(iso);
  return isValid(parsed) ? format(parsed, "HH:mm") : "";
}

const PRIORITY_LABELS: Record<string, string> = {
  urgent: "Khẩn cấp",
  high: "Ưu tiên cao",
  medium: "Bình thường",
  low: "Thấp",
};

interface CardDetailModalProps {
  card: KanbanCardWithDetails | null;
  isOpen: boolean;
  onClose: () => void;
  lists: KanbanList[];
  labels: BoardLabel[];
  members: ProjectMemberWithProfile[];
  hourlyRate?: number;
  readOnly?: boolean;
  onMoveCardToList?: (cardId: string, targetListId: string) => Promise<void> | void;
  onCardUpdated: (updatedCard: Partial<KanbanCardWithDetails>) => void;
  onCardDeleted: (cardId: string) => void;
}

export function CardDetailModal(props: CardDetailModalProps) {
  if (!props.card) return null;
  return <CardDetailModalInner key={props.card.id} {...props} card={props.card} />;
}

function CardDetailModalInner({
  card: rawCard,
  isOpen,
  onClose,
  lists,
  labels,
  members,
  hourlyRate = 0,
  readOnly = false,
  onMoveCardToList,
  onCardUpdated,
  onCardDeleted,
}: Omit<CardDetailModalProps, "card"> & { card: KanbanCardWithDetails }) {
  const router = useRouter();
  const card: KanbanCardWithDetails = useMemo(
    () => ({
      ...rawCard,
      priority: rawCard.priority || "medium",
      description: rawCard.description || "",
      labels: rawCard.labels || [],
      assignees: rawCard.assignees || [],
      checklists: rawCard.checklists || [],
      attachments: rawCard.attachments || [],
      stopwatch_total_seconds: rawCard.stopwatch_total_seconds || 0,
      stopwatch_started_at: rawCard.stopwatch_started_at || null,
      checklist_total: rawCard.checklist_total || 0,
      checklist_completed: rawCard.checklist_completed || 0,
    }),
    [rawCard]
  );

  // Local state for editable fields
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description || "");
  const [priority, setPriority] = useState(card.priority);
  const [dueDate, setDueDate] = useState(() => toLocalDateInputValue(card.due_date));
  const [dueTime, setDueTime] = useState(() => toLocalTimeInputValue(card.due_date));
  const [estimatedMinutesInput, setEstimatedMinutesInput] = useState(() =>
    card.estimated_seconds && card.estimated_seconds > 0
      ? String(Math.round(card.estimated_seconds / 60))
      : ""
  );
  const [isEditingDesc, setIsEditingDesc] = useState(false);

  // Checklists
  const [newChecklistTitle, setNewChecklistTitle] = useState("");
  const [checklists, setChecklists] = useState(card.checklists || []);

  // Comments
  const [comments, setComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState("");
  const [isLoadingComments, setIsLoadingComments] = useState(false);

  // Attachments
  const [attachments, setAttachments] = useState(card.attachments || []);
  const [newAttachmentUrl, setNewAttachmentUrl] = useState("");
  const [newAttachmentName, setNewAttachmentName] = useState("");
  const [isAddingAttachment, setIsAddingAttachment] = useState(false);

  // Drive safe delete modal state
  const [isDriveDeleteModalOpen, setIsDriveDeleteModalOpen] = useState(false);
  const [pendingDriveDeleteType, setPendingDriveDeleteType] = useState<"card" | "attachment">("card");
  const [pendingAttachmentId, setPendingAttachmentId] = useState<string | null>(null);

  // Stopwatch hook
  const {
    isRunning,
    formattedTime,
    formattedCost,
    toggle: toggleStopwatch,
    reset: resetStopwatch,
    adjust: adjustStopwatch,
  } = useCardStopwatch({
    cardId: card.id,
    initialTotalSeconds: card.stopwatch_total_seconds,
    startedAt: card.stopwatch_started_at,
    hourlyRate,
    onTimeUpdated: (totalSeconds, _running, startedAt) => {
      onCardUpdated({
        stopwatch_total_seconds: totalSeconds,
        stopwatch_started_at: startedAt,
      });
    },
  });

  // Keep ref to latest rawCard so sync effect only fires on ID / updated_at changes
  const rawCardRef = useRef(rawCard);
  rawCardRef.current = rawCard;

  // Sync only when switching card ID or when external checklist/attachment lists change (never on every keystroke)
  useEffect(() => {
    const c = rawCardRef.current;
    setTitle(c.title);
    setDescription(c.description || "");
    setPriority(c.priority || "medium");
    setDueDate(toLocalDateInputValue(c.due_date));
    setDueTime(toLocalTimeInputValue(c.due_date));
    setEstimatedMinutesInput(
      c.estimated_seconds && c.estimated_seconds > 0
        ? String(Math.round(c.estimated_seconds / 60))
        : ""
    );
    setChecklists(c.checklists || []);
    setAttachments(c.attachments || []);
  }, [rawCard.id, rawCard.updated_at]);

  // Load comments (scoped per card ID, persisted in localStorage in Demo Mode)
  useEffect(() => {
    if (!isOpen || !card.id) return;
    if (isLocalDemoMode()) {
      try {
        const raw = localStorage.getItem(`workspace_demo_card_comments_${card.id}`);
        setComments(raw ? JSON.parse(raw) : []);
      } catch {
        setComments([]);
      }
      setIsLoadingComments(false);
      return;
    }
    let active = true;
    const loadComments = async () => {
      setIsLoadingComments(true);
      const res = await getCardCommentsAction(card.id);
      if (active && res.success && res.comments) {
        setComments(res.comments);
      }
      if (active) setIsLoadingComments(false);
    };
    loadComments();
    return () => {
      active = false;
    };
  }, [isOpen, card.id]);

  const currentList = lists.find((l) => l.id === card.list_id);

  // Title save
  const handleTitleBlur = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(card.title);
      return;
    }
    if (trimmed === card.title) return;
    if (isLocalDemoMode()) {
      onCardUpdated({ title: trimmed });
      return;
    }
    const res = await updateCardDetailsAction(card.id, { title: trimmed });
    if (res.success) {
      onCardUpdated({ title: trimmed });
    } else {
      setTitle(card.title);
      toast.error(res.error || "Không thể cập nhật tiêu đề thẻ.");
    }
  };

  // Description save
  const handleSaveDescription = async () => {
    if (isLocalDemoMode()) {
      onCardUpdated({ description });
      setIsEditingDesc(false);
      toast.success("Đã lưu mô tả công việc.");
      return;
    }
    const res = await updateCardDetailsAction(card.id, { description });
    if (res.success) {
      onCardUpdated({ description });
      setIsEditingDesc(false);
      toast.success("Đã lưu mô tả công việc.");
    } else {
      toast.error(res.error || "Không thể lưu mô tả công việc.");
    }
  };

  // Priority change
  const handlePriorityChange = async (val: string) => {
    const newPri = val as any;
    const prevPri = priority;
    setPriority(newPri);
    if (isLocalDemoMode()) {
      onCardUpdated({ priority: newPri });
      return;
    }
    const res = await updateCardDetailsAction(card.id, { priority: newPri });
    if (res.success) {
      onCardUpdated({ priority: newPri });
    } else {
      setPriority(prevPri);
      toast.error(res.error || "Không thể cập nhật độ ưu tiên.");
    }
  };

  // Due date + time change
  const saveDueDateTime = async (nextDateStr: string, nextTimeStr: string) => {
    const prevDateStr = dueDate;
    const prevTimeStr = dueTime;
    setDueDate(nextDateStr);
    setDueTime(nextTimeStr);
    let isoDate: string | null = null;
    if (nextDateStr) {
      const parts = nextDateStr.split("-").map(Number);
      const timeParts = (nextTimeStr || "12:00").split(":").map(Number);
      const hr = Number.isFinite(timeParts[0]) ? timeParts[0] : 12;
      const min = Number.isFinite(timeParts[1]) ? timeParts[1] : 0;
      const parsed =
        parts.length === 3 && parts.every((n) => Number.isFinite(n))
          ? new Date(parts[0], parts[1] - 1, parts[2], hr, min, 0)
          : new Date(nextDateStr);
      if (!isValid(parsed)) {
        return;
      }
      isoDate = parsed.toISOString();
    }
    if (isLocalDemoMode()) {
      onCardUpdated({ due_date: isoDate });
      return;
    }
    const res = await updateCardDetailsAction(card.id, { due_date: isoDate });
    if (res.success) {
      onCardUpdated({ due_date: isoDate });
    } else {
      setDueDate(prevDateStr);
      setDueTime(prevTimeStr);
      toast.error(res.error || "Không thể cập nhật hạn chót.");
    }
  };

  const handleToggleCompleted = async () => {
    if (readOnly) return;
    const nextCompleted = !card.is_completed;
    if (isLocalDemoMode()) {
      onCardUpdated({ is_completed: nextCompleted });
      toast.success(nextCompleted ? "Đã đánh dấu hoàn thành thẻ!" : "Đã mở lại thẻ.");
      return;
    }
    const res = await updateCardDetailsAction(card.id, { is_completed: nextCompleted });
    if (res.success) {
      onCardUpdated({ is_completed: nextCompleted });
      toast.success(nextCompleted ? "Đã đánh dấu hoàn thành thẻ!" : "Đã mở lại thẻ.");
    } else {
      toast.error(res.error || "Không thể cập nhật trạng thái hoàn thành.");
    }
  };

  const handleEstimatedBlur = async () => {
    if (readOnly) return;
    const raw = estimatedMinutesInput.trim();
    const mins = raw === "" ? 0 : Math.max(0, Math.round(Number(raw) || 0));
    const nextSeconds = mins * 60;
    if (nextSeconds === (card.estimated_seconds || 0)) return;
    if (isLocalDemoMode()) {
      onCardUpdated({ estimated_seconds: nextSeconds });
      return;
    }
    const res = await updateCardDetailsAction(card.id, { estimated_seconds: nextSeconds });
    if (res.success) {
      onCardUpdated({ estimated_seconds: nextSeconds });
    } else {
      toast.error(res.error || "Không thể lưu ước lượng thời gian.");
    }
  };

  // Checklist handlers
  const handleAddChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChecklistTitle.trim()) return;

    if (isLocalDemoMode()) {
      const newCl = {
        id: `cl-${Date.now()}`,
        card_id: card.id,
        title: newChecklistTitle.trim(),
        is_completed: false,
        position: checklists.length * 1000,
        created_at: new Date().toISOString(),
      };
      const updatedList = [...checklists, newCl];
      setChecklists(updatedList);
      setNewChecklistTitle("");
      onCardUpdated({
        checklists: updatedList,
        checklist_total: updatedList.length,
        checklist_completed: updatedList.filter((c) => c.is_completed).length,
      });
      return;
    }

    const res = await addCardChecklistAction(card.id, newChecklistTitle.trim());
    if (res.success && res.checklist) {
      const updatedList = [...checklists, res.checklist];
      setChecklists(updatedList);
      setNewChecklistTitle("");
      onCardUpdated({
        checklists: updatedList,
        checklist_total: updatedList.length,
        checklist_completed: updatedList.filter((c) => c.is_completed).length,
      });
    } else {
      toast.error(res.error || "Không thể thêm mục kiểm tra.");
    }
  };

  const handleToggleChecklist = async (item: any) => {
    const previousList = checklists;
    const nextCompleted = !item.is_completed;
    const updatedList = checklists.map((c) =>
      c.id === item.id ? { ...c, is_completed: nextCompleted } : c
    );
    setChecklists(updatedList);
    const completedCount = updatedList.filter((c) => c.is_completed).length;
    onCardUpdated({
      checklists: updatedList,
      checklist_total: updatedList.length,
      checklist_completed: completedCount,
    });
    if (!isLocalDemoMode()) {
      const res = await toggleCardChecklistAction(item.id, nextCompleted);
      if (!res.success) {
        setChecklists(previousList);
        onCardUpdated({
          checklists: previousList,
          checklist_total: previousList.length,
          checklist_completed: previousList.filter((c) => c.is_completed).length,
        });
        toast.error(res.error || "Không thể cập nhật mục kiểm tra.");
      }
    }
  };

  const handleDeleteChecklist = async (itemId: string) => {
    const previousList = checklists;
    const updatedList = checklists.filter((c) => c.id !== itemId);
    setChecklists(updatedList);
    const completedCount = updatedList.filter((c) => c.is_completed).length;
    onCardUpdated({
      checklists: updatedList,
      checklist_total: updatedList.length,
      checklist_completed: completedCount,
    });
    if (!isLocalDemoMode()) {
      const res = await deleteCardChecklistAction(itemId);
      if (!res.success) {
        setChecklists(previousList);
        onCardUpdated({
          checklists: previousList,
          checklist_total: previousList.length,
          checklist_completed: previousList.filter((c) => c.is_completed).length,
        });
        toast.error(res.error || "Không thể xoá mục kiểm tra.");
      }
    }
  };

  // Assignee toggle
  const handleToggleAssignee = async (userId: string) => {
    const targetMember = members.find((m) => m.user_id === userId);
    let currentAssignees = card.assignees || [];
    const exists = currentAssignees.some((a) => a.user_id === userId);

    if (isLocalDemoMode()) {
      const updatedAssignees = exists
        ? currentAssignees.filter((a) => a.user_id !== userId)
        : [
            ...currentAssignees,
            {
              card_id: card.id,
              user_id: userId,
              profile: targetMember?.profile || {
                id: userId,
                full_name: "Thành viên",
                email: "member@workspace.vn",
                avatar_url: null,
              },
            },
          ];
      onCardUpdated({ assignees: updatedAssignees as any });
      return;
    }

    const res = await toggleCardAssigneeAction(card.id, userId);
    if (res.success) {
      let updatedAssignees = card.assignees || [];
      if (res.assigned) {
        if (targetMember) {
          updatedAssignees = [
            ...updatedAssignees,
            { user_id: userId, profile: targetMember.profile },
          ];
        }
      } else {
        updatedAssignees = updatedAssignees.filter((a) => a.user_id !== userId);
      }
      onCardUpdated({ assignees: updatedAssignees });
    } else {
      toast.error(res.error || "Không thể cập nhật người thực hiện.");
    }
  };

  // Label toggle
  const handleToggleLabel = async (labelId: string) => {
    const targetLabel = labels.find((l) => l.id === labelId);
    let currentLabels = card.labels || [];
    const exists = currentLabels.some((l) => l.id === labelId);

    if (isLocalDemoMode()) {
      const updatedLabels = exists
        ? currentLabels.filter((l) => l.id !== labelId)
        : targetLabel
        ? [...currentLabels, targetLabel]
        : currentLabels;
      onCardUpdated({ labels: updatedLabels });
      return;
    }

    const res = await toggleCardLabelAction(card.id, labelId);
    if (res.success) {
      let updatedLabels = card.labels || [];
      if (res.linked) {
        if (targetLabel) updatedLabels = [...updatedLabels, targetLabel];
      } else {
        updatedLabels = updatedLabels.filter((l) => l.id !== labelId);
      }
      onCardUpdated({ labels: updatedLabels });
    } else {
      toast.error(res.error || "Không thể cập nhật nhãn công việc.");
    }
  };

  // Add attachment
  const handleAddAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttachmentUrl.trim() || !newAttachmentName.trim()) return;

    const isDrive =
      newAttachmentUrl.includes("drive.google.com") ||
      newAttachmentUrl.includes("docs.google.com");

    if (isLocalDemoMode()) {
      const newAtt: NonNullable<KanbanCardWithDetails["attachments"]>[number] = {
        id: `att-${Date.now()}`,
        card_id: card.id,
        uploader_id: "demo-current-user",
        file_name: newAttachmentName.trim(),
        file_url: newAttachmentUrl.trim(),
        file_type: isDrive ? "google-drive-doc" : "link",
        storage_source: isDrive ? "google_drive" : "supabase",
        file_size: 0,
        drive_file_id: null,
        thumbnail_url: null,
        created_at: new Date().toISOString(),
      };
      const updated = [newAtt, ...attachments];
      setAttachments(updated);
      onCardUpdated({ attachments: updated });
      setNewAttachmentUrl("");
      setNewAttachmentName("");
      setIsAddingAttachment(false);
      toast.success("Đã thêm tệp đính kèm.");
      return;
    }

    const res = await addCardAttachmentAction(card.id, {
      file_name: newAttachmentName.trim(),
      file_url: newAttachmentUrl.trim(),
      file_type: isDrive ? "google-drive-doc" : "link",
      storage_source: isDrive ? "google_drive" : "supabase",
      file_size: 0,
    });

    if (res.success && res.attachment) {
      const updated = [res.attachment, ...attachments];
      setAttachments(updated);
      onCardUpdated({ attachments: updated });
      setNewAttachmentUrl("");
      setNewAttachmentName("");
      setIsAddingAttachment(false);
      toast.success("Đã thêm tệp đính kèm.");
    } else {
      toast.error(res.error || "Không thể thêm tệp đính kèm.");
    }
  };

  // Delete attachment with Google Drive safe check
  const handleDeleteAttachment = (att: any) => {
    if (att.storage_source === "google_drive") {
      setPendingDriveDeleteType("attachment");
      setPendingAttachmentId(att.id);
      setIsDriveDeleteModalOpen(true);
    } else {
      if (confirm(`Bạn có chắc chắn muốn xoá đính kèm "${att.file_name}"?`)) {
        performDeleteAttachment(att.id);
      }
    }
  };

  const performDeleteAttachment = async (attachmentId: string, deleteFromDrive = false) => {
    const previous = attachments;
    const updated = attachments.filter((a) => a.id !== attachmentId);
    setAttachments(updated);
    onCardUpdated({ attachments: updated });

    if (!isLocalDemoMode()) {
      const res = await deleteCardAttachmentAction(attachmentId, deleteFromDrive);
      if (!res.success) {
        setAttachments(previous);
        onCardUpdated({ attachments: previous });
        toast.error(res.error || "Không thể xoá tệp đính kèm.");
        return;
      }
    }
    toast.success("Đã xoá tệp đính kèm.");
  };

  // Delete card with Google Drive safe check
  const handleDeleteCardClick = () => {
    const driveFiles = (attachments || []).filter(
      (a) => a.storage_source === "google_drive"
    );
    if (driveFiles.length > 0) {
      setPendingDriveDeleteType("card");
      setIsDriveDeleteModalOpen(true);
    } else {
      if (confirm(`Bạn có chắc muốn xoá thẻ "${card.title}"?`)) {
        performDeleteCard(false);
      }
    }
  };

  const performDeleteCard = async (deleteFromDrive = false) => {
    if (!isLocalDemoMode()) {
      const res = await deleteCardAction(card.id, deleteFromDrive);
      if (!res.success) {
        toast.error(res.error || "Không thể xoá thẻ.");
        return;
      }
    }
    onCardDeleted(card.id);
    onClose();
    toast.success("Đã xoá thẻ thành công.");
  };

  // Send comment
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    if (isLocalDemoMode()) {
      const newC = {
        id: `cmt-${Date.now()}`,
        card_id: card.id,
        user_id: "demo-current-user",
        content: newComment.trim(),
        created_at: new Date().toISOString(),
        user: {
          id: "demo-current-user",
          full_name: "Bạn",
          email: "user@workspace.local",
          avatar_url: null,
        },
      };
      setComments((prev) => {
        const next = [...prev, newC];
        try {
          if (typeof window !== "undefined") {
            window.localStorage.setItem(
              `workspace_demo_card_comments_${card.id}`,
              JSON.stringify(next)
            );
          }
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
      setNewComment("");
      return;
    }

    const res = await addCardCommentAction(card.id, newComment.trim());
    if (res.success) {
      setNewComment("");
      const commentsRes = await getCardCommentsAction(card.id);
      if (commentsRes.success && commentsRes.comments) {
        setComments(commentsRes.comments);
      }
    } else {
      toast.error(res.error || "Không thể gửi bình luận.");
    }
  };

  const pendingAttachment = pendingAttachmentId
    ? attachments.find((a) => a.id === pendingAttachmentId) ?? null
    : null;

  // Prepare Drive files for safe delete modal
  const driveFilesForModal: AttachedDriveFile[] = (
    pendingDriveDeleteType === "attachment"
      ? pendingAttachment && pendingAttachment.storage_source === "google_drive"
        ? [pendingAttachment]
        : []
      : attachments.filter((a) => a.storage_source === "google_drive")
  ).map((a) => ({
    id: a.drive_file_id || a.id,
    name: a.file_name,
    webViewLink: a.file_url,
  }));

  const checklistTotal = checklists.length;
  const checklistCompleted = checklists.filter((c) => c.is_completed).length;
  const checklistPercent =
    checklistTotal > 0 ? Math.round((checklistCompleted / checklistTotal) * 100) : 0;

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-6">
          <DialogHeader>
            <DialogTitle className="sr-only">{title || "Chi tiết thẻ"}</DialogTitle>
            <div className="flex items-start justify-between gap-4 pr-8">
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={card.is_completed ? "default" : "outline"}
                    disabled={readOnly}
                    onClick={handleToggleCompleted}
                    className={cn(
                      "h-7 px-2.5 text-xs gap-1 shrink-0",
                      card.is_completed && "bg-emerald-600 hover:bg-emerald-700 text-white"
                    )}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{card.is_completed ? "Hoàn thành" : "Xong?"}</span>
                  </Button>
                  <Input
                    value={title}
                    disabled={readOnly}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={handleTitleBlur}
                    className={cn(
                      "text-lg font-bold border-transparent hover:border-input focus:border-input px-1 h-9 bg-transparent",
                      card.is_completed && "line-through text-muted-foreground"
                    )}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground px-1">
                  <span>Trong danh sách:</span>
                  {onMoveCardToList && lists.length > 0 && !readOnly ? (
                    <Select
                      value={card.list_id}
                      onValueChange={(newListId) => {
                        if (newListId !== card.list_id) {
                          onMoveCardToList(card.id, newListId);
                        }
                      }}
                    >
                      <SelectTrigger className="h-7 w-auto min-w-[140px] text-xs bg-background">
                        <SelectValue>{currentList?.name || "Kanban"}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {lists.map((l) => (
                          <SelectItem key={l.id} value={l.id}>
                            <span className="flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: l.color }}
                              />
                              <span>{l.name}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <span className="font-semibold text-foreground underline decoration-primary underline-offset-4">
                      {currentList?.name || "Kanban"}
                    </span>
                  )}
                </div>
              </div>

              {/* Priority Selector */}
              <div className="w-32 shrink-0">
                <Select value={priority} onValueChange={handlePriorityChange} disabled={readOnly}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue>{PRIORITY_LABELS[priority] || "Bình thường"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="urgent">Khẩn cấp</SelectItem>
                    <SelectItem value="high">Ưu tiên cao</SelectItem>
                    <SelectItem value="medium">Bình thường</SelectItem>
                    <SelectItem value="low">Thấp</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </DialogHeader>

          {/* Grid Layout: Main Details (Left) + Meta & Actions (Right) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* LEFT 2 COLUMNS: Stopwatch, Description, Checklists, Comments */}
            <div className="md:col-span-2 space-y-6">
              {/* LIVE STOPWATCH STUDIO BANNER */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border bg-muted/40 shadow-xs">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex h-10 w-10 items-center justify-center rounded-lg border transition-colors",
                      isRunning
                        ? "bg-emerald-500/20 text-emerald-600 border-emerald-500/40 animate-pulse"
                        : "bg-background text-muted-foreground border-border"
                    )}
                  >
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xl font-bold font-mono tracking-wider">
                        {formattedTime}
                      </span>
                      {isRunning && (
                        <Badge variant="success" className="text-[10px] h-4">
                          Đang bấm giờ
                        </Badge>
                      )}
                    </div>
                    {hourlyRate > 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        Chi phí giờ công ước tính:{" "}
                        <span className="font-semibold text-foreground">
                          {formattedCost}
                        </span>{" "}
                        ({formatCurrency(hourlyRate, "VND")}/h)
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      onClose();
                      router.push(`/pomodoro?cardId=${encodeURIComponent(card.id)}`);
                    }}
                    className="h-8 text-xs gap-1"
                    title="Mở Focus Studio & gắn với thẻ này"
                  >
                    <Timer className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">Pomodoro</span>
                  </Button>
                  <Button
                    size="sm"
                    disabled={readOnly}
                    variant={isRunning ? "destructive" : "default"}
                    onClick={toggleStopwatch}
                    className="h-8 text-xs gap-1.5"
                  >
                    {isRunning ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Tạm dừng</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Bắt đầu</span>
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={resetStopwatch}
                    className="h-8 w-8 p-0"
                    title="Đặt lại về 0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                  <Popover>
                    <PopoverTrigger className="h-8 px-2 text-xs border rounded-md hover:bg-muted text-muted-foreground">
                      ± Giờ
                    </PopoverTrigger>
                    <PopoverContent align="end" className="min-w-0 w-40 p-2 space-y-1 text-xs">
                      <button
                        type="button"
                        onClick={() => adjustStopwatch(900)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-muted"
                      >
                        + 15 phút
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustStopwatch(1800)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-muted"
                      >
                        + 30 phút
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustStopwatch(-900)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-muted text-destructive"
                      >
                        - 15 phút
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* Description */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" />
                    <span>Mô tả công việc</span>
                  </h4>
                  {!isEditingDesc && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsEditingDesc(true)}
                      className="h-6 text-xs text-muted-foreground"
                    >
                      Sửa
                    </Button>
                  )}
                </div>

                {isEditingDesc ? (
                  <div className="space-y-2">
                    <Textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Thêm mô tả chi tiết cho thẻ (hỗ trợ Markdown)..."
                      className="min-h-[100px] text-xs"
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        onClick={handleSaveDescription}
                        className="text-xs h-7"
                      >
                        Lưu mô tả
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setDescription(card.description || "");
                          setIsEditingDesc(false);
                        }}
                        className="text-xs h-7"
                      >
                        Huỷ
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => setIsEditingDesc(true)}
                    className="p-3 rounded-lg border bg-background/50 hover:bg-muted/40 cursor-pointer min-h-[60px] text-xs leading-relaxed text-foreground whitespace-pre-wrap"
                  >
                    {description || (
                      <span className="text-muted-foreground italic">
                        Chưa có mô tả. Nhấn vào đây để thêm nội dung...
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Sub-tasks / Checklists */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span>Danh sách việc cần làm ({checklistCompleted}/{checklistTotal})</span>
                  </h4>
                  {checklistTotal > 0 && (
                    <span className="text-xs font-mono font-semibold text-muted-foreground">
                      {checklistPercent}%
                    </span>
                  )}
                </div>

                {checklistTotal > 0 && (
                  <Progress
                    value={checklistPercent}
                    className="h-2"
                    indicatorClassName={
                      checklistPercent === 100 ? "bg-emerald-500" : "bg-primary"
                    }
                  />
                )}

                <div className="space-y-1.5">
                  {checklists.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2 rounded-md hover:bg-muted/50 border border-transparent hover:border-border transition-colors group text-xs"
                    >
                      <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                        <button
                          type="button"
                          aria-label={
                            item.is_completed
                              ? `Đánh dấu chưa xong "${item.title}"`
                              : `Đánh dấu hoàn thành "${item.title}"`
                          }
                          onClick={() => handleToggleChecklist(item)}
                          className="text-muted-foreground hover:text-primary shrink-0"
                        >
                          {item.is_completed ? (
                            <CheckSquare className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                        <span
                          className={cn(
                            "truncate",
                            item.is_completed && "line-through text-muted-foreground"
                          )}
                        >
                          {item.title}
                        </span>
                      </label>

                      <button
                        type="button"
                        aria-label={`Xoá mục "${item.title}"`}
                        onClick={() => handleDeleteChecklist(item.id)}
                        className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-destructive transition-opacity p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddChecklist} className="flex items-center gap-2">
                  <Input
                    placeholder="Thêm mục kiểm tra..."
                    value={newChecklistTitle}
                    onChange={(e) => setNewChecklistTitle(e.target.value)}
                    className="h-8 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!newChecklistTitle.trim()}
                    className="h-8 text-xs shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Thêm
                  </Button>
                </form>
              </div>

              {/* Comments Stream */}
              <div className="space-y-3 pt-3 border-t">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Bình luận & Hoạt động</span>
                </h4>

                <form onSubmit={handleAddComment} className="space-y-2">
                  <Textarea
                    placeholder="Viết bình luận hoặc cập nhật tiến độ..."
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    className="min-h-[60px] text-xs"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!newComment.trim()}
                      className="text-xs h-7"
                    >
                      Gửi bình luận
                    </Button>
                  </div>
                </form>

                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {comments.map((comment) => (
                    <div
                      key={comment.id}
                      className="p-2.5 rounded-lg border bg-muted/20 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {comment.user?.full_name || comment.user?.email || "Người dùng"}
                        </span>
                        <span>
                          {new Date(comment.created_at).toLocaleTimeString("vi-VN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <p className="text-foreground leading-normal whitespace-pre-wrap">
                        {comment.content}
                      </p>
                    </div>
                  ))}
                  {comments.length === 0 && !isLoadingComments && (
                    <p className="text-center text-xs text-muted-foreground py-2">
                      Chưa có bình luận nào.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Members, Labels, Due Date, Attachments, Actions */}
            <div className="space-y-5">
              {/* Due Date & Time */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Hạn chót &amp; Giờ</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    disabled={readOnly}
                    value={dueDate}
                    onChange={(e) => saveDueDateTime(e.target.value, dueTime)}
                    className="h-8 text-xs bg-background flex-1 min-w-0"
                  />
                  {dueDate && (
                    <Input
                      type="time"
                      disabled={readOnly}
                      aria-label="Giờ hạn chót"
                      value={dueTime}
                      onChange={(e) => saveDueDateTime(dueDate, e.target.value)}
                      className="h-8 text-xs bg-background w-24 shrink-0"
                    />
                  )}
                </div>
              </div>

              {/* Estimated Time (Minutes) */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Ước lượng thời gian (phút)</span>
                </label>
                <Input
                  type="number"
                  min="0"
                  step="15"
                  disabled={readOnly}
                  placeholder="VD: 60"
                  value={estimatedMinutesInput}
                  onChange={(e) => setEstimatedMinutesInput(e.target.value)}
                  onBlur={handleEstimatedBlur}
                  className="h-8 text-xs bg-background"
                />
              </div>

              {/* Assignees Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  <span>Người thực hiện</span>
                </label>
                <div className="space-y-1">
                  {members.map((m) => {
                    const isAssigned = (card.assignees || []).some(
                      (a) => a.user_id === m.user_id
                    );
                    return (
                      <button
                        key={m.user_id}
                        type="button"
                        onClick={() => handleToggleAssignee(m.user_id)}
                        className={cn(
                          "w-full flex items-center justify-between p-1.5 rounded-md text-xs border text-left transition-colors",
                          isAssigned
                            ? "bg-primary/10 border-primary text-primary font-semibold"
                            : "bg-background hover:bg-muted border-border text-foreground"
                        )}
                      >
                        <span className="truncate">
                          {m.profile?.full_name || m.profile?.email}
                        </span>
                        {isAssigned && <CheckSquare className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Labels Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" />
                  <span>Nhãn công việc</span>
                </label>
                <div className="flex flex-wrap gap-1">
                  {labels.map((l) => {
                    const isLinked = (card.labels || []).some((item) => item.id === l.id);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => handleToggleLabel(l.id)}
                        style={{
                          backgroundColor: isLinked ? l.color : `${l.color}15`,
                          color: isLinked ? "#ffffff" : l.color,
                          borderColor: l.color,
                        }}
                        className={cn(
                          "px-2 py-0.5 rounded text-[11px] font-semibold border transition-all",
                          isLinked ? "shadow-xs" : "opacity-75 hover:opacity-100"
                        )}
                      >
                        {l.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Attachments & Google Drive */}
              <div className="space-y-2 pt-2 border-t">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>Tệp đính kèm ({attachments.length})</span>
                  </label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingAttachment(!isAddingAttachment)}
                    className="h-6 text-xs text-primary"
                  >
                    + Thêm
                  </Button>
                </div>

                {isAddingAttachment && (
                  <form onSubmit={handleAddAttachment} className="p-2 rounded-lg border bg-muted/30 space-y-2 text-xs">
                    <Input
                      placeholder="Tên tệp hoặc tài liệu..."
                      value={newAttachmentName}
                      onChange={(e) => setNewAttachmentName(e.target.value)}
                      required
                      className="h-7 text-xs bg-background"
                    />
                    <Input
                      type="url"
                      placeholder="Đường dẫn URL hoặc liên kết Drive..."
                      value={newAttachmentUrl}
                      onChange={(e) => setNewAttachmentUrl(e.target.value)}
                      required
                      className="h-7 text-xs bg-background"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsAddingAttachment(false)}
                        className="h-6 text-xs"
                      >
                        Huỷ
                      </Button>
                      <Button type="submit" size="sm" className="h-6 text-xs">
                        Lưu tệp
                      </Button>
                    </div>
                  </form>
                )}

                <div className="space-y-1.5">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between p-2 rounded-md border bg-card text-xs group"
                    >
                      <div className="flex items-center gap-2 truncate flex-1 mr-2">
                        <Paperclip className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="truncate font-medium">{att.file_name}</span>
                        {att.storage_source === "google_drive" && (
                          <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 text-blue-500 border-blue-500/30">
                            Drive
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {isSafeHttpUrl(att.file_url) && (
                          <a
                            href={att.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 text-muted-foreground hover:text-foreground"
                            title="Mở liên kết"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteAttachment(att)}
                          className="p-1 text-muted-foreground hover:text-destructive"
                          title="Xoá tệp"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Danger Zone: Delete Card */}
              {!readOnly && (
                <div className="pt-4 border-t">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDeleteCardClick}
                    className="w-full text-xs text-destructive hover:bg-destructive/10 border-destructive/30"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                    Xoá thẻ này
                  </Button>
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Google Drive Safe Delete Confirmation Modal */}
      <DriveDeleteConfirmModal
        isOpen={isDriveDeleteModalOpen}
        onOpenChange={setIsDriveDeleteModalOpen}
        entityTypeLabel={
          pendingDriveDeleteType === "attachment" ? "Tệp đính kèm" : "Thẻ công việc"
        }
        entityTitle={
          pendingDriveDeleteType === "attachment" && pendingAttachment
            ? pendingAttachment.file_name
            : card.title
        }
        attachedFiles={driveFilesForModal}
        onConfirm={async ({ deleteFromDrive }) => {
          if (pendingDriveDeleteType === "card") {
            await performDeleteCard(deleteFromDrive);
          } else if (pendingDriveDeleteType === "attachment" && pendingAttachmentId) {
            await performDeleteAttachment(pendingAttachmentId, deleteFromDrive);
          }
          setIsDriveDeleteModalOpen(false);
        }}
      />
    </>
  );
}
