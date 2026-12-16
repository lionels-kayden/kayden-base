"use server";

import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  SaveVaultItemInput,
  saveVaultItemSchema,
  mergeVaultSecretsForSave,
} from "./schemas";
import {
  VaultItem,
  DecryptedVaultSecret,
} from "@/types/database.types";
import { encryptSecret, decryptSecret } from "@/lib/security/crypto";
import { requireModuleUnlock } from "@/lib/security/module-lock";
import { uuidSchema, formatActionError } from "@/lib/security/validators";
import { google } from "googleapis";

const VAULT_SAFE_COLUMNS =
  "id, user_id, title, category, username_or_identifier, website_url, masked_preview, drive_file_id, file_url, file_name, is_favorite, project_id, last_accessed_at, created_at, updated_at";

function sanitizeVaultRow(row: Record<string, any>): VaultItem {
  return {
    ...(row as VaultItem),
    encrypted_payload: "",
  };
}

export async function getVaultItemsAction(): Promise<{
  success: boolean;
  items?: VaultItem[];
  locked?: boolean;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    return { success: true, items: [] };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "vault");
    if (lockError) {
      return { success: false, locked: true, error: lockError };
    }

    const { data: items, error } = await supabase
      .from("vault_items")
      .select(VAULT_SAFE_COLUMNS)
      .eq("user_id", user.id)
      .order("is_favorite", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      items: (items || []).map((row) => sanitizeVaultRow(row)),
    };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi lấy danh sách két sắt.") };
  }
}

export async function saveVaultItemAction(
  rawInput: SaveVaultItemInput,
  itemId?: string
): Promise<{ success: boolean; item?: VaultItem; error?: string }> {
  try {
    if (itemId) {
      uuidSchema.parse(itemId);
    }
    const validated = saveVaultItemSchema.parse(rawInput);
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "vault");
    if (lockError) {
      return { success: false, error: lockError };
    }

    const vaultAad = `vault_items:${user.id}`;

    // Check existing secret payload when editing so blank fields preserve saved secrets
    let existingSecret: DecryptedVaultSecret = {};
    let existingMaskedPreview: string | null = null;
    let existingCategory: string | null = null;

    if (itemId) {
      const { data: existingRow, error: fetchErr } = await supabase
        .from("vault_items")
        .select("category, encrypted_payload, masked_preview")
        .eq("id", itemId)
        .eq("user_id", user.id)
        .single();

      if (fetchErr || !existingRow) {
        return {
          success: false,
          error: fetchErr?.message || "Mục bảo mật không tồn tại hoặc bạn không có quyền chỉnh sửa.",
        };
      }

      existingCategory = existingRow.category;
      existingMaskedPreview = existingRow.masked_preview;
      try {
        const decryptedExisting = decryptSecret(existingRow.encrypted_payload, vaultAad);
        existingSecret = JSON.parse(decryptedExisting) as DecryptedVaultSecret;
      } catch {
        return {
          success: false,
          error: "Không thể giải mã bí mật hiện có để cập nhật an toàn. Vui lòng kiểm tra khóa mã hóa.",
        };
      }
    }

    // Merge secrets scoped to target category and honoring explicit field clearing
    const secretPayload = mergeVaultSecretsForSave(
      validated.category,
      existingSecret,
      validated,
      validated.clear_secret_fields
    );

    const hasIncomingSecretUpdate = Boolean(
      validated.secret_card_number ||
        validated.secret_id_number ||
        validated.secret_password ||
        validated.secret_private_key ||
        validated.secret_seed_phrase ||
        validated.secret_note ||
        (validated.custom_fields && Object.keys(validated.custom_fields).length > 0)
    );
    const categoryChanged = Boolean(itemId && existingCategory && existingCategory !== validated.category);
    const hasClearedFields = Boolean(validated.clear_secret_fields && validated.clear_secret_fields.length > 0);

    // Calculate smart masked preview without leaking secret suffixes
    let maskedPreview = existingMaskedPreview || "••••••••••••";
    if (!itemId || hasIncomingSecretUpdate || categoryChanged || hasClearedFields || !existingMaskedPreview) {
      if (secretPayload.cardNumber) {
        const cleanNum = secretPayload.cardNumber.replace(/\s+/g, "");
        maskedPreview = `•••• •••• •••• ${cleanNum.slice(-4) || "••••"}`;
      } else if (secretPayload.idNumber) {
        maskedPreview = `CCCD ••••${secretPayload.idNumber.slice(-4)}`;
      } else if (secretPayload.password) {
        maskedPreview = "•••••••••••• (Đã mã hóa AES-256)";
      } else if (secretPayload.privateKey) {
        maskedPreview = "🔑 Private/API Key (Đã mã hóa AES-256)";
      } else if (secretPayload.seedPhrase) {
        maskedPreview = "12/24 Cụm từ khôi phục bí mật (Đã mã hóa AES-256)";
      } else if (secretPayload.secretNote) {
        maskedPreview = "Ghi chú riêng tư (Mã hóa AES-256-GCM)";
      } else if (validated.username_or_identifier) {
        maskedPreview = validated.username_or_identifier;
      } else if (validated.file_name) {
        maskedPreview = validated.file_name;
      } else {
        maskedPreview = "••••••••••••";
      }
    }

    // Encrypt payload server-side using AES-256-GCM + AAD user scoping
    const encryptedPayload = encryptSecret(JSON.stringify(secretPayload), vaultAad);

    if (itemId) {
      // Update existing
      const { data: updated, error } = await supabase
        .from("vault_items")
        .update({
          title: validated.title,
          category: validated.category,
          username_or_identifier: validated.username_or_identifier || null,
          website_url: validated.website_url || null,
          encrypted_payload: encryptedPayload,
          masked_preview: maskedPreview,
          drive_file_id: validated.drive_file_id || null,
          file_url: validated.file_url || null,
          file_name: validated.file_name || null,
          is_favorite: validated.is_favorite,
          project_id: validated.project_id || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemId)
        .eq("user_id", user.id)
        .select(VAULT_SAFE_COLUMNS)
        .single();

      if (error || !updated) {
        return { success: false, error: error?.message || "Không thể cập nhật mục bảo mật." };
      }

      revalidatePath("/vault");
      return { success: true, item: sanitizeVaultRow(updated) };
    } else {
      // Create new
      const { data: created, error } = await supabase
        .from("vault_items")
        .insert({
          user_id: user.id,
          project_id: validated.project_id || null,
          title: validated.title,
          category: validated.category,
          username_or_identifier: validated.username_or_identifier || null,
          website_url: validated.website_url || null,
          encrypted_payload: encryptedPayload,
          masked_preview: maskedPreview,
          drive_file_id: validated.drive_file_id || null,
          file_url: validated.file_url || null,
          file_name: validated.file_name || null,
          is_favorite: validated.is_favorite,
        })
        .select(VAULT_SAFE_COLUMNS)
        .single();

      if (error || !created) {
        return { success: false, error: error?.message || "Không thể lưu mục bảo mật." };
      }

      revalidatePath("/vault");
      return { success: true, item: sanitizeVaultRow(created) };
    }
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi lưu mục bảo mật.") };
  }
}

export async function revealVaultSecretAction(
  itemId: string
): Promise<{ success: boolean; secret?: DecryptedVaultSecret; error?: string }> {
  try {
    // Demo Mock fallback strictly gated to Local Demo Mode
    if (isLocalDemoMode()) {
      if (itemId === "vault-1") {
        return {
          success: true,
          secret: { password: "SuperSecureAdminPassword@2026!" },
        };
      }
      if (itemId === "vault-2") {
        return {
          success: true,
          secret: { cardNumber: "4283 8812 9931 8866", cardExpiry: "12/29", cvv: "888", pin: "123456" },
        };
      }
      if (itemId === "vault-3") {
        return {
          success: true,
          secret: { idNumber: "079201003982", secretNote: "Nơi cấp: Cục Cảnh sát QLHC về TTXH" },
        };
      }
      if (itemId === "vault-4") {
        return {
          success: true,
          secret: { privateKey: "sk-proj-99238472938472938472938472938472" },
        };
      }
      return { success: false, error: "Không tìm thấy bí mật demo cho mục này." };
    }

    uuidSchema.parse(itemId);

    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "vault");
    if (lockError) {
      return {
        success: false,
        error: lockError,
      };
    }

    const { data: item, error } = await supabase
      .from("vault_items")
      .select("encrypted_payload")
      .eq("id", itemId)
      .eq("user_id", user.id)
      .single();

    if (error || !item) {
      return { success: false, error: "Mục bảo mật không tồn tại hoặc bạn không có quyền truy cập." };
    }

    // Decrypt AES-256-GCM ciphertext with AAD user binding
    const decryptedJson = decryptSecret(item.encrypted_payload, `vault_items:${user.id}`);
    const parsedPayload = JSON.parse(decryptedJson) as DecryptedVaultSecret;

    // Log last accessed time asynchronously
    await supabase
      .from("vault_items")
      .update({ last_accessed_at: new Date().toISOString() })
      .eq("id", itemId)
      .eq("user_id", user.id);

    return { success: true, secret: parsedPayload };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi giải mã bí mật.") };
  }
}

export async function deleteVaultItemAction(
  itemId: string,
  deleteFromDrive = false
): Promise<{ success: boolean; error?: string }> {
  try {
    uuidSchema.parse(itemId);

    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Bạn chưa đăng nhập." };
    }

    const lockError = await requireModuleUnlock(user.id, "vault");
    if (lockError) {
      return { success: false, error: lockError };
    }

    // 1. Fetch item to check ownership & Google Drive attachment
    const { data: item } = await supabase
      .from("vault_items")
      .select("drive_file_id")
      .eq("id", itemId)
      .eq("user_id", user.id)
      .single();

    if (!item) {
      return { success: false, error: "Mục bảo mật không tồn tại hoặc bạn không có quyền xóa." };
    }

    // 2. Delete from Supabase FIRST so DB failure never orphans a trashed Drive file
    const { error } = await supabase
      .from("vault_items")
      .delete()
      .eq("id", itemId)
      .eq("user_id", user.id);

    if (error) {
      return { success: false, error: error.message };
    }

    // 3. After DB delete succeeds, trash Google Drive attachment if requested
    if (deleteFromDrive && item.drive_file_id) {
      try {
        const adminSupabase = createAdminClient();
        const { data: tokenRecord } = await adminSupabase
          .from("user_google_tokens")
          .select("encrypted_refresh_token")
          .eq("user_id", user.id)
          .eq("is_valid", true)
          .maybeSingle();

        if (tokenRecord) {
          const refreshToken = decryptSecret(
            tokenRecord.encrypted_refresh_token,
            `user_google_tokens:${user.id}`
          );
          const oauth2Client = new google.auth.OAuth2(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET
          );
          oauth2Client.setCredentials({ refresh_token: refreshToken });

          const drive = google.drive({ version: "v3", auth: oauth2Client });
          await drive.files.update({
            fileId: item.drive_file_id,
            requestBody: { trashed: true },
          });
        }
      } catch (driveErr) {
        console.warn("[VaultActions] Could not delete file from Google Drive:", driveErr);
      }
    }

    revalidatePath("/vault");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: formatActionError(err, "Lỗi xóa mục bảo mật.") };
  }
}

