"use server";

import * as crypto from "crypto";
import { promisify } from "util";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { createClient } from "@/lib/supabase/server";
import { encryptSecret, decryptSecret, getPinPepper } from "@/lib/security/crypto";
import {
  issueSecurityUnlockCookie,
  verifySecurityUnlockCookie,
  clearSecurityUnlockCookie,
} from "@/lib/security/unlock-cookie";
import {
  getServerSecuritySettings,
  updateServerSecuritySettings,
} from "@/lib/security/module-lock";
import { checkRateLimit } from "@/lib/security/validators";
import { isLocalDemoMode } from "@/lib/demo-mode";

const pbkdf2Async = promisify(crypto.pbkdf2);
import {
  loginSchema,
  registerSchema,
  profileUpdateSchema,
  changePasswordSchema,
  securitySettingsSchema,
  notificationSettingsSchema,
  aiKeySetupSchema,
  LoginFormData,
  RegisterFormData,
  ProfileUpdateFormData,
  ChangePasswordFormData,
  SecuritySettingsFormData,
  NotificationSettingsFormData,
} from "./schemas";
import { CurrencyCode, NotificationChannel } from "@/types/database.types";

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;
const PIN_V2_ITERATIONS = 600_000;
const PIN_V1_ITERATIONS = 100_000;

async function resolveWebAuthnContext(): Promise<{ rpID: string; expectedOrigins: string[] }> {
  const origins = new Set<string>();
  let primaryRpId = "localhost";

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      origins.add(parsed.origin);
      primaryRpId = parsed.hostname;
    } catch {
      // ignore invalid URL
    }
  }

  try {
    const hdrs = await headers();
    const hostHeader = hdrs.get("x-forwarded-host") || hdrs.get("host");
    const protoHeader = hdrs.get("x-forwarded-proto") || (process.env.NODE_ENV === "production" ? "https" : "http");
    if (hostHeader) {
      const hostname = hostHeader.split(":")[0].toLowerCase();
      // Only trust dynamic host when APP_URL is unset or host is local dev/matches APP_URL
      if (
        !appUrl ||
        hostname === primaryRpId ||
        hostname === "localhost" ||
        hostname === "127.0.0.1"
      ) {
        origins.add(`${protoHeader}://${hostHeader}`);
        if (!appUrl || hostname === "localhost" || hostname === "127.0.0.1") {
          primaryRpId = hostname;
        }
      }
    }
  } catch {
    // ignore outside request context
  }

  if (origins.size === 0) {
    origins.add("http://localhost:3000");
  }

  return {
    rpID: primaryRpId,
    expectedOrigins: Array.from(origins),
  };
}

/**
 * Signs in a user using Email and Password.
 */
export async function loginWithEmailAction(data: LoginFormData) {
  const parsed = loginSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Thông tin đăng nhập không hợp lệ.",
    };
  }

  const supabase = await createClient();

  const { data: authData, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return {
      success: false,
      error:
        error.message === "Invalid login credentials"
          ? "Email hoặc mật khẩu không chính xác."
          : error.message,
    };
  }

  await clearSecurityUnlockCookie();
  revalidatePath("/", "layout");
  return { success: true, user: authData.user };
}

/**
 * Registers a new user with Email and Password.
 */
export async function registerWithEmailAction(data: RegisterFormData) {
  if (process.env.NEXT_PUBLIC_ALLOW_SIGNUP === "false") {
    return {
      success: false,
      error: "Chức năng đăng ký tài khoản mới đang tạm đóng bởi quản trị viên.",
    };
  }

  const parsed = registerSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Thông tin đăng ký không hợp lệ.",
    };
  }

  const supabase = await createClient();

  const { data: authData, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
      },
    },
  });

  if (error) {
    return {
      success: false,
      error: error.message.includes("already registered")
        ? "Email này đã được đăng ký tài khoản."
        : error.message,
    };
  }

  revalidatePath("/", "layout");
  return {
    success: true,
    user: authData.user,
    needsEmailConfirmation: !authData.session,
  };
}

/**
 * Signs out the currently authenticated user and clears 2-layer unlock session.
 */
export async function signOutAction() {
  await clearSecurityUnlockCookie();
  if (isLocalDemoMode()) {
    return { success: true };
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  return { success: true };
}

/**
 * Clears the server-side HttpOnly 2-layer unlock cookie on manual/auto lock.
 */
export async function lockSecuritySessionAction() {
  await clearSecurityUnlockCookie();
  return { success: true };
}

/**
 * Slides the server-side HttpOnly 2-layer unlock cookie while the user remains active,
 * strictly requiring an already-valid unlock cookie (never minting one when expired/locked).
 */
export async function refreshSecurityUnlockCookieAction(): Promise<{
  success: boolean;
  refreshed: boolean;
}> {
  if (isLocalDemoMode()) {
    return { success: true, refreshed: true };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { success: false, refreshed: false };
    }

    const hasValidUnlock = await verifySecurityUnlockCookie(user.id);
    if (!hasValidUnlock) {
      return { success: false, refreshed: false };
    }

    const sec = await getServerSecuritySettings(user.id);
    await issueSecurityUnlockCookie(user.id, sec.auto_lock_timeout_minutes || 15);
    return { success: true, refreshed: true };
  } catch {
    return { success: false, refreshed: false };
  }
}

/**
 * Returns non-secret security status flags for UI hydration (never returns hashes or WebAuthn credential IDs).
 */
export async function getSecurityStatusAction(): Promise<{
  authenticated: boolean;
  hasPin: boolean;
  biometricEnabled: boolean;
  lockFinanceModule: boolean;
  lockVaultModule: boolean;
  autoLockTimeoutMinutes: number;
  serverUnlocked: boolean;
  hasTelegramLinked: boolean;
  telegramChatIdMasked: string | null;
}> {
  if (isLocalDemoMode()) {
    return {
      authenticated: true,
      hasPin: true,
      biometricEnabled: false,
      lockFinanceModule: true,
      lockVaultModule: true,
      autoLockTimeoutMinutes: 15,
      serverUnlocked: await verifySecurityUnlockCookie("demo-user-id"),
      hasTelegramLinked: false,
      telegramChatIdMasked: null,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      authenticated: false,
      hasPin: false,
      biometricEnabled: false,
      lockFinanceModule: true,
      lockVaultModule: true,
      autoLockTimeoutMinutes: 15,
      serverUnlocked: false,
      hasTelegramLinked: false,
      telegramChatIdMasked: null,
    };
  }

  const sec = await getServerSecuritySettings(user.id);
  const serverUnlocked = await verifySecurityUnlockCookie(user.id);
  const rawChat = sec.telegram_chat_id;
  const maskedChat =
    rawChat && rawChat.length > 4
      ? `••••${rawChat.slice(-4)}`
      : rawChat
        ? "Đã liên kết"
        : null;

  return {
    authenticated: true,
    hasPin: Boolean(sec.security_pin_hash),
    biometricEnabled: Boolean(sec.biometric_enabled && sec.webauthn_credential_id),
    lockFinanceModule: sec.lock_finance_module,
    lockVaultModule: sec.lock_vault_module,
    autoLockTimeoutMinutes: sec.auto_lock_timeout_minutes || 15,
    serverUnlocked,
    hasTelegramLinked: Boolean(rawChat),
    telegramChatIdMasked: maskedChat,
  };
}

/**
 * Hashes a 6-digit PIN asynchronously using v2 PBKDF2-SHA256 (600k iterations + server pepper + 16B salt).
 */
async function hashPinV2(pin: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const pepperedPin = crypto.createHmac("sha256", getPinPepper()).update(pin).digest();
  const derivedKey = await pbkdf2Async(pepperedPin, salt, PIN_V2_ITERATIONS, 32, "sha256");
  return `v2:${salt.toString("hex")}:${derivedKey.toString("hex")}`;
}

async function verifyStoredPinHash(
  pin: string,
  storedComposite: string
): Promise<{ valid: boolean; isLegacy: boolean }> {
  const parts = storedComposite.split(":");

  if (parts.length === 3 && parts[0] === "v2") {
    const [, storedSalt, storedHash] = parts;
    if (!storedSalt || !storedHash || !/^[0-9a-fA-F]+$/.test(storedSalt)) {
      return { valid: false, isLegacy: false };
    }
    try {
      const pepperedPin = crypto.createHmac("sha256", getPinPepper()).update(pin).digest();
      const testHash = (
        await pbkdf2Async(pepperedPin, Buffer.from(storedSalt, "hex"), PIN_V2_ITERATIONS, 32, "sha256")
      ).toString("hex");
      const testBuf = Buffer.from(testHash, "utf8");
      const storedBuf = Buffer.from(storedHash, "utf8");
      return {
        valid: testBuf.length === storedBuf.length && crypto.timingSafeEqual(testBuf, storedBuf),
        isLegacy: false,
      };
    } catch {
      return { valid: false, isLegacy: false };
    }
  }

  if (parts.length === 2) {
    const [storedSalt, storedHash] = parts;
    if (!storedSalt || !storedHash || !/^[0-9a-fA-F]+$/.test(storedSalt)) {
      return { valid: false, isLegacy: true };
    }
    try {
      const testHash = (
        await pbkdf2Async(pin, Buffer.from(storedSalt, "hex"), PIN_V1_ITERATIONS, 32, "sha256")
      ).toString("hex");
      const testBuf = Buffer.from(testHash, "utf8");
      const storedBuf = Buffer.from(storedHash, "utf8");
      return {
        valid: testBuf.length === storedBuf.length && crypto.timingSafeEqual(testBuf, storedBuf),
        isLegacy: true,
      };
    } catch {
      return { valid: false, isLegacy: true };
    }
  }

  return { valid: false, isLegacy: false };
}

function getLockRemainingMinutes(lockedUntilIso: string | null): number {
  if (!lockedUntilIso) return 0;
  const ms = Date.parse(lockedUntilIso) - Date.now();
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
}

/**
 * Sets or changes the 6-digit security PIN for sensitive modules (/finance, /vault).
 */
export async function setupSecurityPinAction(pin: string, currentPin?: string) {
  if (!/^\d{6}$/.test(pin)) {
    return { success: false, error: "Mã PIN phải đúng 6 chữ số (0-9)." };
  }

  if (isLocalDemoMode()) {
    await issueSecurityUnlockCookie("demo-user-id", 60);
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Bạn chưa đăng nhập." };
  }

  const rl = checkRateLimit(`pin:verify:${user.id}`, 5, 60_000);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Quá nhiều lần thử PIN. Vui lòng đợi ${rl.retryAfterSeconds} giây.`,
    };
  }

  const sec = await getServerSecuritySettings(user.id);
  const lockMinutes = getLockRemainingMinutes(sec.pin_locked_until);
  if (lockMinutes > 0) {
    return {
      success: false,
      error: `Nhập sai PIN quá nhiều lần. Vui lòng thử lại sau ${lockMinutes} phút hoặc đặt lại bằng mật khẩu tài khoản.`,
    };
  }

  if (sec.security_pin_hash) {
    if (!currentPin || !/^\d{6}$/.test(currentPin)) {
      return { success: false, error: "Vui lòng nhập mã PIN hiện tại để đổi mã mới." };
    }
    const checked = await verifyStoredPinHash(currentPin, sec.security_pin_hash);
    if (!checked.valid) {
      const nextAttempts = (sec.pin_failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MAX_PIN_ATTEMPTS;
      await updateServerSecuritySettings(user.id, {
        pin_failed_attempts: nextAttempts,
        pin_locked_until: shouldLock
          ? new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000).toISOString()
          : null,
      });
      return {
        success: false,
        error: shouldLock
          ? `Sai PIN ${MAX_PIN_ATTEMPTS} lần. Tạm khóa ${PIN_LOCK_MINUTES} phút.`
          : `Mã PIN hiện tại không chính xác (còn ${MAX_PIN_ATTEMPTS - nextAttempts} lần thử).`,
      };
    }
  }

  const newPinHash = await hashPinV2(pin);
  const res = await updateServerSecuritySettings(user.id, {
    security_pin_hash: newPinHash,
    pin_failed_attempts: 0,
    pin_locked_until: null,
  });

  if (!res.success) {
    return { success: false, error: res.error || "Không thể lưu mã PIN." };
  }

  await issueSecurityUnlockCookie(user.id, sec.auto_lock_timeout_minutes || 15);
  revalidatePath("/settings");
  return { success: true };
}

/**
 * Verifies a 6-digit security PIN against the user's stored hash with brute-force lockout protection.
 */
export async function verifySecurityPinAction(pin: string) {
  if (!/^\d{6}$/.test(pin)) {
    return { success: false, error: "Mã PIN phải gồm đúng 6 chữ số." };
  }

  // Demo Mode PIN shortcut (STRICTLY gated to Local Demo Mode)
  if (isLocalDemoMode()) {
    if (pin === "123456") {
      await issueSecurityUnlockCookie("demo-user-id", 60);
      return { success: true };
    }
    return { success: false, error: "Mã PIN chưa chính xác." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Phiên đăng nhập đã hết hạn." };
  }

  const rl = checkRateLimit(`pin:verify:${user.id}`, 5, 60_000);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Quá nhiều lần thử PIN. Vui lòng đợi ${rl.retryAfterSeconds} giây.`,
    };
  }

  const sec = await getServerSecuritySettings(user.id);

  if (!sec.security_pin_hash) {
    return { success: true, isUnconfigured: true };
  }

  const lockMinutes = getLockRemainingMinutes(sec.pin_locked_until);
  if (lockMinutes > 0) {
    return {
      success: false,
      error: `Nhập sai PIN quá nhiều lần. Vui lòng thử lại sau ${lockMinutes} phút hoặc dùng "Quên PIN".`,
    };
  }

  const checked = await verifyStoredPinHash(pin, sec.security_pin_hash);
  if (checked.valid) {
    // Transparently upgrade legacy 100k hash to v2 600k+pepper & reset failed counters
    await updateServerSecuritySettings(user.id, {
      ...(checked.isLegacy ? { security_pin_hash: await hashPinV2(pin) } : {}),
      pin_failed_attempts: 0,
      pin_locked_until: null,
    });
    await issueSecurityUnlockCookie(user.id, sec.auto_lock_timeout_minutes || 15);
    return { success: true };
  }

  const nextAttempts = (sec.pin_failed_attempts || 0) + 1;
  const shouldLock = nextAttempts >= MAX_PIN_ATTEMPTS;
  await updateServerSecuritySettings(user.id, {
    pin_failed_attempts: nextAttempts,
    pin_locked_until: shouldLock
      ? new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000).toISOString()
      : null,
  });

  return {
    success: false,
    error: shouldLock
      ? `Bạn đã nhập sai PIN ${MAX_PIN_ATTEMPTS} lần. Tạm khóa ${PIN_LOCK_MINUTES} phút để bảo vệ dữ liệu.`
      : `Mã PIN không đúng (còn ${MAX_PIN_ATTEMPTS - nextAttempts} lần thử).`,
  };
}

/**
 * Recovers/resets forgotten 6-digit PIN after verifying the user's Supabase account password.
 */
export async function resetSecurityPinWithPasswordAction(
  accountPassword: string,
  newPin: string
): Promise<{ success: boolean; error?: string }> {
  if (!/^\d{6}$/.test(newPin)) {
    return { success: false, error: "Mã PIN mới phải gồm đúng 6 chữ số (0-9)." };
  }

  if (isLocalDemoMode()) {
    await issueSecurityUnlockCookie("demo-user-id", 60);
    return { success: true };
  }

  if (!accountPassword || accountPassword.length < 6) {
    return { success: false, error: "Vui lòng nhập mật khẩu tài khoản để xác minh." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return { success: false, error: "Phiên đăng nhập không hợp lệ." };
  }

  const rl = checkRateLimit(`pin:verify:${user.id}`, 5, 60_000);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Quá nhiều lần thử đặt lại PIN. Vui lòng đợi ${rl.retryAfterSeconds} giây.`,
    };
  }

  // Re-authenticate password against Supabase Auth
  const { error: authErr } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: accountPassword,
  });

  if (authErr) {
    return { success: false, error: "Mật khẩu tài khoản không chính xác." };
  }

  const sec = await getServerSecuritySettings(user.id);
  const res = await updateServerSecuritySettings(user.id, {
    security_pin_hash: await hashPinV2(newPin),
    pin_failed_attempts: 0,
    pin_locked_until: null,
  });

  if (!res.success) {
    return { success: false, error: res.error || "Không thể đặt lại mã PIN." };
  }

  await issueSecurityUnlockCookie(user.id, sec.auto_lock_timeout_minutes || 15);
  revalidatePath("/settings");
  return { success: true };
}

/**
 * Step 1 (WebAuthn Registration): Generates single-use server challenge options.
 */
export async function generateWebAuthnRegistrationOptionsAction() {
  const { rpID } = await resolveWebAuthnContext();

  if (isLocalDemoMode()) {
    const options = await generateRegistrationOptions({
      rpName: "Kayden Base",
      rpID,
      userName: "user@workspace.local",
      userDisplayName: "Người dùng",
      attestationType: "none",
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "preferred",
        residentKey: "preferred",
      },
    });
    return { success: true, options };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const sec = await getServerSecuritySettings(user.id);
  if (sec.security_pin_hash) {
    const hasUnlock = await verifySecurityUnlockCookie(user.id);
    if (!hasUnlock) {
      return {
        success: false,
        error: "Vui lòng mở khóa mã PIN trước khi đăng ký khóa sinh trắc học.",
      };
    }
  }

  const options = await generateRegistrationOptions({
    rpName: "Kayden Base",
    rpID,
    userName: user.email || user.id,
    userDisplayName: user.user_metadata?.full_name || user.email || "Kayden Base User",
    attestationType: "none",
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "preferred",
      residentKey: "preferred",
    },
  });

  const saveChallenge = await updateServerSecuritySettings(user.id, {
    webauthn_challenge: options.challenge,
    webauthn_challenge_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });

  if (!saveChallenge.success) {
    return {
      success: false,
      error: saveChallenge.error || "Không thể khởi tạo phiên đăng ký sinh trắc học.",
    };
  }

  return { success: true, options };
}

/**
 * Step 2 (WebAuthn Registration): Verifies attestation response cryptographically and stores public key.
 */
export async function verifyWebAuthnRegistrationAction(
  response: RegistrationResponseJSON
) {
  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const sec = await getServerSecuritySettings(user.id);
  if (sec.security_pin_hash) {
    const hasUnlock = await verifySecurityUnlockCookie(user.id);
    if (!hasUnlock) {
      return { success: false, error: "Cần mở khóa PIN trước khi lưu khóa sinh trắc học." };
    }
  }

  if (
    !sec.webauthn_challenge ||
    !sec.webauthn_challenge_expires_at ||
    Date.now() > Date.parse(sec.webauthn_challenge_expires_at)
  ) {
    return { success: false, error: "Phiên đăng ký sinh trắc học đã hết hạn. Vui lòng thử lại." };
  }

  const { rpID, expectedOrigins } = await resolveWebAuthnContext();

  try {
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: sec.webauthn_challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return { success: false, error: "Xác thực đăng ký sinh trắc học thất bại." };
    }

    const { credential } = verification.registrationInfo;
    const publicKeyB64 = Buffer.from(credential.publicKey).toString("base64url");

    const saveRes = await updateServerSecuritySettings(user.id, {
      webauthn_credential_id: credential.id,
      webauthn_public_key: publicKeyB64,
      webauthn_counter: credential.counter,
      webauthn_transports: (credential.transports || []) as string[],
      webauthn_challenge: null,
      webauthn_challenge_expires_at: null,
      biometric_enabled: true,
    });

    if (!saveRes.success) {
      return { success: false, error: saveRes.error || "Lưu khóa sinh trắc học thất bại." };
    }

    revalidatePath("/settings");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Đăng ký sinh trắc học không hợp lệ.",
    };
  }
}

/**
 * Step 1 (WebAuthn Unlock): Generates a fresh one-time cryptographic challenge.
 */
export async function generateWebAuthnAuthOptionsAction() {
  const { rpID } = await resolveWebAuthnContext();

  if (isLocalDemoMode()) {
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "preferred",
    });
    return { success: true, options };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const sec = await getServerSecuritySettings(user.id);
  if (!sec.biometric_enabled || !sec.webauthn_credential_id || !sec.webauthn_public_key) {
    return { success: false, error: "Chưa đăng ký khóa sinh trắc học cho tài khoản này." };
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "preferred",
    allowCredentials: [
      {
        id: sec.webauthn_credential_id,
        transports: (sec.webauthn_transports || undefined) as any,
      },
    ],
  });

  const saveChallenge = await updateServerSecuritySettings(user.id, {
    webauthn_challenge: options.challenge,
    webauthn_challenge_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });

  if (!saveChallenge.success) {
    return {
      success: false,
      error: saveChallenge.error || "Không thể khởi tạo phiên đăng ký sinh trắc học.",
    };
  }

  return { success: true, options };
}

/**
 * Step 2 (WebAuthn Unlock): Verifies cryptographic signature, origin, RP ID, challenge & counter.
 */
export async function verifyWebAuthnAuthAction(response: AuthenticationResponseJSON) {
  if (isLocalDemoMode()) {
    await issueSecurityUnlockCookie("demo-user-id", 60);
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const sec = await getServerSecuritySettings(user.id);
  if (!sec.biometric_enabled || !sec.webauthn_credential_id || !sec.webauthn_public_key) {
    return { success: false, error: "Khóa sinh trắc học chưa được cấu hình." };
  }

  if (
    !sec.webauthn_challenge ||
    !sec.webauthn_challenge_expires_at ||
    Date.now() > Date.parse(sec.webauthn_challenge_expires_at)
  ) {
    return { success: false, error: "Thử thách sinh trắc học đã hết hạn. Vui lòng thử lại." };
  }

  const { rpID, expectedOrigins } = await resolveWebAuthnContext();

  try {
    const publicKeyBytes = new Uint8Array(Buffer.from(sec.webauthn_public_key, "base64url"));
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: sec.webauthn_challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: sec.webauthn_credential_id,
        publicKey: publicKeyBytes,
        counter: Number(sec.webauthn_counter || 0),
        transports: (sec.webauthn_transports || undefined) as any,
      },
      requireUserVerification: false,
    });

    if (!verification.verified) {
      await updateServerSecuritySettings(user.id, {
        webauthn_challenge: null,
        webauthn_challenge_expires_at: null,
      });
      return { success: false, error: "Chữ ký sinh trắc học không hợp lệ." };
    }

    await updateServerSecuritySettings(user.id, {
      webauthn_counter: verification.authenticationInfo.newCounter,
      webauthn_challenge: null,
      webauthn_challenge_expires_at: null,
      pin_failed_attempts: 0,
      pin_locked_until: null,
    });

    await issueSecurityUnlockCookie(user.id, sec.auto_lock_timeout_minutes || 15);
    return { success: true };
  } catch (err: unknown) {
    await updateServerSecuritySettings(user.id, {
      webauthn_challenge: null,
      webauthn_challenge_expires_at: null,
    }).catch(() => {});
    return {
      success: false,
      error: err instanceof Error ? err.message : "Xác thực sinh trắc học không hợp lệ.",
    };
  }
}

/**
 * Saves a BYOK AI API key (OpenAI, Anthropic, or Google) encrypted with AES-256-GCM.
 */
export async function saveUserAIKeyAction(
  provider: "openai" | "anthropic" | "google",
  apiKey: string
) {
  const parsed = aiKeySetupSchema.safeParse({ provider, apiKey });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Khóa API không hợp lệ hoặc quá ngắn.",
    };
  }

  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  try {
    const encrypted = encryptSecret(parsed.data.apiKey, `user_ai_keys:${user.id}`);

    const { error } = await supabase.from("user_ai_keys").upsert(
      {
        user_id: user.id,
        provider: parsed.data.provider,
        encrypted_api_key: encrypted,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "user_id,provider",
      }
    );

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/settings");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Mã hóa khóa API thất bại.",
    };
  }
}

/**
 * Deletes or disables a BYOK AI API Key.
 */
export async function deleteUserAIKeyAction(
  provider: "openai" | "anthropic" | "google"
) {
  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const { error } = await supabase
    .from("user_ai_keys")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", provider);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/settings");
  return { success: true };
}

/**
 * Retrieves the summary list of configured BYOK AI Keys with masked secrets.
 */
export async function getUserAIKeysSummaryAction() {
  if (isLocalDemoMode()) {
    return [];
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const { data: keys, error } = await supabase
    .from("user_ai_keys")
    .select("provider, encrypted_api_key, is_active, updated_at")
    .eq("user_id", user.id);

  if (error || !keys) return [];

  return keys.map((k) => {
    let masked = "••••••••••••••••";
    try {
      const decrypted = decryptSecret(k.encrypted_api_key, `user_ai_keys:${user.id}`);
      if (decrypted.length > 8) {
        masked = `${decrypted.slice(0, 4)}...${decrypted.slice(-4)}`;
      }
    } catch {
      masked = "••••••••(mã hóa)";
    }

    return {
      provider: k.provider as "openai" | "anthropic" | "google",
      maskedKey: masked,
      isActive: k.is_active,
      updatedAt: k.updated_at,
    };
  });
}

/**
 * Updates basic user profile settings (name, default currency, timezone).
 */
export async function updateProfileAction(data: ProfileUpdateFormData) {
  const parsed = profileUpdateSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Dữ liệu hồ sơ không hợp lệ.",
    };
  }

  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const updatePayload: {
    full_name: string;
    default_currency: CurrencyCode;
    timezone: string;
    updated_at: string;
    avatar_url?: string | null;
  } = {
    full_name: parsed.data.fullName,
    default_currency: parsed.data.defaultCurrency as CurrencyCode,
    timezone: parsed.data.timezone,
    updated_at: new Date().toISOString(),
  };

  if (parsed.data.avatarUrl !== undefined) {
    updatePayload.avatar_url = parsed.data.avatarUrl || null;
  }

  const { error } = await supabase
    .from("profiles")
    .update(updatePayload)
    .eq("id", user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { success: true };
}

/**
 * Changes the authenticated user's password after verifying their current password.
 */
export async function changePasswordAction(data: ChangePasswordFormData) {
  const parsed = changePasswordSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Thông tin đổi mật khẩu không hợp lệ.",
    };
  }

  if (isLocalDemoMode()) {
    return { success: true, demo: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return { success: false, error: "Bạn chưa đăng nhập." };
  }

  const rl = checkRateLimit(`password:change:${user.id}`, 5, 15 * 60_000);
  if (!rl.allowed) {
    return {
      success: false,
      error: `Quá nhiều lần thử đổi mật khẩu. Vui lòng đợi ${rl.retryAfterSeconds} giây.`,
    };
  }

  const { error: verifyErr } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: parsed.data.currentPassword,
  });

  if (verifyErr) {
    return {
      success: false,
      error:
        "Mật khẩu hiện tại không đúng (nếu bạn đăng nhập bằng Google và chưa tạo mật khẩu riêng, hãy dùng chức năng Quên mật khẩu).",
    };
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (updateErr) {
    return { success: false, error: updateErr.message };
  }

  await clearSecurityUnlockCookie();
  revalidatePath("/settings");
  return { success: true };
}

/**
 * Updates 2-Layer Security Lock settings (Finance/Vault toggles, auto-lock timeout).
 * Requires verified 2-layer unlock session when weakening active lock protection.
 */
export async function updateSecuritySettingsAction(
  data: SecuritySettingsFormData
) {
  const parsed = securitySettingsSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Cài đặt bảo mật không hợp lệ.",
    };
  }

  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const currentSec = await getServerSecuritySettings(user.id);

  if (currentSec.security_pin_hash) {
    const isWeakening =
      (currentSec.lock_finance_module && !parsed.data.lockFinanceModule) ||
      (currentSec.lock_vault_module && !parsed.data.lockVaultModule) ||
      parsed.data.autoLockTimeoutMinutes > (currentSec.auto_lock_timeout_minutes || 15);

    if (isWeakening) {
      const hasUnlock = await verifySecurityUnlockCookie(user.id);
      if (!hasUnlock) {
        return {
          success: false,
          error:
            "Vui lòng mở khóa mã PIN tại Tài chính hoặc Két sắt trước khi tắt hoặc nới lỏng khóa bảo mật 2 lớp.",
        };
      }
    }
  }

  const saveRes = await updateServerSecuritySettings(user.id, {
    lock_finance_module: parsed.data.lockFinanceModule,
    lock_vault_module: parsed.data.lockVaultModule,
    auto_lock_timeout_minutes: parsed.data.autoLockTimeoutMinutes,
    biometric_enabled: parsed.data.biometricEnabled,
  });

  if (!saveRes.success) {
    return { success: false, error: saveRes.error || "Không thể cập nhật cài đặt bảo mật." };
  }

  revalidatePath("/", "layout");
  return { success: true };
}

/**
 * Updates morning briefing and notification preferences.
 */
export async function updateNotificationSettingsAction(
  data: NotificationSettingsFormData
) {
  const parsed = notificationSettingsSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || "Cài đặt thông báo không hợp lệ.",
    };
  }

  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const { error: profileErr } = await supabase
    .from("profiles")
    .update({
      morning_briefing_enabled: parsed.data.morningBriefingEnabled,
      morning_briefing_time: parsed.data.morningBriefingTime,
      notification_channels: parsed.data.notificationChannels as NotificationChannel[],
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id);

  if (profileErr) {
    return { success: false, error: profileErr.message };
  }

  const cleanChatId = parsed.data.telegramChatId?.trim() || null;
  if (parsed.data.unlinkTelegram === true) {
    // Only unlink Telegram when user explicitly requested disconnection
    const secRes = await updateServerSecuritySettings(user.id, {
      telegram_chat_id: null,
    });
    if (!secRes.success) {
      return { success: false, error: secRes.error || "Không thể hủy liên kết Telegram." };
    }
  } else if (
    cleanChatId !== null &&
    !cleanChatId.includes("•") &&
    cleanChatId !== "Đã liên kết"
  ) {
    // Require Telegram webhook token verification (/link <token>) instead of trusting client-supplied chat_id
    return {
      success: false,
      error:
        'Vui lòng bấm "Tạo mã liên kết /link" và gửi lệnh đó tới Telegram Bot để xác minh quyền sở hữu Chat ID.',
    };
  }

  revalidatePath("/settings");
  return { success: true };
}

/**
 * Generates a single-use 15-minute `/link <token>` command to securely bind a user's Telegram Chat ID
 * via the authenticated Telegram webhook (`handleTelegramWebhook`).
 */
export async function generateTelegramLinkTokenAction(): Promise<{
  success: boolean;
  command?: string;
  expiresAt?: string;
  error?: string;
}> {
  if (isLocalDemoMode()) {
    const demoToken = "demo_" + crypto.randomBytes(6).toString("hex");
    return {
      success: true,
      command: `/link ${demoToken}`,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Bạn chưa đăng nhập." };
  }

  const token = crypto.randomBytes(20).toString("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  const res = await updateServerSecuritySettings(user.id, {
    telegram_link_token: token,
    telegram_link_expires_at: expiresAt,
  });

  if (!res.success) {
    return { success: false, error: res.error || "Không thể tạo mã liên kết Telegram." };
  }

  return {
    success: true,
    command: `/link ${token}`,
    expiresAt,
  };
}

/**
 * Fetches Google Workspace (Drive & Calendar) connection status.
 */
export async function getGoogleWorkspaceStatusAction() {
  if (isLocalDemoMode()) {
    return {
      connected: false,
      connectedEmail: null,
      scopes: [],
      updatedAt: null,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { connected: false, connectedEmail: null, scopes: [], updatedAt: null };
  }

  const { data: tokenRecord } = await supabase
    .from("user_google_tokens")
    .select("connected_email, scopes, is_valid, updated_at")
    .eq("user_id", user.id)
    .single();

  if (!tokenRecord || !tokenRecord.is_valid) {
    return { connected: false, connectedEmail: null, scopes: [], updatedAt: null };
  }

  return {
    connected: true,
    connectedEmail: tokenRecord.connected_email || user.email || null,
    scopes: tokenRecord.scopes || [],
    updatedAt: tokenRecord.updated_at,
  };
}

/**
 * Disconnects Google Workspace integration by deleting stored refresh tokens.
 */
export async function disconnectGoogleWorkspaceAction() {
  if (isLocalDemoMode()) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Chưa đăng nhập." };
  }

  const { error } = await supabase
    .from("user_google_tokens")
    .delete()
    .eq("user_id", user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/settings");
  return { success: true };
}
