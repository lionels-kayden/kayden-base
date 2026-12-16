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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CreateHabitInput } from "../schemas";
import { HabitWithLogs, HabitCategory, HabitFrequency } from "@/types/database.types";
import { Loader2 } from "lucide-react";

interface HabitModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  habitToEdit?: HabitWithLogs | null;
  onSave: (habitData: CreateHabitInput, habitId?: string) => Promise<boolean | void>;
}

const PRESET_COLORS = [
  { hex: "#10b981", label: "Xanh ngọc" },
  { hex: "#3b82f6", label: "Xanh dương" },
  { hex: "#6366f1", label: "Chàm" },
  { hex: "#8b5cf6", label: "Tím" },
  { hex: "#ec4899", label: "Hồng" },
  { hex: "#f59e0b", label: "Vàng hổ phách" },
  { hex: "#f43f5e", label: "Đỏ hồng" },
  { hex: "#14b8a6", label: "Xanh mòng két" },
];

const PRESET_ICONS = [
  { id: "check-circle", label: "Hoàn thành" },
  { id: "droplets", label: "Nước uống" },
  { id: "book-open", label: "Đọc sách" },
  { id: "dumbbell", label: "Thể thao" },
  { id: "sparkles", label: "Chánh niệm" },
  { id: "brain", label: "Tư duy" },
  { id: "wallet", label: "Tiết kiệm" },
  { id: "flame", label: "Tập trung" },
];

export function HabitModal({
  open,
  onOpenChange,
  habitToEdit,
  onSave,
}: HabitModalProps) {
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState(habitToEdit?.title || "");
  const [description, setDescription] = useState(habitToEdit?.description || "");
  const [category, setCategory] = useState<HabitCategory>(habitToEdit?.category || "health");
  const [frequency, setFrequency] = useState<HabitFrequency>(habitToEdit?.frequency || "daily");
  const [targetCount, setTargetCount] = useState<number>(habitToEdit?.target_count || 1);
  const [unit, setUnit] = useState(habitToEdit?.unit || "lần");
  const [reminderTime, setReminderTime] = useState(habitToEdit?.reminder_time || "");
  const [color, setColor] = useState(habitToEdit?.color || "#10b981");
  const [icon, setIcon] = useState(habitToEdit?.icon || "check-circle");

  // Sync form state whenever modal opens or habitToEdit changes
  useEffect(() => {
    if (!open) return;
    if (habitToEdit) {
      setTitle(habitToEdit.title);
      setDescription(habitToEdit.description || "");
      setCategory(habitToEdit.category);
      setFrequency(habitToEdit.frequency);
      setTargetCount(habitToEdit.target_count);
      setUnit(habitToEdit.unit);
      setReminderTime(habitToEdit.reminder_time || "");
      setColor(habitToEdit.color);
      setIcon(habitToEdit.icon);
    } else {
      setTitle("");
      setDescription("");
      setCategory("health");
      setFrequency("daily");
      setTargetCount(1);
      setUnit("lần");
      setReminderTime("");
      setColor("#10b981");
      setIcon("check-circle");
    }
  }, [open, habitToEdit]);

  const handleOpenChange = (newOpen: boolean) => {
    onOpenChange(newOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    setLoading(true);
    try {
      const ok = await onSave(
        {
          title: title.trim(),
          description: description.trim() || null,
          category,
          frequency,
          target_count: Number(targetCount) || 1,
          unit: unit.trim() || "lần",
          reminder_time: reminderTime || null,
          color,
          icon,
        },
        habitToEdit?.id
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
      <DialogContent className="sm:max-w-[520px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {habitToEdit ? "Chỉnh sửa thói quen" : "Tạo thói quen mới"}
            </DialogTitle>
            <DialogDescription>
              Thiết lập mục tiêu kiên trì mỗi ngày để nuôi dưỡng chuỗi thành tích bền vững.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {/* Title */}
            <div className="space-y-1.5">
              <Label htmlFor="habit-title">
                Tên thói quen <span className="text-destructive">*</span>
              </Label>
              <Input
                id="habit-title"
                placeholder="VD: Uống 2L nước lọc, Đọc sách 30 phút..."
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="habit-desc">Ghi chú mục tiêu hoặc động lực</Label>
              <Input
                id="habit-desc"
                placeholder="VD: Nâng cao thể lực, phát triển tư duy..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {/* Category & Frequency */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Danh mục</Label>
                <Select
                  value={category}
                  onValueChange={(val) => setCategory(val as HabitCategory)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn danh mục" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="health">Sức khỏe & Thể chất</SelectItem>
                    <SelectItem value="learning">Học tập & Kỹ năng</SelectItem>
                    <SelectItem value="mindfulness">Chánh niệm & Tinh thần</SelectItem>
                    <SelectItem value="productivity">Hiệu suất & Công việc</SelectItem>
                    <SelectItem value="finance">Quản lý Tài chính</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>Tần suất lặp lại</Label>
                <Select
                  value={frequency}
                  onValueChange={(val) => setFrequency(val as HabitFrequency)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn tần suất" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="daily">Hàng ngày (Daily)</SelectItem>
                    <SelectItem value="weekdays">Ngày làm việc (T2 - T6)</SelectItem>
                    <SelectItem value="weekly">Hàng tuần (Weekly)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Target Count & Unit */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="habit-target">Mục tiêu mỗi ngày</Label>
                <Input
                  id="habit-target"
                  type="number"
                  min={1}
                  max={1000}
                  value={targetCount}
                  onChange={(e) => setTargetCount(Math.max(1, parseInt(e.target.value) || 1))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="habit-unit">Đơn vị đo lường</Label>
                <Input
                  id="habit-unit"
                  placeholder="VD: ly, trang, phút, km, lần"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Reminder Time */}
            <div className="space-y-1.5">
              <Label htmlFor="habit-reminder">Giờ nhắc nhở hàng ngày (tùy chọn)</Label>
              <Input
                id="habit-reminder"
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
            </div>

            {/* Icon selection */}
            <div className="space-y-1.5">
              <Label>Biểu tượng đại diện</Label>
              <div className="grid grid-cols-4 gap-2">
                {PRESET_ICONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setIcon(item.id)}
                    className={`flex items-center justify-center p-2 rounded-lg border text-xs font-medium transition-all ${
                      icon === item.id
                        ? "border-primary bg-primary/10 text-primary font-semibold ring-2 ring-primary/20"
                        : "border-border hover:bg-muted text-muted-foreground"
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Color selection */}
            <div className="space-y-1.5">
              <Label>Màu chủ đạo</Label>
              <div className="flex flex-wrap items-center gap-2.5">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setColor(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    aria-label={`Chọn màu ${c.label}`}
                    aria-pressed={color === c.hex}
                    title={c.label}
                    className={`h-7 w-7 rounded-full transition-transform ${
                      color === c.hex
                        ? "scale-125 ring-2 ring-offset-2 ring-primary"
                        : "hover:scale-110 opacity-80 hover:opacity-100"
                    }`}
                  />
                ))}
              </div>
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
            <Button type="submit" disabled={loading || !title.trim()}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {habitToEdit ? "Lưu thay đổi" : "Tạo thói quen"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

