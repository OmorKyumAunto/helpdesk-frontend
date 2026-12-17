import { io } from "socket.io-client";
import { socket_url } from "../app/slice/baseQuery";
import { TOKEN } from "../helper/constant";

/* Whether this tab is in use, for presence (like Google Chat and Meet): any mouse, key, touch or scroll in the
   last 5 minutes while the tab is showing. After that the person shows as "Away" until they come back. */
const IDLE_MS = 5 * 60 * 1000;
let lastActivity = Date.now();
let reported: boolean | null = null;
const inUse = () => Date.now() - lastActivity < IDLE_MS;

/* The one live connection per tab (chat, online status, voice calls). It is opened by
   ChatProviders once someone is signed in. The login token is read again on every
   (re)connect, so a fresh login is picked up without reloading. It also says at once whether the tab is in
   use, so a reconnect of an idle tab never shows the person as active. */
export const socket = io(socket_url, {
  autoConnect: false,
  auth: (cb) => cb({ token: localStorage.getItem(TOKEN) || "", client: "web", foreground: inUse() }),
});

/** Tells the server when this tab goes from in use to idle or back (and on every new connection). */
const report = (force = false) => {
  const now = inUse();
  if (!force && now === reported) return;
  reported = now;
  if (socket.connected) socket.emit("app:state", { foreground: now });
};

if (typeof window !== "undefined") {
  const onActivity = () => {
    if (document.visibilityState !== "visible") return;
    lastActivity = Date.now();
    if (reported === false) report();
  };
  ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"].forEach((ev) =>
    window.addEventListener(ev, onActivity, { passive: true, capture: true })
  );
  window.addEventListener("focus", onActivity);
  document.addEventListener("visibilitychange", onActivity);
  window.setInterval(() => report(), 15000);
  socket.on("connect", () => report(true));
}
