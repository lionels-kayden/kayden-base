import "server-only";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { verifySecurityUnlockCookie } from "./unlock-cookie";
import type { Database, Json } from "@/types/database.types";

export interface ServerSecuritySettings {
  user_id: string;
  security_pin_hash: string | null;
  pin_failed_attempts: number;
  pin_locked_until: string | null;
  biometric_enabled: boolean;
  webauthn_credential_id: string | null;
  webauthn_public_key: string | null;
  webauthn_counter: number;
  webauthn_transports: string[] | null;
  webauthn_challenge: string | null;
  webauthn_challenge_expires_at: string | null;
  lock_finance_module: boolean;
  lock_vault_module: boolean;
  auto_lock_timeout_minutes: number;
  telegram_chat_id: string | null;
  telegram_link_token: string | null;
  telegram_link_expires_at: string | null;
  push_subscription: Json | null;
}

const DEFAULT_SETTINGS = (userId: string): ServerSecuritySettings => ({
  user_id: userId,
  security_pin_hash: null,
  pin_failed_attempts: 0,
  pin_locked_until: null,
  biometric_enabled: false,
  webauthn_credential_id: null,
  webauthn_public_key: null,
  webauthn_counter: 0,
  webauthn_transports: null,
  webauthn_challenge: null,
  webauthn_challenge_expires_at: null,
  lock_finance_module: true,
  lock_vault_module: true,
  auto_lock_timeout_minutes: 15,
  telegram_chat_id: null,
  telegram_link_token: null,
  telegram_link_expires_at: null,
  push_subscription: null,
});

function isMissingTableError(error: any): boolean {
  const code = String(error?.code || "");
  const msg = String(error?.message || "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("user_security_settings")
  );
}

/**
 * Fetches server-only security settings from `user_security_settings`.
 * Gracefully falls back to `profiles` if migration 0010 hasn't been applied yet.
 */
export async function getServerSecuritySettings(
  userId: string
): Promise<ServerSecuritySettings> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("user_security_settings")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (!error && data) {
    return data as unknown as ServerSecuritySettings;
  }

  // Fallback read from legacy profiles columns if row/table not yet populated
  const client = error && isMissingTableError(error) ? await createClient() : admin;
  const { data: legacy } = await client
    .from("profiles")
    .select(
      "security_pin_hash, biometric_enabled, webauthn_credential_id, webauthn_public_key, lock_finance_module, lock_vault_module, auto_lock_timeout_minutes, telegram_chat_id, push_subscription"
    )
    .eq("id", userId)
    .maybeSingle();

  const merged: ServerSecuritySettings = {
    ...DEFAULT_SETTINGS(userId),
    ...(legacy
      ? {
          security_pin_hash: legacy.security_pin_hash ?? null,
          biometric_enabled: Boolean(legacy.biometric_enabled),
          webauthn_credential_id: legacy.webauthn_credential_id ?? null,
          webauthn_public_key: legacy.webauthn_public_key ?? null,
          lock_finance_module: legacy.lock_finance_module ?? true,
          lock_vault_module: legacy.lock_vault_module ?? true,
          auto_lock_timeout_minutes: legacy.auto_lock_timeout_minutes ?? 15,
          telegram_chat_id: legacy.telegram_chat_id ?? null,
          push_subscription: legacy.push_subscription ?? null,
        }
      : {}),
  };

  // Auto-seed user_security_settings row when table exists
  if (!error && !data) {
    await admin
      .from("user_security_settings")
      .upsert(
        {
          user_id: userId,
          security_pin_hash: merged.security_pin_hash,
          biometric_enabled: merged.biometric_enabled,
          webauthn_credential_id: merged.webauthn_credential_id,
          webauthn_public_key: merged.webauthn_public_key,
          lock_finance_module: merged.lock_finance_module,
          lock_vault_module: merged.lock_vault_module,
          auto_lock_timeout_minutes: merged.auto_lock_timeout_minutes,
          telegram_chat_id: merged.telegram_chat_id,
          push_subscription: merged.push_subscription,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .select("user_id")
      .maybeSingle();
  }

  return merged;
}

/**
 * Updates `user_security_settings` via service-role admin client.
 */
export async function updateServerSecuritySettings(
  userId: string,
  patch: Partial<Omit<ServerSecuritySettings, "user_id">>
): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient();
  const payload = {
    user_id: userId,
    ...patch,
    updated_at: new Date().toISOString(),
  };

  const { error } = await admin
    .from("user_security_settings")
    .upsert(payload, { onConflict: "user_id" });

  if (!error) {
    return { success: true };
  }

  // Fallback for pre-0010 DB schemas
  if (isMissingTableError(error)) {
    const legacyPatch: Database["public"]["Tables"]["profiles"]["Update"] = {
      updated_at: new Date().toISOString(),
    };
    if ("security_pin_hash" in patch) legacyPatch.security_pin_hash = patch.security_pin_hash;
    if ("biometric_enabled" in patch) legacyPatch.biometric_enabled = patch.biometric_enabled;
    if ("webauthn_credential_id" in patch) legacyPatch.webauthn_credential_id = patch.webauthn_credential_id;
    if ("webauthn_public_key" in patch) legacyPatch.webauthn_public_key = patch.webauthn_public_key;
    if ("lock_finance_module" in patch) legacyPatch.lock_finance_module = patch.lock_finance_module;
    if ("lock_vault_module" in patch) legacyPatch.lock_vault_module = patch.lock_vault_module;
    if ("auto_lock_timeout_minutes" in patch) legacyPatch.auto_lock_timeout_minutes = patch.auto_lock_timeout_minutes;
    if ("telegram_chat_id" in patch) legacyPatch.telegram_chat_id = patch.telegram_chat_id;
    if ("push_subscription" in patch) legacyPatch.push_subscription = patch.push_subscription;

    const supabase = await createClient();
    const { error: legacyErr } = await supabase
      .from("profiles")
      .update(legacyPatch)
      .eq("id", userId);
    if (legacyErr) return { success: false, error: legacyErr.message };
    return { success: true };
  }

  return { success: false, error: error.message };
}

/**
 * Non-throwing check whether `finance` or `vault` is currently locked by 2-layer security.
 */
export async function isModuleLockedForUser(
  userId: string,
  module: "finance" | "vault"
): Promise<boolean> {
  if (isLocalDemoMode()) return false;

  const settings = await getServerSecuritySettings(userId);
  if (!settings.security_pin_hash) return false;

  const lockEnabled =
    module === "finance"
      ? settings.lock_finance_module
      : settings.lock_vault_module;

  if (!lockEnabled) return false;

  const hasValidUnlock = await verifySecurityUnlockCookie(userId);
  return !hasValidUnlock;
}

/**
 * Enforces server-side 2-layer PIN/WebAuthn unlock cookie on Finance and Vault operations.
 * Returns null when access is allowed, or a localized error string when locked.
 */
export async function requireModuleUnlock(
  userId: string,
  module: "finance" | "vault"
): Promise<string | null> {
  const locked = await isModuleLockedForUser(userId, module);
  if (locked) {
    return module === "vault"
      ? "Vui lòng mở khóa Két sắt bằng mã PIN/Sinh trắc học trước khi thao tác."
      : "Vui lòng mở khóa phân hệ Tài chính bằng mã PIN/Sinh trắc học trước khi thao tác.";
  }
  return null;
}
