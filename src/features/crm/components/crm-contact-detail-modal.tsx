"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CRMContactWithInteractions,
  CRMInteractionType,
} from "@/types/database.types";
import { CreateInteractionInput } from "../schemas";
import { sanitizeTelegramHandle } from "../demo-seed";
import {
  format,
  isValid,
  parseISO,
} from "date-fns";
import { vi } from "date-fns/locale";
import {
  Phone,
  Mail,
  Send,
  Calendar,
  Clock,
  Coffee,
  MessageSquare,
  Gift,
  Users,
  AlertCircle,
  CheckCircle2,
  Tag,
  Star,
  Plus,
  Loader2,
  Pencil,
  Briefcase,
  Cake,
  FolderGit2,
  Trash2,
} from "lucide-react";

interface CRMContactDetailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: CRMContactWithInteractions | null;
  onLogInteraction: (input: CreateInteractionInput) => Promise<boolean | void>;
  onUpdateInteraction?: (
    interactionId: string,
    contactId: string,
    data: {
      interaction_type?: CRMInteractionType;
      summary?: string;
      follow_up_date?: string | null;
    }
  ) => Promise<boolean | void>;
  onDeleteInteraction?: (interactionId: string, contactId: string) => Promise<void>;
  onEditContact: (contact: CRMContactWithInteractions) => void;
}

const RELATIONSHIP_LABELS: Record<string, string> = {
  client: "Khách hàng",
  partner: "Đối tác",
  colleague: "Đồng nghiệp",
  mentor: "Cố vấn / Mentor",
  friend: "Bạn bè",
  family: "Gia đình",
};

const INTERACTION_CONFIG: Record<
  CRMInteractionType,
  { label: string; icon: any; color: string }
> = {
  coffee_meal: {
    label: "Cà phê / Ăn uống",
    icon: Coffee,
    color: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  meeting: {
    label: "Họp mặt / Gặp trực tiếp",
    icon: Users,
    color: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  },
  call: {
    label: "Gọi điện thoại",
    icon: Phone,
    color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  message: {
    label: "Nhắn tin (Chat / Zalo / Tele)",
    icon: MessageSquare,
    color: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
  },
  email: {
    label: "Gửi Email",
    icon: Mail,
    color: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  },
  gift: {
    label: "Tặng quà / Tri ân",
    icon: Gift,
    color: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  },
};

export function CRMContactDetailModal({
  open,
  onOpenChange,
  contact,
  onLogInteraction,
  onUpdateInteraction,
  onDeleteInteraction,
  onEditContact,
}: CRMContactDetailModalProps) {
  const [logging, setLogging] = useState(false);
  const [showLogForm, setShowLogForm] = useState(false);
  const [interactionType, setInteractionType] = useState<CRMInteractionType>("coffee_meal");
  const [summary, setSummary] = useState("");
  const [interactionDate, setInteractionDate] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [editingInterId, setEditingInterId] = useState<string | null>(null);
  const [editInterType, setEditInterType] = useState<CRMInteractionType>("coffee_meal");
  const [editInterSummary, setEditInterSummary] = useState("");
  const [editFollowUpDate, setEditFollowUpDate] = useState("");
  const [savingEditId, setSavingEditId] = useState<string | null>(null);

  useEffect(() => {
    setShowLogForm(false);
    setSummary("");
    setFollowUpDate("");
    setInteractionType("coffee_meal");
    setEditingInterId(null);
  }, [open, contact?.id]);

  if (!contact) return null;

  const handleCreateInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;

    setLogging(true);
    try {
      const ok = await onLogInteraction({
        contact_id: contact.id,
        interaction_type: interactionType,
        summary: summary.trim(),
        interaction_date: interactionDate
          ? new Date(interactionDate).toISOString()
          : new Date().toISOString(),
        follow_up_date: followUpDate || null,
      });
      if (ok !== false) {
        setSummary("");
        setFollowUpDate("");
        setShowLogForm(false);
      }
    } finally {
      setLogging(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto p-0">
        {/* Header Hero */}
        <div className="p-6 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent border-b">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
            <div className="flex items-center space-x-4 min-w-0">
              <div className="h-16 w-16 rounded-2xl bg-primary text-primary-foreground font-bold text-2xl flex items-center justify-center shadow-md shrink-0">
                {contact.full_name
                  .split(" ")
                  .map((w) => w[0])
                  .slice(-2)
                  .join("")
                  .toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <DialogTitle className="text-xl font-bold text-foreground truncate">
                    {contact.full_name}
                  </DialogTitle>
                  {contact.is_favorite && (
                    <Star className="h-4 w-4 text-amber-500 fill-amber-500 shrink-0" />
                  )}
                </div>
                <DialogDescription className="text-sm text-muted-foreground flex flex-wrap items-center gap-x-2 mt-0.5">
                  {contact.role_title && <span>{contact.role_title}</span>}
                  {contact.role_title && contact.company && <span>tại</span>}
                  {contact.company && (
                    <span className="font-semibold text-foreground/80">
                      {contact.company}
                    </span>
                  )}
                  {!contact.role_title && !contact.company && (
                    <span>Hồ sơ liên hệ &amp; nhật ký tương tác</span>
                  )}
                </DialogDescription>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <Badge variant="outline" className="text-xs">
                    {RELATIONSHIP_LABELS[contact.relationship] || contact.relationship}
                  </Badge>
                  {contact.project && (
                    <Badge
                      variant="secondary"
                      className="text-xs flex items-center space-x-1"
                      style={{
                        borderColor: contact.project.color,
                        color: contact.project.color,
                      }}
                    >
                      <FolderGit2 className="h-3 w-3" />
                      <span>{contact.project.name}</span>
                    </Badge>
                  )}
                  {(() => {
                    const overdueBy = Math.max(
                      1,
                      contact.daysSinceLastContact - contact.contact_frequency_days
                    );
                    if (!contact.last_contacted_at) {
                      return contact.isOverdue ? (
                        <Badge variant="destructive" className="text-xs flex items-center space-x-1">
                          <AlertCircle className="h-3 w-3" />
                          <span>
                            Chưa từng liên lạc (quá nhịp {contact.contact_frequency_days} ngày)
                          </span>
                        </Badge>
                      ) : (
                        <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border-emerald-500/30 text-xs flex items-center space-x-1">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Chưa từng ghi nhận tương tác</span>
                        </Badge>
                      );
                    }
                    return contact.isOverdue ? (
                      <Badge variant="destructive" className="text-xs flex items-center space-x-1">
                        <AlertCircle className="h-3 w-3" />
                        <span>
                          Đã {contact.daysSinceLastContact} ngày · quá hạn {overdueBy} ngày (nhịp{" "}
                          {contact.contact_frequency_days} ngày)
                        </span>
                      </Badge>
                    ) : (
                      <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border-emerald-500/30 text-xs flex items-center space-x-1">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>
                          Duy trì tốt ({contact.daysSinceLastContact} ngày trước)
                        </span>
                      </Badge>
                    );
                  })()}
                </div>
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="space-x-1 text-xs"
              onClick={() => {
                onOpenChange(false);
                onEditContact(contact);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Chỉnh sửa</span>
            </Button>
          </div>

          {/* Quick Communication Actions */}
          <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-border/50">
            {contact.phone && (
              <a
                href={`tel:${contact.phone}`}
                className="inline-flex items-center space-x-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-background border hover:bg-muted transition-colors shadow-sm"
              >
                <Phone className="h-3.5 w-3.5 text-emerald-500" />
                <span>{contact.phone}</span>
              </a>
            )}
            {contact.email && (
              <a
                href={`mailto:${contact.email}`}
                className="inline-flex items-center space-x-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-background border hover:bg-muted transition-colors shadow-sm"
              >
                <Mail className="h-3.5 w-3.5 text-blue-500" />
                <span>{contact.email}</span>
              </a>
            )}
            {(() => {
              const cleanTelegram = sanitizeTelegramHandle(contact.telegram_handle);
              if (!cleanTelegram) return null;
              return (
                <a
                  href={`https://t.me/${encodeURIComponent(cleanTelegram)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center space-x-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-background border hover:bg-muted transition-colors shadow-sm"
                >
                  <Send className="h-3.5 w-3.5 text-sky-500" />
                  <span>@{cleanTelegram}</span>
                </a>
              );
            })()}
            {contact.birthday && isValid(parseISO(contact.birthday)) && (
              <div className="inline-flex items-center space-x-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-background border shadow-sm text-pink-500">
                <Cake className="h-3.5 w-3.5" />
                <span>Sinh nhật: {format(parseISO(contact.birthday), "dd/MM/yyyy")}</span>
              </div>
            )}
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-6">
          {/* Notes and Preferences Dossier */}
          {contact.notes_and_preferences && (
            <div className="rounded-xl border bg-card/60 p-4 space-y-1.5">
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center space-x-1.5">
                <Briefcase className="h-3.5 w-3.5 text-primary" />
                <span>Hồ sơ & Sở thích cá nhân (Dossier)</span>
              </h4>
              <p className="text-sm whitespace-pre-wrap leading-relaxed text-foreground/90">
                {contact.notes_and_preferences}
              </p>
            </div>
          )}

          {/* Tags */}
          {contact.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {contact.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center space-x-1 text-xs bg-muted px-2 py-0.5 rounded-md border text-muted-foreground"
                >
                  <Tag className="h-3 w-3" />
                  <span>{tag}</span>
                </span>
              ))}
            </div>
          )}

          {/* Interactions Header & Log Form */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base flex items-center space-x-2">
                  <Clock className="h-4 w-4 text-primary" />
                  <span>Lịch sử tương tác ({contact.interactions.length})</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Ghi lại các cuộc gọi, buổi họp, cà phê hoặc sự kiện quan trọng.
                </p>
              </div>

              {!showLogForm && (
                <Button
                  size="sm"
                  className="space-x-1 text-xs"
                  onClick={() => {
                    setInteractionDate(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
                    setShowLogForm(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Ghi nhận tương tác</span>
                </Button>
              )}
            </div>

            {/* Quick Log Form */}
            {showLogForm && (
              <form
                onSubmit={handleCreateInteraction}
                className="rounded-xl border bg-muted/40 p-4 space-y-3 animate-in fade-in-50 duration-200"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Thêm bản ghi tương tác mới
                  </h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => setShowLogForm(false)}
                  >
                    Đóng
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Hình thức tương tác</Label>
                    <Select
                      value={interactionType}
                      onValueChange={(val) =>
                        setInteractionType(val as CRMInteractionType)
                      }
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(INTERACTION_CONFIG).map(([key, cfg]) => (
                          <SelectItem key={key} value={key}>
                            {cfg.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Thời điểm tương tác</Label>
                    <Input
                      type="datetime-local"
                      className="h-9 text-xs"
                      value={interactionDate}
                      onChange={(e) => setInteractionDate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Nội dung trao đổi & ghi chú</Label>
                  <Input
                    placeholder="VD: Trao đổi về lộ trình dự án AI, hẹn tuần sau chốt hợp đồng..."
                    className="h-9 text-xs"
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Ngày cần liên hệ lại (Follow-up)</Label>
                    <Input
                      type="date"
                      className="h-9 text-xs"
                      value={followUpDate}
                      onChange={(e) => setFollowUpDate(e.target.value)}
                    />
                  </div>

                  <div className="flex items-end">
                    <Button
                      type="submit"
                      size="sm"
                      className="w-full h-9 text-xs"
                      disabled={logging || !summary.trim()}
                    >
                      {logging && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                      Lưu tương tác ngay
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* Timeline List */}
            {contact.interactions.length === 0 ? (
              <div className="text-center py-8 rounded-xl border border-dashed text-muted-foreground space-y-1.5">
                <Clock className="mx-auto h-8 w-8 text-muted-foreground/40" />
                <p className="text-sm font-medium">Chưa có bản ghi tương tác nào</p>
                <p className="text-xs">
                  Bấm &quot;Ghi nhận tương tác&quot; để bắt đầu lưu lại nhật ký kết nối.
                </p>
              </div>
            ) : (
              <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-border">
                {contact.interactions.map((inter) => {
                  const cfg =
                    INTERACTION_CONFIG[inter.interaction_type] ||
                    INTERACTION_CONFIG.coffee_meal;
                  const Icon = cfg.icon;
                  const date = parseISO(inter.interaction_date);
                  const followUpParsed = inter.follow_up_date
                    ? parseISO(inter.follow_up_date)
                    : null;

                  return (
                    <div key={inter.id} className="relative group">
                      {/* Timeline dot */}
                      <div className="absolute -left-6 top-1 h-5 w-5 rounded-full bg-background border-2 border-primary flex items-center justify-center">
                        <div className="h-1.5 w-1.5 rounded-full bg-primary" />
                      </div>

                      <div className="rounded-xl border bg-card/60 p-3.5 shadow-sm space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center space-x-1 text-xs font-semibold px-2 py-0.5 rounded-md ${cfg.color}`}
                            >
                              <Icon className="h-3 w-3" />
                              <span>{cfg.label}</span>
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {isValid(date)
                                ? format(date, "HH:mm, 'ngày' dd/MM/yyyy", { locale: vi })
                                : "Không rõ thời gian"}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {followUpParsed && isValid(followUpParsed) && (
                              <Badge variant="outline" className="text-[10px] text-amber-500 border-amber-500/30">
                                Lịch hẹn: {format(followUpParsed, "dd/MM/yyyy")}
                              </Badge>
                            )}
                            {onUpdateInteraction && editingInterId !== inter.id && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-primary"
                                title="Sửa tương tác"
                                onClick={() => {
                                  setEditingInterId(inter.id);
                                  setEditInterType(inter.interaction_type);
                                  setEditInterSummary(inter.summary);
                                  setEditFollowUpDate(
                                    inter.follow_up_date ? inter.follow_up_date.slice(0, 10) : ""
                                  );
                                }}
                              >
                                <Pencil className="h-3 w-3" />
                              </Button>
                            )}
                            {onDeleteInteraction && editingInterId !== inter.id && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive"
                                title="Xóa tương tác"
                                onClick={() => onDeleteInteraction(inter.id, contact.id)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            )}
                          </div>
                        </div>

                        {editingInterId === inter.id ? (
                          <div className="space-y-2 pt-1 border-t border-border/50">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <Select
                                value={editInterType}
                                onValueChange={(v) => setEditInterType(v as CRMInteractionType)}
                              >
                                <SelectTrigger className="h-8 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {(Object.keys(INTERACTION_CONFIG) as CRMInteractionType[]).map((t) => (
                                    <SelectItem key={t} value={t}>
                                      {INTERACTION_CONFIG[t].label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Input
                                type="date"
                                value={editFollowUpDate}
                                onChange={(e) => setEditFollowUpDate(e.target.value)}
                                className="h-8 text-xs"
                                title="Lịch hẹn kết nối tiếp theo"
                              />
                            </div>
                            <Textarea
                              rows={2}
                              value={editInterSummary}
                              onChange={(e) => setEditInterSummary(e.target.value)}
                              className="text-xs"
                            />
                            <div className="flex justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setEditingInterId(null)}
                              >
                                Hủy
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-xs"
                                disabled={savingEditId === inter.id || !editInterSummary.trim()}
                                onClick={async () => {
                                  if (!onUpdateInteraction || !editInterSummary.trim()) return;
                                  setSavingEditId(inter.id);
                                  try {
                                    const ok = await onUpdateInteraction(inter.id, contact.id, {
                                      interaction_type: editInterType,
                                      summary: editInterSummary.trim(),
                                      follow_up_date: editFollowUpDate || null,
                                    });
                                    if (ok !== false) setEditingInterId(null);
                                  } finally {
                                    setSavingEditId(null);
                                  }
                                }}
                              >
                                Lưu
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-sm text-foreground/90 leading-normal">
                            {inter.summary}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

