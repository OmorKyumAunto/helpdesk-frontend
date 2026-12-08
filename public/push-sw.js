/* DBL Connect notifications on the website: the iPhone Home Screen app and computers.

   The server sends data-only Firebase pushes (Backend api/v1/chat/push.js); this worker draws the
   notification and opens the right place when it is tapped. It does nothing else: no caching, no
   fetch handling.

   Apple (iPhone, iPad, Safari on a Mac) takes notifications away from a site that receives a push
   without showing one, so there every push is shown. Other browsers skip a chat notification when a
   DBL Connect window is open and in front, because that window already shows the message. */

const ICON = "/android-chrome-192x192.png";
const UA = self.navigator.userAgent || "";
const APPLE = /iPhone|iPad|iPod|Macintosh/.test(UA) && !/Chrome|CriOS|Edg|Firefox|FxiOS|OPR/.test(UA);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

/** Where a tap goes: the chat, or the ticket list. */
const urlFor = (d) => {
  if (d.type === "ticket") return "/tickets/list";
  if (d.conversation_id) return `/?chat=${encodeURIComponent(d.conversation_id)}`;
  return "/";
};

const read = (event) => {
  try {
    const p = event.data ? event.data.json() : {};
    return p && typeof p === "object" ? p.data || p : {};
  } catch {
    return {};
  }
};

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const d = read(event);
      if (!APPLE && d.kind === "message") {
        const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        if (windows.some((w) => w.visibilityState === "visible" && w.focused)) return;
      }
      await self.registration.showNotification(d.title || "DBL Connect", {
        body: d.body || "",
        icon: ICON,
        tag: d.tag || undefined, // one notification per chat: a new message replaces the last one
        renotify: Boolean(d.tag),
        timestamp: Number(d.sent_at) || Date.now(),
        data: { url: urlFor(d) },
      });
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        // the open window moves there itself (src/modules/webpush/PushBridge.tsx)
        open.postMessage({ type: "dbl-push-open", url });
        return open.focus();
      }
      return self.clients.openWindow(url);
    })()
  );
});
