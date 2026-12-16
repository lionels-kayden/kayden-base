"use server";

import { createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { requireModuleUnlock } from "@/lib/security/module-lock";
import { uploadBufferToUserDriveFolder } from "./google-drive-service";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB (matches next.config.ts serverActions bodySizeLimit)

const ALLOWED_EXT_MIME_RULES: Array<{ ext: RegExp; mimes: string[] }> = [
  { ext: /\.png$/i, mimes: ["image/png"] },
  { ext: /\.jpe?g$/i, mimes: ["image/jpeg"] },
  { ext: /\.webp$/i, mimes: ["image/webp"] },
  { ext: /\.gif$/i, mimes: ["image/gif"] },
  { ext: /\.pdf$/i, mimes: ["application/pdf"] },
  { ext: /\.(txt|md|markdown)$/i, mimes: ["text/plain", "text/markdown", "application/octet-stream"] },
  { ext: /\.csv$/i, mimes: ["text/csv", "text/plain", "application/vnd.ms-excel"] },
  { ext: /\.json$/i, mimes: ["application/json", "text/plain"] },
  {
    ext: /\.(docx|xlsx)$/i,
    mimes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/zip",
    ],
  },
  { ext: /\.doc$/i, mimes: ["application/msword"] },
  { ext: /\.xls$/i, mimes: ["application/vnd.ms-excel"] },
  { ext: /\.zip$/i, mimes: ["application/zip", "application/x-zip-compressed"] },
];

function isAllowedUploadType(mime: string, fileName: string, buffer: Buffer): boolean {
  const lowerMime = (mime || "").toLowerCase().split(";")[0].trim();
  const lowerName = fileName.toLowerCase();

  const matchingRule = ALLOWED_EXT_MIME_RULES.find((r) => r.ext.test(lowerName));
  if (!matchingRule) return false;
  if (!matchingRule.mimes.includes(lowerMime)) return false;

  // Binary magic-byte verification for common binary formats
  if (/\.png$/i.test(lowerName)) {
    return (
      buffer.byteLength >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (/\.jpe?g$/i.test(lowerName)) {
    return buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (/\.webp$/i.test(lowerName)) {
    return (
      buffer.byteLength >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (/\.gif$/i.test(lowerName)) {
    const hdr = buffer.subarray(0, 6).toString("ascii");
    return hdr === "GIF87a" || hdr === "GIF89a";
  }
  if (/\.pdf$/i.test(lowerName)) {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (/\.(zip|docx|xlsx)$/i.test(lowerName)) {
    return buffer.byteLength >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  if (/\.(doc|xls)$/i.test(lowerName)) {
    return (
      buffer.byteLength >= 4 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0
    );
  }

  // Plain text / markdown / csv / json: reject NUL bytes (binary executable smuggling)
  return !buffer.includes(0x00);
}

export interface DriveUploadResult {
  success: boolean;
  isMock?: boolean;
  driveFileId?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  fileUrl?: string;
  error?: string;
}

export async function uploadWorkspaceFileToDriveAction(
  formData: FormData
): Promise<DriveUploadResult> {
  try {
    const file = formData.get("file");
    const categoryRaw = String(formData.get("folderCategory") || "second_brain_notes");
    const validCategories = [
      "second_brain_notes",
      "encrypted_vault",
      "finance_receipts",
      "project_folder",
    ] as const;
    const folderCategory = (validCategories as readonly string[]).includes(categoryRaw)
      ? (categoryRaw as (typeof validCategories)[number])
      : "second_brain_notes";

    if (!(file instanceof File)) {
      return { success: false, error: "Không tìm thấy tệp hợp lệ để tải lên." };
    }

    if (file.size <= 0) {
      return { success: false, error: "Tệp tải lên đang trống (0 bytes)." };
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return { success: false, error: "Kích thước tệp vượt quá giới hạn tối đa 5MB." };
    }

    const safeName = file.name.replace(/[^\w.\-\s\u00C0-\u1EF9]/g, "_").trim() || "document";
    const mimeType = file.type || "application/octet-stream";

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (!isAllowedUploadType(mimeType, safeName, buffer)) {
      return {
        success: false,
        error:
          "Định dạng hoặc nội dung tệp không hợp lệ (hỗ trợ PDF, ảnh PNG/JPG/WEBP/GIF, Markdown, CSV, JSON, Office, ZIP).",
      };
    }

    if (isLocalDemoMode()) {
      const mockId = `demo_drive_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      return {
        success: true,
        isMock: true,
        driveFileId: mockId,
        fileName: safeName,
        fileType: mimeType,
        fileSize: file.size,
        fileUrl: `https://drive.google.com/file/d/${mockId}/view`,
      };
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    if (folderCategory === "encrypted_vault") {
      const lockError = await requireModuleUnlock(user.id, "vault");
      if (lockError) return { success: false, error: lockError };
    } else if (folderCategory === "finance_receipts") {
      const lockError = await requireModuleUnlock(user.id, "finance");
      if (lockError) return { success: false, error: lockError };
    }

    const uploaded = await uploadBufferToUserDriveFolder({
      userId: user.id,
      folderCategory,
      fileName: safeName,
      mimeType,
      buffer,
    });

    return {
      success: true,
      isMock: uploaded.isMock,
      driveFileId: uploaded.driveFileId,
      fileName: uploaded.fileName,
      fileType: mimeType,
      fileSize: file.size,
      fileUrl: uploaded.webViewLink,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Lỗi tải tệp lên Google Drive.",
    };
  }
}
