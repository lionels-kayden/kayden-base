import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";
import { isLocalDemoMode } from "@/lib/demo-mode";

export const UNLOCK_COOKIE_NAME = "workspace_sec_unlock";

function getSigningKey(): Buffer {
  const raw = process.env.ENCRYPTION_MASTER_KEY?.trim();
  if (raw && raw.length >= 32) {
    return crypto.createHash("sha256").update(`unlock-cookie:${raw}`).digest();
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (serviceKey && serviceKey.length >= 16) {
    return crypto.createHash("sha256").update(`unlock-cookie:${serviceKey}`).digest();
  }
  if (process.env.NODE_ENV === "production" && !isLocalDemoMode()) {
    throw new Error(
      "[UnlockCookie] ENCRYPTION_MASTER_KEY or SUPABASE_SERVICE_ROLE_KEY is required in production."
    );
  }
  return crypto.createHash("sha256").update("unlock-cookie:local-dev-only").digest();
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac("sha256", getSigningKey())
    .update(payloadB64)
    .digest("base64url");
}

/**
 * Issues a signed HttpOnly cookie certifying that `userId` unlocked 2-layer security.
 */
export async function issueSecurityUnlockCookie(
  userId: string,
  ttlMinutes = 30
): Promise<void> {
  const safeTtlMinutes = Math.max(1, Math.min(120, Math.round(ttlMinutes || 30)));
  const exp = Date.now() + safeTtlMinutes * 60 * 1000;
  const payload = JSON.stringify({ uid: userId, exp });
  const payloadB64 = Buffer.from(payload, "utf8").toString("base64url");
  const sig = signPayload(payloadB64);

  try {
    const cookieStore = await cookies();
    cookieStore.set(UNLOCK_COOKIE_NAME, `${payloadB64}.${sig}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: safeTtlMinutes * 60,
    });
  } catch {
    // Ignored when called outside a mutable request context
  }
}

/**
 * Verifies the signed HttpOnly 2-layer unlock cookie for `userId`.
 */
export async function verifySecurityUnlockCookie(userId: string): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(UNLOCK_COOKIE_NAME)?.value;
    if (!token || !token.includes(".")) return false;

    const parts = token.split(".");
    if (parts.length !== 2) return false;
    const [payloadB64, providedSig] = parts;
    if (!payloadB64 || !providedSig) return false;

    const expectedSig = signPayload(payloadB64);
    const providedBuf = Buffer.from(providedSig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return false;
    }

    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as { uid?: string; exp?: number };

    if (!parsed || parsed.uid !== userId || typeof parsed.exp !== "number") {
      return false;
    }

    return Date.now() <= parsed.exp;
  } catch {
    return false;
  }
}

/**
 * Clears the HttpOnly 2-layer unlock cookie.
 */
export async function clearSecurityUnlockCookie(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.set(UNLOCK_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  } catch {
    // Ignore outside mutable context
  }
}
