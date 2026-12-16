// Custom Service Worker extension for @ducanh2912/next-pwa Web Push handling.
// Typed cleanly without /// <reference lib="webworker" /> to avoid DOM lib conflicts in tsconfig.

interface SwPushEvent extends Event {
  data?: {
    json: () => Record<string, unknown>;
    text: () => string;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwNotificationClickEvent extends Event {
  notification: {
    data?: { url?: string };
    close: () => void;
  };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwWindowClient {
  url: string;
  focus: () => Promise<SwWindowClient>;
  navigate?: (url: string) => Promise<SwWindowClient | null>;
}

interface SwScope {
  registration: {
    showNotification: (
      title: string,
      options?: {
        body?: string;
        icon?: string;
        badge?: string;
        tag?: string;
        data?: { url?: string };
      }
    ) => Promise<void>;
  };
  clients: {
    matchAll: (options?: { type?: string; includeUncontrolled?: boolean }) => Promise<SwWindowClient[]>;
    openWindow: (url: string) => Promise<SwWindowClient | null>;
  };
  location: { origin: string };
  addEventListener: (type: string, listener: (event: Event) => void) => void;
}

const swScope = self as unknown as SwScope;

swScope.addEventListener("push", (rawEvent: Event) => {
  const event = rawEvent as SwPushEvent;
  let payload: Record<string, unknown> = {};
  try {
    if (event.data) {
      payload = event.data.json();
    }
  } catch {
    payload = {
      title: "Kayden Base",
      body: event.data?.text() || "Bạn có thông báo mới.",
    };
  }

  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title
      : "Kayden Base";
  const body =
    typeof payload.body === "string" && payload.body.trim()
      ? payload.body
      : "Nhấn để mở không gian làm việc của bạn.";
  const targetUrl =
    typeof payload.url === "string" && payload.url.startsWith("/")
      ? payload.url
      : "/dashboard";
  const tag = typeof payload.tag === "string" ? payload.tag : "workspace-os-push";

  event.waitUntil(
    swScope.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192x192.png",
      badge: "/icons/icon-192x192.png",
      tag,
      data: { url: targetUrl },
    })
  );
});

swScope.addEventListener("notificationclick", (rawEvent: Event) => {
  const event = rawEvent as SwNotificationClickEvent;
  event.notification.close();

  const rawUrl = event.notification.data?.url || "/dashboard";
  const safePath = rawUrl.startsWith("/") ? rawUrl : "/dashboard";
  const fullTargetUrl = `${swScope.location.origin}${safePath}`;

  event.waitUntil(
    swScope.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(swScope.location.origin)) {
            if (client.navigate) {
              return client.navigate(fullTargetUrl).then(() => client.focus());
            }
            return client.focus();
          }
        }
        return swScope.clients.openWindow(fullTargetUrl);
      })
  );
});
