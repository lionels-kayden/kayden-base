"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import {
  CRMContactWithInteractions,
  CRMRelationship,
  Project,
} from "@/types/database.types";
import { CreateContactInput, CreateInteractionInput } from "../schemas";
import { sanitizeTelegramHandle } from "../demo-seed";
import { CRMContactModal } from "./crm-contact-modal";
import { CRMContactDetailModal } from "./crm-contact-detail-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Search,
  Plus,
  Users,
  AlertTriangle,
  Cake,
  Star,
  Phone,
  Mail,
  Send,
  MoreVertical,
  Pencil,
  Trash2,
  Calendar,
  CalendarClock,
  CopyCheck,
  MessageSquare,
  Clock,
  Briefcase,
  Tag,
  FolderGit2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  format,
  isValid,
  parseISO,
  differenceInCalendarDays,
  setYear,
} from "date-fns";

interface CRMContactsBoardProps {
  contacts: CRMContactWithInteractions[];
  projects?: Pick<Project, "id" | "name" | "color">[];
  initialSelectedContactId?: string | null;
  onSaveContact: (data: CreateContactInput, id?: string) => Promise<boolean | void>;
  onDeleteContact: (id: string) => Promise<void>;
  onLogInteraction: (input: CreateInteractionInput) => Promise<boolean | void>;
  onUpdateInteraction?: (
    interactionId: string,
    contactId: string,
    data: {
      interaction_type?: CRMContactWithInteractions["interactions"][number]["interaction_type"];
      summary?: string;
      follow_up_date?: string | null;
    }
  ) => Promise<boolean | void>;
  onDeleteInteraction?: (interactionId: string, contactId: string) => Promise<void>;
}

const RELATIONSHIP_MAP: Record<CRMRelationship, { label: string; color: string }> = {
  client: { label: "Khách hàng", color: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20" },
  partner: { label: "Đối tác", color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20" },
  colleague: { label: "Đồng nghiệp", color: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20" },
  mentor: { label: "Cố vấn / Mentor", color: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20" },
  friend: { label: "Bạn bè", color: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20" },
  family: { label: "Gia đình", color: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20" },
};

function getDaysUntilBirthday(
  birthdayStr?: string | null,
  referenceDate?: Date
): number | null {
  if (!birthdayStr) return null;
  try {
    const today = referenceDate ? new Date(referenceDate) : new Date();
    today.setHours(0, 0, 0, 0);
    const bdate = parseISO(birthdayStr);
    if (!isValid(bdate)) return null;
    let nextBday = setYear(bdate, today.getFullYear());
    if (nextBday < today) {
      nextBday = setYear(bdate, today.getFullYear() + 1);
    }
    return differenceInCalendarDays(nextBday, today);
  } catch {
    return null;
  }
}

function getPendingFollowUp(
  contact: CRMContactWithInteractions,
  referenceDate: Date
): { date: Date; daysUntil: number } | null {
  const today = new Date(referenceDate);
  today.setHours(0, 0, 0, 0);

  const sorted = [...contact.interactions].sort(
    (a, b) => new Date(b.interaction_date).getTime() - new Date(a.interaction_date).getTime()
  );
  for (const inter of sorted) {
    if (!inter.follow_up_date) continue;
    const fDate = parseISO(inter.follow_up_date);
    if (!isValid(fDate)) continue;
    fDate.setHours(0, 0, 0, 0);
    // Check if any newer interaction happened on or after follow_up_date
    const latestInterDate = sorted[0] ? parseISO(sorted[0].interaction_date) : null;
    if (
      latestInterDate &&
      isValid(latestInterDate) &&
      sorted[0].id !== inter.id &&
      differenceInCalendarDays(latestInterDate, fDate) >= 0
    ) {
      return null;
    }
    return {
      date: fDate,
      daysUntil: differenceInCalendarDays(fDate, today),
    };
  }
  return null;
}

export function CRMContactsBoard({
  contacts,
  projects = [],
  initialSelectedContactId = null,
  onSaveContact,
  onDeleteContact,
  onLogInteraction,
  onUpdateInteraction,
  onDeleteInteraction,
}: CRMContactsBoardProps) {
  const [referenceDate, setReferenceDate] = useState<Date>(
    () => new Date("2026-11-25T12:00:00.000Z")
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [filterRelationship, setFilterRelationship] = useState<string>("all");
  const [filterCadence, setFilterCadence] = useState<
    "all" | "overdue" | "follow_up" | "birthday" | "favorite"
  >("all");
  const [dedupModalOpen, setDedupModalOpen] = useState(false);

  // Modals state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<CRMContactWithInteractions | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const handledContactIdRef = useRef<string | null>(null);

  useEffect(() => {
    setReferenceDate(new Date());
  }, []);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedContactId) || null,
    [contacts, selectedContactId]
  );

  // Auto-open contact dossier once when deep-linked from Global Search (?contactId=...)
  useEffect(() => {
    if (!initialSelectedContactId) {
      handledContactIdRef.current = null;
      return;
    }
    if (
      handledContactIdRef.current !== initialSelectedContactId &&
      contacts.some((c) => c.id === initialSelectedContactId)
    ) {
      handledContactIdRef.current = initialSelectedContactId;
      setSelectedContactId(initialSelectedContactId);
      setDetailModalOpen(true);
    }
  }, [initialSelectedContactId, contacts]);

  // Radar metrics
  const radarMetrics = useMemo(() => {
    const total = contacts.length;
    const overdue = contacts.filter((c) => c.isOverdue).length;
    const favorites = contacts.filter((c) => c.is_favorite).length;

    const upcomingBirthdays = contacts.filter((c) => {
      const days = getDaysUntilBirthday(c.birthday, referenceDate);
      return days !== null && days >= 0 && days <= 30;
    }).length;

    const followUpDue = contacts.filter((c) => {
      const f = getPendingFollowUp(c, referenceDate);
      return f !== null && f.daysUntil <= 7;
    }).length;

    return { total, overdue, followUpDue, upcomingBirthdays, favorites };
  }, [contacts, referenceDate]);

  // Duplicate detection by normalized email, phone digits, or exact full name
  const duplicateGroups = useMemo(() => {
    const groups: { reason: string; items: CRMContactWithInteractions[] }[] = [];
    const seenPairKeys = new Set<string>();

    const addBucket = (keyFn: (c: CRMContactWithInteractions) => string, label: string) => {
      const map = new Map<string, CRMContactWithInteractions[]>();
      for (const c of contacts) {
        const key = keyFn(c);
        if (!key) continue;
        const arr = map.get(key) || [];
        arr.push(c);
        map.set(key, arr);
      }
      map.forEach((items, key) => {
        if (items.length < 2) return;
        const pairSig = items
          .map((x) => x.id)
          .sort()
          .join("|");
        if (!seenPairKeys.has(pairSig)) {
          seenPairKeys.add(pairSig);
          groups.push({ reason: `${label}: ${key}`, items });
        }
      });
    };

    addBucket((c) => (c.email || "").trim().toLowerCase(), "Trùng Email");
    addBucket((c) => {
      const digits = (c.phone || "").replace(/\D/g, "");
      return digits.length >= 7 ? digits : "";
    }, "Trùng SĐT");
    addBucket((c) => c.full_name.trim().toLowerCase(), "Trùng Họ tên");
    return groups;
  }, [contacts]);

  // Filtered contacts
  const filteredContacts = useMemo(() => {
    return contacts.filter((c) => {
      // Search
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matchesName = c.full_name.toLowerCase().includes(term);
        const matchesCompany = (c.company || "").toLowerCase().includes(term);
        const matchesRole = (c.role_title || "").toLowerCase().includes(term);
        const matchesTags = c.tags.some((t) => t.toLowerCase().includes(term));
        if (!matchesName && !matchesCompany && !matchesRole && !matchesTags) {
          return false;
        }
      }

      // Relationship filter
      if (filterRelationship !== "all" && c.relationship !== filterRelationship) {
        return false;
      }

      // Cadence & special filters
      if (filterCadence === "overdue" && !c.isOverdue) return false;
      if (filterCadence === "follow_up") {
        const f = getPendingFollowUp(c, referenceDate);
        if (!f || f.daysUntil > 7) return false;
      }
      if (filterCadence === "favorite" && !c.is_favorite) return false;
      if (filterCadence === "birthday") {
        const days = getDaysUntilBirthday(c.birthday, referenceDate);
        if (days === null || days < 0 || days > 30) return false;
      }

      return true;
    });
  }, [contacts, searchTerm, filterRelationship, filterCadence, referenceDate]);

  const handleOpenAdd = () => {
    setEditingContact(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (contact: CRMContactWithInteractions) => {
    setEditingContact(contact);
    setModalOpen(true);
  };

  const handleOpenDetail = (contact: CRMContactWithInteractions) => {
    setSelectedContactId(contact.id);
    setDetailModalOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Radar Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {/* Total contacts */}
        <div
          onClick={() => {
            setFilterCadence("all");
            setFilterRelationship("all");
          }}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-primary/50 shadow-sm ${
            filterCadence === "all" && filterRelationship === "all"
              ? "ring-2 ring-primary/30 border-primary"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-primary font-semibold text-xs">
            <Users className="h-4 w-4" />
            <span>Tổng số liên hệ</span>
          </div>
          <p className="text-2xl font-bold mt-1.5">{radarMetrics.total}</p>
          <p className="text-xs text-muted-foreground">Mạng lưới quan hệ đối tác</p>
        </div>

        {/* Overdue Cadence Radar */}
        <div
          onClick={() => setFilterCadence("overdue")}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-destructive/50 shadow-sm ${
            filterCadence === "overdue"
              ? "ring-2 ring-destructive/30 border-destructive bg-destructive/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-destructive font-semibold text-xs">
            <AlertTriangle className="h-4 w-4" />
            <span>Cần liên lạc lại</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-destructive">
            {radarMetrics.overdue}
          </p>
          <p className="text-xs text-muted-foreground">Quá chu kỳ Keep-in-Touch</p>
        </div>

        {/* Scheduled Follow-up Radar */}
        <div
          onClick={() => setFilterCadence("follow_up")}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-orange-500/50 shadow-sm ${
            filterCadence === "follow_up"
              ? "ring-2 ring-orange-500/30 border-orange-500 bg-orange-500/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-orange-500 font-semibold text-xs">
            <CalendarClock className="h-4 w-4" />
            <span>Hẹn Follow-up</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-orange-500">
            {radarMetrics.followUpDue}
          </p>
          <p className="text-xs text-muted-foreground">Đến hạn trong 7 ngày</p>
        </div>

        {/* Birthday Radar */}
        <div
          onClick={() => setFilterCadence("birthday")}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-pink-500/50 shadow-sm ${
            filterCadence === "birthday"
              ? "ring-2 ring-pink-500/30 border-pink-500 bg-pink-500/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-pink-500 font-semibold text-xs">
            <Cake className="h-4 w-4" />
            <span>Sinh nhật sắp tới</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-pink-500">
            {radarMetrics.upcomingBirthdays}
          </p>
          <p className="text-xs text-muted-foreground">Trong vòng 30 ngày tới</p>
        </div>

        {/* Favorites VIP */}
        <div
          onClick={() => setFilterCadence("favorite")}
          className={`col-span-2 lg:col-span-1 p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-amber-500/50 shadow-sm ${
            filterCadence === "favorite"
              ? "ring-2 ring-amber-500/30 border-amber-500 bg-amber-500/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-amber-500 font-semibold text-xs">
            <Star className="h-4 w-4 fill-amber-500" />
            <span>Quan hệ ưu tiên (VIP)</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-amber-500">
            {radarMetrics.favorites}
          </p>
          <p className="text-xs text-muted-foreground">Đã ghim theo dõi sát</p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Tìm theo tên, công ty, chức danh, tag..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {duplicateGroups.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDedupModalOpen(true)}
              className="h-9 text-xs gap-1.5 border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
            >
              <CopyCheck className="h-3.5 w-3.5" />
              <span>Trùng lặp ({duplicateGroups.length})</span>
            </Button>
          )}
          <Button
            size="sm"
            onClick={handleOpenAdd}
            className="space-x-1.5 h-9 text-xs justify-center"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm liên hệ mới</span>
          </Button>
        </div>
      </div>

      {/* Relationship filter pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-sm scrollbar-none">
        <Button
          variant={filterRelationship === "all" ? "default" : "outline"}
          size="sm"
          className="rounded-full text-xs h-7 px-3"
          onClick={() => setFilterRelationship("all")}
        >
          Tất cả nhóm
        </Button>
        {(Object.keys(RELATIONSHIP_MAP) as CRMRelationship[]).map((rel) => {
          const count = contacts.filter((c) => c.relationship === rel).length;
          return (
            <Button
              key={rel}
              variant={filterRelationship === rel ? "default" : "outline"}
              size="sm"
              className="rounded-full text-xs h-7 px-3 whitespace-nowrap"
              onClick={() => setFilterRelationship(rel)}
            >
              {RELATIONSHIP_MAP[rel].label} ({count})
            </Button>
          );
        })}
      </div>

      {/* Contacts Grid */}
      {filteredContacts.length === 0 ? (
        <div className="rounded-xl border border-dashed p-12 text-center space-y-3 bg-card/40">
          <Users className="mx-auto h-10 w-10 text-muted-foreground/40" />
          <h3 className="font-semibold text-lg">Không tìm thấy liên hệ nào</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto">
            Không có liên hệ nào khớp với điều kiện tìm kiếm hoặc bộ lọc hiện tại.
          </p>
          <Button variant="outline" size="sm" onClick={() => {
            setSearchTerm("");
            setFilterRelationship("all");
            setFilterCadence("all");
          }}>
            Xóa bộ lọc
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredContacts.map((contact) => {
            const relCfg =
              RELATIONSHIP_MAP[contact.relationship] ||
              RELATIONSHIP_MAP.partner;
            const daysToBday = getDaysUntilBirthday(contact.birthday, referenceDate);
            const isBirthdaySoon = daysToBday !== null && daysToBday >= 0 && daysToBday <= 30;

            return (
              <div
                key={contact.id}
                className="rounded-xl border bg-card/60 backdrop-blur-sm p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-3 group"
              >
                <div>
                  {/* Top card bar */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-3 min-w-0 flex-1">
                      <div className="h-10 w-10 rounded-xl bg-primary/15 text-primary font-bold text-sm flex items-center justify-center shrink-0 border border-primary/20">
                        {contact.full_name
                          .split(" ")
                          .map((w) => w[0])
                          .slice(-2)
                          .join("")
                          .toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-1.5">
                          <h4
                            onClick={() => handleOpenDetail(contact)}
                            className="font-bold text-foreground truncate cursor-pointer hover:underline"
                          >
                            {contact.full_name}
                          </h4>
                          {contact.is_favorite && (
                            <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {contact.role_title
                            ? `${contact.role_title}${contact.company ? ` • ${contact.company}` : ""}`
                            : contact.company || "Cá nhân"}
                        </p>
                      </div>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Tùy chọn liên hệ"
                          className="h-8 w-8 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => handleOpenDetail(contact)}>
                          <Clock className="mr-2 h-4 w-4" />
                          <span>Chi tiết & Lịch sử</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleOpenEdit(contact)}>
                          <Pencil className="mr-2 h-4 w-4" />
                          <span>Chỉnh sửa liên hệ</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => onDeleteContact(contact.id)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          <span>Xóa liên hệ</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Relationship & Project Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                    <Badge
                      variant="outline"
                      className={`text-[10px] px-2 py-0 h-4 font-medium ${relCfg.color}`}
                    >
                      {relCfg.label}
                    </Badge>

                    {contact.project && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] px-1.5 py-0 h-4 flex items-center space-x-1"
                        style={{
                          borderColor: contact.project.color,
                          color: contact.project.color,
                        }}
                      >
                        <FolderGit2 className="h-2.5 w-2.5" />
                        <span>{contact.project.name}</span>
                      </Badge>
                    )}

                    {isBirthdaySoon && (
                      <Badge className="bg-pink-500/15 text-pink-600 dark:text-pink-400 border-pink-500/20 text-[10px] px-1.5 py-0 h-4 flex items-center space-x-1">
                        <Cake className="h-2.5 w-2.5" />
                        <span>Sinh nhật sau {daysToBday} ngày 🎂</span>
                      </Badge>
                    )}

                    {(() => {
                      const pendingFollow = getPendingFollowUp(contact, referenceDate);
                      if (!pendingFollow) return null;
                      const label =
                        pendingFollow.daysUntil < 0
                          ? `Quá hạn hẹn ${Math.abs(pendingFollow.daysUntil)} ngày`
                          : pendingFollow.daysUntil === 0
                            ? "Hẹn liên hệ hôm nay"
                            : `Hẹn ${format(pendingFollow.date, "dd/MM")} (còn ${pendingFollow.daysUntil}n)`;
                      return (
                        <Badge
                          className={`text-[10px] px-1.5 py-0 h-4 flex items-center space-x-1 ${
                            pendingFollow.daysUntil <= 0
                              ? "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30"
                              : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                          }`}
                        >
                          <CalendarClock className="h-2.5 w-2.5" />
                          <span>{label}</span>
                        </Badge>
                      );
                    })()}
                  </div>

                  {/* Cadence Status */}
                  <div className="mt-2.5">
                    {(() => {
                      const overdueBy = Math.max(
                        1,
                        contact.daysSinceLastContact - contact.contact_frequency_days
                      );
                      if (!contact.last_contacted_at) {
                        return contact.isOverdue ? (
                          <div className="text-[11px] font-semibold text-destructive flex items-center space-x-1 bg-destructive/10 px-2 py-1 rounded-md">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>
                              Chưa từng liên lạc (quá nhịp {contact.contact_frequency_days} ngày)
                            </span>
                          </div>
                        ) : (
                          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center space-x-1 bg-emerald-500/10 px-2 py-1 rounded-md">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>Chưa từng ghi nhận tương tác</span>
                          </div>
                        );
                      }

                      return contact.isOverdue ? (
                        <div className="text-[11px] font-semibold text-destructive flex items-center space-x-1 bg-destructive/10 px-2 py-1 rounded-md">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>
                            Cần liên lạc lại! (Đã {contact.daysSinceLastContact} ngày · quá hạn{" "}
                            {overdueBy} ngày / nhịp {contact.contact_frequency_days} ngày)
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center space-x-1 bg-emerald-500/10 px-2 py-1 rounded-md">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>
                            Duy trì tốt: vừa kết nối {contact.daysSinceLastContact} ngày trước
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Last interaction snippet */}
                  {contact.interactions.length > 0 && (
                    <div className="mt-2 text-xs text-muted-foreground line-clamp-1 italic bg-muted/30 px-2 py-1 rounded">
                      &quot;{contact.interactions[0].summary}&quot;
                    </div>
                  )}

                  {/* Tags */}
                  {contact.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2.5">
                      {contact.tags.slice(0, 3).map((t) => (
                        <span
                          key={t}
                          className="text-[10px] bg-muted/60 text-muted-foreground px-1.5 py-0.5 rounded border"
                        >
                          #{t}
                        </span>
                      ))}
                      {contact.tags.length > 3 && (
                        <span className="text-[10px] text-muted-foreground">
                          +{contact.tags.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Footer: Channels & Detail Button */}
                <div className="pt-2 border-t flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-1">
                    {contact.phone && (
                      <a
                        href={`tel:${contact.phone}`}
                        title={`Gọi ${contact.phone}`}
                        className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-emerald-500 hover:bg-emerald-500/10 transition-colors"
                      >
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {contact.email && (
                      <a
                        href={`mailto:${contact.email}`}
                        title={`Gửi email ${contact.email}`}
                        className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-blue-500 hover:bg-blue-500/10 transition-colors"
                      >
                        <Mail className="h-3.5 w-3.5" />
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
                          title={`Chat Telegram @${cleanTelegram}`}
                          className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-sky-500 hover:bg-sky-500/10 transition-colors"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </a>
                      );
                    })()}
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-7 text-xs px-2.5 space-x-1"
                    onClick={() => handleOpenDetail(contact)}
                  >
                    <span>Hồ sơ & Nhật ký</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Contact Modal */}
      <CRMContactModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        contactToEdit={editingContact}
        projects={projects}
        onSave={onSaveContact}
      />

      {/* Contact Dossier & Interaction Detail Modal */}
      <CRMContactDetailModal
        open={detailModalOpen}
        onOpenChange={setDetailModalOpen}
        contact={selectedContact}
        onLogInteraction={onLogInteraction}
        onUpdateInteraction={onUpdateInteraction}
        onDeleteInteraction={onDeleteInteraction}
        onEditContact={handleOpenEdit}
      />

      {/* Duplicate Detection Modal */}
      <Dialog open={dedupModalOpen} onOpenChange={setDedupModalOpen}>
        <DialogContent className="sm:max-w-[560px] max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <CopyCheck className="h-4 w-4 text-amber-500" />
              <span>Kiểm tra liên hệ trùng lặp ({duplicateGroups.length})</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Các liên hệ có cùng Email, Số điện thoại hoặc Họ tên trong danh bạ. Bạn có thể mở hồ sơ để kiểm tra hoặc xóa bản sao dư thừa.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            {duplicateGroups.length === 0 ? (
              <p className="text-center text-muted-foreground py-6">
                Không còn liên hệ trùng lặp nào!
              </p>
            ) : (
              duplicateGroups.map((group, idx) => (
                <div key={idx} className="rounded-xl border p-3 bg-muted/20 space-y-2">
                  <div className="font-semibold text-amber-600 dark:text-amber-400">
                    {group.reason}
                  </div>
                  <div className="space-y-1.5">
                    {group.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg border bg-background"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{item.full_name}</div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {[item.company, item.email, item.phone].filter(Boolean).join(" • ") ||
                              `${item.interactions.length} tương tác`}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => {
                              setDedupModalOpen(false);
                              handleOpenDetail(item);
                            }}
                          >
                            Mở
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-destructive hover:bg-destructive/10"
                            onClick={() => onDeleteContact(item.id)}
                          >
                            Xóa bản sao
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

