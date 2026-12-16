import "server-only";
import { setVapidDetails, sendNotification, type PushSubscription } from "web-push";

export interface StoredWebPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export function getVapidPublicKey(): string {
  return (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "").trim();
}

export function isWebPushConfigured(): boolean {
  const pub = getVapidPublicKey();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  return Boolean(pub && priv);
}

export async function sendWebPushNotification(
  subscription: StoredWebPushSubscription,
  payload: WebPushPayload
): Promise<{ ok: boolean; expired?: boolean; error?: string }> {
  const pub = getVapidPublicKey();
  const priv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  if (!pub || !priv) {
    return {
      ok: false,
      error: "Chưa cấu hình VAPID Keys (NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).",
    };
  }

  const subject =
    process.env.VAPID_SUBJECT ||
    (process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://")
      ? process.env.NEXT_PUBLIC_APP_URL
      : "mailto:admin@workspace-os.local");

  setVapidDetails(subject, pub, priv);

  try {
    await sendNotification(
      subscription as PushSubscription,
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url || "/dashboard",
        tag: payload.tag || "workspace-os-push",
      })
    );
    return { ok: true };
  } catch (err: unknown) {
    const statusCode =
      typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
    if (statusCode === 404 || statusCode === 410) {
      return { ok: false, expired: true, error: "Subscription expired or unsubscribed." };
    }
    const msg = err instanceof Error ? err.message : "Failed to send Web Push notification.";
    return { ok: false, error: msg };
  }
}
