"use client";

import { useState } from "react";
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
import { NotebookWithNotesCount, NoteWithDetails } from "@/types/database.types";
import { Globe, Sparkles, Loader2, Link2, Bookmark } from "lucide-react";
import { toast } from "sonner";

export interface ClipUrlOptions {
  mode: "quick" | "ai";
  customTitle?: string;
  customTags?: string[];
}

interface WebClipperModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notebooks: NotebookWithNotesCount[];
  onClipUrl: (
    url: string,
    rawContent?: string,
    notebookId?: string,
    options?: ClipUrlOptions
  ) => Promise<NoteWithDetails | null>;
}

export function WebClipperModal({
  open,
  onOpenChange,
  notebooks,
  onClipUrl,
}: WebClipperModalProps) {
  const [mode, setMode] = useState<"quick" | "ai">("quick");
  const [url, setUrl] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customTagsInput, setCustomTagsInput] = useState("");
  const [rawContent, setRawContent] = useState("");
  const [targetNotebookId, setTargetNotebookId] = useState("");
  const [isClipping, setIsClipping] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;

    let formattedUrl = url.trim();
    if (!/^https?:\/\//i.test(formattedUrl)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    const parsedCustomTags = Array.from(
      new Set(
        customTagsInput
          .split(/[\s,;]+/)
          .map((t) => t.trim().replace(/^#/, "").toLowerCase())
          .filter(Boolean)
      )
    );

    setIsClipping(true);
    try {
      const clippedNote = await onClipUrl(
        formattedUrl,
        rawContent.trim() || undefined,
        targetNotebookId || undefined,
        {
          mode,
          customTitle: customTitle.trim() || undefined,
          customTags: parsedCustomTags.length > 0 ? parsedCustomTags : undefined,
        }
      );

      if (clippedNote) {
        toast.success(
          mode === "quick"
            ? "Đã lưu liên kết nhanh vào Second Brain (0 AI)!"
            : "Đã trích xuất và tóm tắt bài viết bằng AI!"
        );
        setUrl("");
        setCustomTitle("");
        setCustomTagsInput("");
        setRawContent("");
        onOpenChange(false);
      }
    } catch {
      toast.error("Không thể lưu nội dung từ URL này.");
    } finally {
      setIsClipping(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <div className="flex items-center space-x-2">
              <div className="h-8 w-8 rounded-lg bg-teal-500/10 text-teal-600 flex items-center justify-center">
                <Globe className="h-4 w-4" />
              </div>
              <DialogTitle>Web Clipper & Read-It-Later</DialogTitle>
            </div>
            <DialogDescription>
              Lưu nhanh URL + ghi chú (miễn phí 0 AI) hoặc dùng AI tự động tóm tắt 5 điểm cốt lõi.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3.5 py-4 text-xs">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted/70 border">
              <button
                type="button"
                onClick={() => setMode("quick")}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-medium transition-all ${
                  mode === "quick"
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Bookmark className="h-3.5 w-3.5 text-teal-500" />
                <span>Lưu nhanh (0 AI)</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("ai")}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md font-medium transition-all ${
                  mode === "ai"
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span>Chắt lọc bằng AI</span>
              </button>
            </div>

            {/* URL Input */}
            <div className="space-y-1.5">
              <Label htmlFor="clipper-url" className="text-xs">
                Đường dẫn bài viết (URL) <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Link2 className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  id="clipper-url"
                  placeholder="https://example.com/bai-viet-hay..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="pl-8 text-xs"
                  required
                />
              </div>
            </div>

            {/* Custom Title (Quick mode) */}
            {mode === "quick" && (
              <div className="space-y-1.5">
                <Label htmlFor="clipper-title" className="text-xs">
                  Tiêu đề bài viết (Tùy chọn)
                </Label>
                <Input
                  id="clipper-title"
                  placeholder="Bỏ trống để lấy tự động từ URL..."
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  className="text-xs"
                />
              </div>
            )}

            {/* Target Notebook */}
            <div className="space-y-1.5">
              <Label className="text-xs">Lưu vào Sổ tay (Tùy chọn)</Label>
              <Select
                value={targetNotebookId || "none"}
                onValueChange={(val) => setTargetNotebookId(val === "none" ? "" : val)}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Chọn sổ tay lưu trữ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">-- Không phân loại sổ tay --</SelectItem>
                  {notebooks.map((nb) => (
                    <SelectItem key={nb.id} value={nb.id}>
                      {nb.icon} {nb.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Optional Custom Tags */}
            <div className="space-y-1.5">
              <Label htmlFor="clipper-tags" className="text-xs">
                Thẻ phân loại bổ sung (#Tags - tùy chọn)
              </Label>
              <Input
                id="clipper-tags"
                placeholder="VD: #ai-research, kien-thuc, doc-sau"
                value={customTagsInput}
                onChange={(e) => setCustomTagsInput(e.target.value)}
                className="text-xs"
              />
            </div>

            {/* Optional Raw Content */}
            <div className="space-y-1.5">
              <Label htmlFor="clipper-raw" className="text-xs">
                {mode === "quick"
                  ? "Trích đoạn / Ghi chú cá nhân (Tùy chọn)"
                  : "Đoạn trích nội dung bổ sung (nếu trang yêu cầu đăng nhập)"}
              </Label>
              <Textarea
                id="clipper-raw"
                placeholder={
                  mode === "quick"
                    ? "Dán đoạn trích hay hoặc suy nghĩ của bạn về bài viết này..."
                    : "Dán đoạn văn bản bạn muốn AI chắt lọc cùng URL..."
                }
                rows={3}
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="rounded-lg border bg-teal-500/5 border-teal-500/20 p-2.5 flex items-start space-x-2 text-teal-700 dark:text-teal-400">
              {mode === "quick" ? (
                <Bookmark className="h-4 w-4 shrink-0 mt-0.5 text-teal-500" />
              ) : (
                <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-teal-500" />
              )}
              <p className="text-[11px] leading-relaxed">
                {mode === "quick"
                  ? "Chế độ Lưu nhanh tạo ghi chú #web-clip trực tiếp trên máy & database, hoàn toàn không gọi model AI."
                  : "AI sẽ đọc URL, rút ra 5 điểm cốt lõi & gắn #tag tự động (chỉ gọi API khi bạn bấm nút này)."}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isClipping}
            >
              Hủy
            </Button>
            <Button type="submit" size="sm" disabled={isClipping || !url.trim()}>
              {isClipping ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  <span>{mode === "quick" ? "Đang lưu..." : "Đang phân tích & tóm tắt..."}</span>
                </>
              ) : mode === "quick" ? (
                <>
                  <Bookmark className="mr-1.5 h-3.5 w-3.5" />
                  <span>Lưu nhanh (0 AI)</span>
                </>
              ) : (
                <>
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  <span>Chắt lọc bằng AI</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
