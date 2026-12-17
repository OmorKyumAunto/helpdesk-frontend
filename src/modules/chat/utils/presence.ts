import { lastSeenText } from "./format";

/* Presence, like Google Chat and Meet (the server decides, see Backend socket/presence.js):
     available  "Active": using DBL Connect right now (the app on screen, or a website tab used in the last 5 min)
     away       "Away": signed in, but not using it (the app in the background, a tab left idle)
     busy       "In a call"
     offline    "Last seen …" */
export type Presence = "available" | "away" | "busy" | "offline";

export const asPresence = (state?: string | null, online?: boolean): Presence =>
  state === "available" || state === "away" || state === "busy" || state === "offline" ? state : online ? "available" : "offline";

/** The dot's colour on avatars (none while offline). */
export const PRESENCE_DOT: Record<Presence, string | null> = {
  available: "#22c55e",
  away: "#f2a93b",
  busy: "#e5484d",
  offline: null,
};

/** "Active", "Away", "In a call", or "Last seen …". */
export const presenceText = (p: Presence, lastSeen?: string | null) =>
  p === "available" ? "Active" : p === "away" ? "Away" : p === "busy" ? "In a call" : lastSeenText(lastSeen);

/** For lists: active and in a call first, then away, then everyone else. */
export const presenceRank = (p?: Presence) => (p === "available" || p === "busy" ? 2 : p === "away" ? 1 : 0);

/** Shown as here right now (what "online" meant before): active or in a call. */
export const isHere = (p?: Presence) => p === "available" || p === "busy";

/** The status line's class (its small dot before the text): " is-online", " is-away", " is-busy", or "". */
export const PRESENCE_CLASS: Record<Presence, string> = {
  available: " is-online",
  away: " is-away",
  busy: " is-busy",
  offline: "",
};
