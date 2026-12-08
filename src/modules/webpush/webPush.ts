import { useSyncExternalStore } from "react";
import { getMessaging, getToken, isSupported } from "firebase/messaging";
import { app } from "../../firebase";
import { apiBaseUrl } from "../../app/slice/baseQuery";
import { TOKEN } from "../../helper/constant";
import { isAndroid, isInstalledApp, isIOS } from "../../auth/components/IphoneInstall";

/* Notifications on the website: the iPhone Home Screen app and computers (Android has the app).

   Turning them on registers this browser with the server as a "web" device (POST /chat/devices);
   the server then sends it what the Android app gets: new tickets and ticket updates, chat messages,
   reactions, incoming and missed calls. public/push-sw.js shows them.
   Turning them off removes this browser from the server and stops its push subscription.
   Signing out removes it from the server too, so the next person on this computer doesn't get them. */

// Firebase Cloud Messaging web push certificate of the dbl-it-connect project (a public key).
const VAPID_KEY = "BNaXd0fZwp9POPm2lraKj0CBh4T38_ohd8U-J9-HhSz-fCrVpXe2X_GCsRTy8PhTE9kwdSHEFyMkcIsOIDaBt3g";
const SW_URL = "/push-sw.js";
const TOKEN_KEY = "dbl_push_token"; // the token this browser registered last
const DEVICE_KEY = "dbl_push_device";
const OWNER_KEY = "dbl_push_owner"; // whose notifications this browser is registered for
const SNOOZE_KEY = "dbl_push_prompt_snooze";

/**
 * hidden: not offered here (Android, or a browser without notifications)
 * install-first: iPhone in a Safari tab, notifications need the Home Screen app
 * blocked: the browser has blocked them for this site
 */
export type PushState = "hidden" | "install-first" | "blocked" | "off" | "on" | "busy";

let state: PushState = "hidden";
let employeeId = "";
const listeners = new Set<() => void>();
const setState = (next: PushState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const usePushState = () => useSyncExternalStore(subscribe, () => state);

/** "iPhone", "iPad" or "computer": the words the switch and the card use. */
export const devicePlace = () =>
  isIOS() ? (/iPad/.test(navigator.userAgent) || navigator.userAgent.includes("Macintosh") ? "iPad" : "iPhone") : "computer";

// Off is remembered per person, so one person turning it off doesn't turn it off for the next.
const offKey = () => `dbl_push_off_${employeeId || "me"}`;

/** Apple's push service (iPhone/iPad Home Screen app, Safari on a Mac): the server sends it only pushes
    that always show something, because Apple takes notifications away otherwise. */
const applePush = () => {
  const ua = navigator.userAgent;
  return isIOS() || (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Edg|Firefox|OPR/.test(ua));
};

const browserCanPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const work = async (): Promise<PushState> => {
  if (isAndroid()) return "hidden";
  if (isIOS() && !isInstalledApp()) return "install-first";
  if (!browserCanPush() || !(await isSupported().catch(() => false))) return "hidden";
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted" || localStorage.getItem(offKey()) === "1") return "off";
  return "on";
};

let registration: Promise<ServiceWorkerRegistration> | null = null;
const worker = () => {
  registration ??= navigator.serviceWorker.register(SW_URL, { scope: "/" }).then(() => navigator.serviceWorker.ready);
  return registration;
};

/** This browser's id on the server's device list while it gets notifications. The call screens send it
    when they ring on screen, so the server sends this browser no "… is calling you" notification. */
export const pushDeviceId = () => (localStorage.getItem(TOKEN_KEY) ? localStorage.getItem(DEVICE_KEY) : null);

/** Ends this browser's push subscription: nothing arrives here until someone signs in with notifications
    on. The server forgets the old token the first time a push to it fails. */
const dropSubscription = async () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(OWNER_KEY);
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {
    /* already gone */
  }
};

const deviceId = () => {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
};

const deviceInfo = () => {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : "Safari";
  const place = devicePlace();
  return place === "computer" ? `Website · ${/Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Computer"} · ${browser}` : `Website · ${place} Home Screen app`;
};

const devices = async (method: "POST" | "DELETE", body: object, auth = localStorage.getItem(TOKEN) || "") => {
  const res = await fetch(`${apiBaseUrl}/chat/devices`, {
    method,
    headers: { "Content-Type": "application/json", authorization: auth },
    credentials: "include",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} /chat/devices: ${res.status}`);
};

/** Gets this browser's push token and tells the server (again: tokens change now and then). */
const register = async () => {
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: await worker() });
  if (!token) throw new Error("no push token");
  await devices("POST", { token, platform: applePush() ? "web-apple" : "web", device_id: deviceId(), device_info: deviceInfo() });
  localStorage.setItem(TOKEN_KEY, token);
  if (employeeId) localStorage.setItem(OWNER_KEY, employeeId);
};

/** After sign-in (and on every visit): works out the state and keeps this browser registered when on. */
export const syncPush = async (who: string) => {
  employeeId = String(who);
  // someone else signed in on this browser: the last person's notifications stop here
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner && owner !== employeeId) await dropSubscription();
  const next = await work();
  setState(next);
  if (next === "off" || next === "blocked") await dropSubscription(); // off for this person: nobody's arrive
  if (next !== "on") return;
  try {
    await register();
  } catch (e) {
    console.warn("[notifications] could not register this browser:", e);
  }
};

/** The "Turn on" button or the switch. It has to run straight from the tap: Safari only asks then. */
export const turnOnPush = async (): Promise<PushState> => {
  const asked = Notification.permission === "granted" ? Promise.resolve("granted" as NotificationPermission) : Notification.requestPermission();
  const permission = await asked;
  if (permission !== "granted") {
    setState(permission === "denied" ? "blocked" : "off");
    return state;
  }
  localStorage.removeItem(offKey());
  setState("busy");
  try {
    await register();
    setState("on");
  } catch (e) {
    console.warn("[notifications] could not turn on:", e);
    setState("off");
    throw e;
  }
  return state;
};

/** The switch, turned off: this browser leaves the server and its push subscription ends. */
export const turnOffPush = async () => {
  localStorage.setItem(offKey(), "1");
  setState("busy");
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) await devices("DELETE", { token }).catch(() => {});
  try {
    const sub = await (await worker()).pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {
    /* already gone */
  }
  localStorage.removeItem(TOKEN_KEY);
  setState(await work());
};

/** Signing out (the button, or a sign-in that ran out): this browser stops getting this person's
    notifications. The button: the server forgets this browser. A sign-in that ran out can't ask the
    server, so the push subscription ends instead. */
export const forgetPushOnLogout = () => {
  const token = localStorage.getItem(TOKEN_KEY);
  const auth = localStorage.getItem(TOKEN);
  if (token && auth) devices("DELETE", { token }, auth).catch(() => dropSubscription());
  else if (token) void dropSubscription();
};

/** The "Turn on notifications" card: hidden for a week after "Not now". */
export const promptSnoozed = () => Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now();
export const snoozePrompt = () => localStorage.setItem(SNOOZE_KEY, String(Date.now() + 7 * 24 * 3600 * 1000));
