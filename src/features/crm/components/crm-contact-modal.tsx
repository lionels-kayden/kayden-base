"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { CreateContactInput } from "../schemas";
import {
  CRMContactWithInteractions,
  CRMRelationship,
  Project,
} from "@/types/database.types";
import { Loader2, Star, Tag, X } from "lucide-react";

interface CRMContactModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactToEdit?: CRMContactWithInteractions | null;
  projects?: Pick<Project, "id" | "name" | "color">[];
  onSave: (contactData: CreateContactInput, contactId?: string) => Promise<boolean | void>;
}

const CADENCE_OPTIONS = [
  { value: 7, label: "Mỗi tuần (7 ngày) - Rất thường xuyên" },
  { value: 14, label: "2 tuần (14 ngày) - Thường xuyên" },
  { value: 30, label: "Hàng tháng (30 ngày) - Định kỳ chuẩn" },
  { value: 60, label: "2 tháng (60 ngày) - Thân mật vừa" },
  { value: 90, label: "Hàng quý (90 ngày) - Duy trì quan hệ" },
  { value: 180, label: "Nửa năm (180 ngày) - Xã giao lâu dài" },
];

export function CRMContactModal({
  open,
  onOpenChange,
  contactToEdit,
  projects = [],
  onSave,
}: CRMContactModalProps) {
  const [loading, setLoading] = useState(false);
  const [fullName, setFullName] = useState(contactToEdit?.full_name || "");
  const [relationship, setRelationship] = useState<CRMRelationship>(
    contactToEdit?.relationship || "partner"
  );
  const [company, setCompany] = useState(contactToEdit?.company || "");
  const [roleTitle, setRoleTitle] = useState(contactToEdit?.role_title || "");
  const [email, setEmail] = useState(contactToEdit?.email || "");
  const [phone, setPhone] = useState(contactToEdit?.phone || "");
  const [telegramHandle, setTelegramHandle] = useState(
    contactToEdit?.telegram_handle || ""
  );
  const [birthday, setBirthday] = useState(contactToEdit?.birthday || "");
  const [contactFrequencyDays, setContactFrequencyDays] = useState<number>(
    contactToEdit?.contact_frequency_days || 30
  );
  const [notesAndPreferences, setNotesAndPreferences] = useState(
    contactToEdit?.notes_and_preferences || ""
  );
  const [isFavorite, setIsFavorite] = useState(contactToEdit?.is_favorite || false);
  const [projectId, setProjectId] = useState(contactToEdit?.project_id || "");

  // Tags input
  const [tags, setTags] = useState<string[]>(contactToEdit?.tags || []);
  const [tagInput, setTagInput] = useState("");

  // Sync form fields whenever dialog opens or contactToEdit changes (Radix does not fire onOpenChange on programmatic open)
  useEffect(() => {
    if (!open) return;
    if (contactToEdit) {
      setFullName(contactToEdit.full_name);
      setRelationship(contactToEdit.relationship);
      setCompany(contactToEdit.company || "");
      setRoleTitle(contactToEdit.role_title || "");
      setEmail(contactToEdit.email || "");
      setPhone(contactToEdit.phone || "");
      setTelegramHandle(contactToEdit.telegram_handle || "");
      setBirthday(contactToEdit.birthday || "");
      setContactFrequencyDays(contactToEdit.contact_frequency_days || 30);
      setNotesAndPreferences(contactToEdit.notes_and_preferences || "");
      setIsFavorite(contactToEdit.is_favorite || false);
      setProjectId(contactToEdit.project_id || "");
      setTags(contactToEdit.tags || []);
    } else {
      setFullName("");
      setRelationship("partner");
      setCompany("");
      setRoleTitle("");
      setEmail("");
      setPhone("");
      setTelegramHandle("");
      setBirthday("");
      setContactFrequencyDays(30);
      setNotesAndPreferences("");
      setIsFavorite(false);
      setProjectId("");
      setTags([]);
    }
    setTagInput("");
  }, [open, contactToEdit]);

  const handleOpenChange = (newOpen: boolean) => {
    onOpenChange(newOpen);
  };

  const handleAddTag = () => {
    const trimmed = tagInput.trim();
    if (trimmed && !tags.includes(trimmed)) {
      setTags([...tags, trimmed]);
      setTagInput("");
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;

    setLoading(true);
    try {
      const ok = await onSave(
        {
          full_name: fullName.trim(),
          relationship,
          company: company.trim() || null,
          role_title: roleTitle.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          telegram_handle: telegramHandle.trim().replace(/^@/, "") || null,
          birthday: birthday || null,
          contact_frequency_days: Number(contactFrequencyDays) || 30,
          tags,
          notes_and_preferences: notesAndPreferences.trim() || null,
          is_favorite: isFavorite,
          project_id: projectId || null,
        },
        contactToEdit?.id
      );
      if (ok !== false) {
        onOpenChange(false);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {contactToEdit ? "Chỉnh sửa thông tin liên hệ" : "Thêm liên hệ / đối tác mới"}
            </DialogTitle>
            <DialogDescription>
              Quản lý hồ sơ, kênh liên lạc, tần suất chăm sóc quan hệ và sở thích cá nhân.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {/* Full Name & Relationship */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-fullname">
                  Họ và tên <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="contact-fullname"
                  placeholder="VD: Nguyễn Văn Anh"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label>Mối quan hệ</Label>
                <Select
                  value={relationship}
                  onValueChange={(val) => setRelationship(val as CRMRelationship)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn mối quan hệ" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="client">Khách hàng (Client)</SelectItem>
                    <SelectItem value="partner">Đối tác (Partner)</SelectItem>
                    <SelectItem value="colleague">Đồng nghiệp (Colleague)</SelectItem>
                    <SelectItem value="mentor">Cố vấn / Mentor</SelectItem>
                    <SelectItem value="friend">Bạn bè (Friend)</SelectItem>
                    <SelectItem value="family">Gia đình (Family)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Company & Role */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-company">Công ty / Tổ chức</Label>
                <Input
                  id="contact-company"
                  placeholder="VD: Tech Corp, Vingroup..."
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contact-role">Chức vụ / Vị trí</Label>
                <Input
                  id="contact-role"
                  placeholder="VD: Founder, Giám đốc Công nghệ..."
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
              </div>
            </div>

            {/* Contact Channels: Email & Phone & Telegram */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-email">Email</Label>
                <Input
                  id="contact-email"
                  type="email"
                  placeholder="name@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contact-phone">Số điện thoại</Label>
                <Input
                  id="contact-phone"
                  placeholder="0912 345 678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contact-tele">Telegram</Label>
                <Input
                  id="contact-tele"
                  placeholder="@username"
                  value={telegramHandle}
                  onChange={(e) => setTelegramHandle(e.target.value)}
                />
              </div>
            </div>

            {/* Birthday & Cadence */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-birthday">Ngày sinh nhật</Label>
                <Input
                  id="contact-birthday"
                  type="date"
                  value={birthday}
                  onChange={(e) => setBirthday(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Nhịp giữ liên lạc (Keep-in-Touch)</Label>
                <Select
                  value={String(contactFrequencyDays)}
                  onValueChange={(val) => setContactFrequencyDays(Number(val))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn tần suất" />
                  </SelectTrigger>
                  <SelectContent>
                    {CADENCE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Link 4gaBoards Project */}
            {projects.length > 0 && (
              <div className="space-y-1.5">
                <Label>Dự án 4gaBoards liên kết</Label>
                <Select
                  value={projectId || "none"}
                  onValueChange={(val) => setProjectId(val === "none" ? "" : val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Không liên kết dự án" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- Không liên kết dự án --</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Tags */}
            <div className="space-y-1.5">
              <Label>Nhãn phân loại (Tags)</Label>
              <div className="flex gap-2">
                <Input
                  placeholder="Thêm nhãn (VD: VIP, Investor, Hanoi, AI)..."
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleAddTag}
                >
                  Thêm
                </Button>
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center space-x-1 text-xs bg-muted px-2 py-0.5 rounded-md border text-muted-foreground"
                    >
                      <Tag className="h-3 w-3" />
                      <span>{t}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(t)}
                        className="hover:text-destructive ml-1"
                        aria-label="Xóa nhãn"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Notes & Preferences */}
            <div className="space-y-1.5">
              <Label htmlFor="contact-notes">
                Sở thích & Lưu ý quan trọng (Dossier)
              </Label>
              <Textarea
                id="contact-notes"
                placeholder="VD: Thích uống trà xanh, dị ứng hải sản, thích đánh golf vào sáng thứ Bảy, hay bận vào đầu tuần..."
                rows={3}
                value={notesAndPreferences}
                onChange={(e) => setNotesAndPreferences(e.target.value)}
              />
            </div>

            {/* Favorite switch */}
            <div className="flex items-center justify-between rounded-lg border p-3 shadow-sm bg-card/40">
              <div className="space-y-0.5">
                <Label className="flex items-center space-x-2">
                  <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                  <span>Đánh dấu mối quan hệ ưu tiên (VIP)</span>
                </Label>
                <p className="text-xs text-muted-foreground">
                  Ghim liên hệ này lên đầu danh sách để dễ dàng tra cứu.
                </p>
              </div>
              <Switch
                checked={isFavorite}
                onCheckedChange={setIsFavorite}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={loading || !fullName.trim()}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {contactToEdit ? "Lưu thay đổi" : "Lưu liên hệ"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

