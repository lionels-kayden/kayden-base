"use client";

import * as React from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Cloud, ExternalLink, FileText, Trash2 } from "lucide-react";

export interface AttachedDriveFile {
  id: string;
  name: string;
  webViewLink?: string;
  mimeType?: string;
  sizeFormatted?: string;
}

export interface DriveDeleteConfirmationResult {
  deleteFromDrive: boolean;
}

export interface DriveDeleteConfirmModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  entityTypeLabel: "Thẻ công việc" | "Giao dịch tài chính" | "Ghi chú tri thức" | string;
  entityTitle: string;
  attachedFiles: AttachedDriveFile[];
  onConfirm: (result: DriveDeleteConfirmationResult) => Promise<void> | void;
  onCancel?: () => void;
  isDeleting?: boolean;
}

function isSafeExternalUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function DriveDeleteConfirmModal({
  isOpen,
  onOpenChange,
  entityTypeLabel,
  entityTitle,
  attachedFiles,
  onConfirm,
  onCancel,
  isDeleting = false,
}: DriveDeleteConfirmModalProps) {
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const busy = isDeleting || isSubmitting;

  const handleAction = async (deleteFromDrive: boolean) => {
    if (busy) return;
    setIsSubmitting(true);
    try {
      await onConfirm({ deleteFromDrive });
      onOpenChange(false);
    } catch (error) {
      console.error("[DriveDeleteModal] Confirmation action failed:", error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = () => {
    if (busy) return;
    if (onCancel) {
      onCancel();
    }
    onOpenChange(false);
  };

  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          handleCancel();
        } else {
          onOpenChange(true);
        }
      }}
    >
      <AlertDialogContent className="sm:max-w-[540px]">
        <AlertDialogHeader>
          <div className="flex items-center space-x-2 text-destructive mb-1">
            <AlertTriangle className="h-5 w-5" />
            <AlertDialogTitle className="text-xl">
              Xác nhận xóa {entityTypeLabel}
            </AlertDialogTitle>
          </div>
          <AlertDialogDescription className="text-base text-foreground/90 font-medium">
            Bạn đang yêu cầu xóa: <span className="text-primary font-semibold">&ldquo;{entityTitle}&rdquo;</span>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {attachedFiles.length > 0 && (
          <div className="my-2 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-2">
            <div className="flex items-center space-x-2 text-amber-800 dark:text-amber-300 text-sm font-semibold">
              <Cloud className="h-4 w-4" />
              <span>Phát hiện {attachedFiles.length} tệp Google Drive liên kết:</span>
            </div>

            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {attachedFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center justify-between p-2 rounded bg-background/80 border text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <div className="flex items-center space-x-2 truncate">
                    <FileText className="h-4 w-4 shrink-0 text-blue-500" />
                    <span className="truncate font-medium text-foreground">{file.name}</span>
                    {file.sizeFormatted && <span>({file.sizeFormatted})</span>}
                  </div>
                  {isSafeExternalUrl(file.webViewLink) && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-2 inline-flex items-center space-x-1 text-primary hover:underline shrink-0"
                    >
                      <span>Xem</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>

            <p className="text-xs text-muted-foreground pt-1 leading-relaxed">
              Bạn có thể chọn giữ nguyên tệp gốc an toàn trên Google Drive của bạn hoặc chuyển tệp đó vào Thùng rác của Google Drive cùng lúc.
            </p>
          </div>
        )}

        <AlertDialogFooter className="flex-col sm:flex-col gap-2 mt-2">
          {/* Action 3: Xóa toàn bộ (Cả ứng dụng & Chuyển file Google Drive vào Thùng rác) */}
          <Button
            type="button"
            variant="destructive"
            className="w-full justify-center gap-2"
            disabled={busy}
            onClick={() => handleAction(true)}
          >
            <Trash2 className="h-4 w-4" />
            <span>Xóa toàn bộ (Chuyển file trên Google Drive vào Thùng rác)</span>
          </Button>

          {/* Action 2: Chỉ xóa trên ứng dụng (Giữ file Google Drive an toàn) */}
          <Button
            type="button"
            variant="secondary"
            className="w-full justify-center gap-2 border"
            disabled={busy}
            onClick={() => handleAction(false)}
          >
            <Cloud className="h-4 w-4 text-emerald-600" />
            <span>Chỉ xóa trên ứng dụng (Giữ lại file gốc trên Google Drive)</span>
          </Button>

          {/* Action 1: Hủy */}
          <Button
            type="button"
            variant="outline"
            className="w-full justify-center"
            disabled={busy}
            onClick={handleCancel}
          >
            Hủy
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

