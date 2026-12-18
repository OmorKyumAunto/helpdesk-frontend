/* DBL Connect notifications on the website: the iPhone Home Screen app and computers.

   The server sends data-only Firebase pushes (Backend api/v1/chat/push.js); this worker draws the
   notification and opens the right place when it is tapped. It does nothing else: no caching, no
   fetch handling.

   Apple (iPhone, iPad, Safari on a Mac) takes notifications away from a site that receives a push
   without showing one, so there every push is shown. Other browsers skip a chat notification when a
   DBL Connect window is open and in front, and a call when one is on screen: that window shows it.
   (The server already leaves out browsers whose open tab rings on screen; this is the fallback.)

   Calls: "… is calling you" (the chat's tag, so "Missed voice call" replaces it). Showing it tells the
   server it rings here (the caller sees "Ringing…"). Computers get Answer / Decline buttons and keep it
   on screen until the server says the call ended (call_ended, not sent to Apple). Tapping it opens
   DBL Connect on that call's answer screen (src/modules/calls/pickup.ts). */

const ICON = "/android-chrome-192x192.png";
const UA = self.navigator.userAgent || "";
const APPLE = /iPhone|iPad|iPod|Macintosh/.test(UA) && !/Chrome|CriOS|Edg|Firefox|FxiOS|OPR/.test(UA);
// the API runs on port 3003 of the same host (https://helpdesk.dbl-group.com:3003, http://localhost:3003)
const API = `${self.location.protocol}//${self.location.hostname}:3003/api/v1`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

/** Where a tap goes: the call, the chat, or the ticket list. */
const urlFor = (d) => {
  if (d.type === "call_incoming") return `/?call=${encodeURIComponent(d.call_id)}`;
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

// a one-call token from the push: tells the server, without a sign-in (Backend routers/chat.js)
const callLink = (what, token) =>
  token ? fetch(`${API}/chat/calls/${what}-link?t=${encodeURIComponent(token)}`, { method: "POST", mode: "no-cors" }).catch(() => {}) : Promise.resolve();

const windowsInFront = async () => {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return { windows, inFront: windows.some((w) => w.visibilityState === "visible" && w.focused) };
};

const incomingCall = async (d) => {
  const { windows, inFront } = await windowsInFront();
  if (!APPLE && windows.some((w) => w.visibilityState === "visible")) return; // a window on screen rings by itself
  if (d.call_type !== "group") callLink("ringing", d.decline_token);
  const tag = d.tag || `call-${d.call_id}`;
  await self.registration.showNotification(d.title || d.caller_name || "Incoming call", {
    body: d.body || "Incoming call",
    icon: ICON,
    tag,
    renotify: true,
    requireInteraction: !APPLE,
    actions: APPLE ? undefined : [
      { action: "answer", title: "Answer" },
      { action: "decline", title: "Decline" },
    ],
    data: { url: urlFor(d), kind: "call", call_id: d.call_id, decline_token: d.decline_token, expires_at: Number(d.expires_at) || 0 },
  });
  // DBL Connect is open on this iPhone: it rings on screen and takes this notification away
  if (inFront) windows.forEach((w) => w.postMessage({ type: "dbl-push-shown", kind: "call" }));
};

const callEnded = async (d) => {
  const shown = await self.registration.getNotifications();
  shown.filter((n) => n.data && n.data.call_id === d.call_id).forEach((n) => n.close());
};

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const d = read(event);
      if (d.type === "call_incoming") return incomingCall(d);
      if (d.type === "call_ended") return callEnded(d);
      if (!APPLE && d.kind === "message") {
        const { inFront } = await windowsInFront();
        if (inFront) return;
      }
      await self.registration.showNotification(d.title || "DBL Connect", {
        body: d.body || "",
        icon: ICON,
        tag: d.tag || undefined, // one notification per chat: a new message replaces the last one
        renotify: Boolean(d.tag),
        timestamp: Number(d.sent_at) || Date.now(),
        data: { url: urlFor(d) },
      });
      // the message reached this computer: the sender sees ✓✓ delivered (the push's one-message token)
      if (d.type === "chat_message" && d.delivered_token) {
        await fetch(`${API}/chat/delivered-link?t=${encodeURIComponent(d.delivered_token)}`, { method: "POST", mode: "no-cors" }).catch(() => {});
      }
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  const data = event.notification.data || {};
  event.notification.close();
  if (event.action === "decline") return event.waitUntil(callLink("decline", data.decline_token));
  const target = event.action === "answer" ? `${data.url}&answer=1` : data.url;
  const url = new URL(target || "/", self.location.origin).href;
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
