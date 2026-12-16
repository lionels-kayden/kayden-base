import { z } from "zod";

export const uuidSchema = z.string().uuid("ID không đúng định dạng UUID.");

/**
 * Formats Server Action errors cleanly, turning Zod validation failures into
 * readable single-line Vietnamese messages instead of raw JSON arrays.
 */
export function formatActionError(err: unknown, fallback: string): string {
  if (err instanceof z.ZodError) {
    return err.issues[0]?.message || fallback;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

/**
 * Validates that a URL is strictly http: or https: (blocks javascript:, data:, vbscript:, file:, etc.).
 */
export function isSafeHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .url("Đường dẫn URL không hợp lệ.")
  .refine((val) => isSafeHttpUrl(val), {
    message: "Chỉ chấp nhận URL sử dụng giao thức http:// hoặc https://.",
  });

export function getAllowedOrigins(requestUrl?: string): Set<string> {
  const origins = new Set<string>();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid env
    }
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    origins.add(`https://${vercelUrl}`);
  }
  if (requestUrl) {
    try {
      const parsedReq = new URL(requestUrl);
      if (
        process.env.NODE_ENV !== "production" ||
        parsedReq.hostname === "localhost" ||
        parsedReq.hostname === "127.0.0.1"
      ) {
        origins.add(parsedReq.origin);
      }
    } catch {
      // ignore
    }
  }
  return origins;
}

// Per-process sliding window rate limiter (effective against bursts on single/warm server instances)
const rateBucketStore = new Map<string, number[]>();

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;

  const existing = rateBucketStore.get(bucketKey) || [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= maxRequests) {
    const oldest = active[0] || now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    rateBucketStore.set(bucketKey, active);
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  active.push(now);
  rateBucketStore.set(bucketKey, active);

  // Periodic cleanup to keep memory bounded
  if (rateBucketStore.size > 2000) {
    for (const [k, list] of rateBucketStore.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) rateBucketStore.delete(k);
      else rateBucketStore.set(k, kept);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
