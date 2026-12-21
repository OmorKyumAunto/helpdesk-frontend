import { ICallMeta, IChatMessage, IConversation } from "../types/chatTypes";

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export const timeOf = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";

/** Inbox time: "3:41 PM" today, "Yesterday", weekday this week, else a short date. */
export const inboxTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return timeOf(iso);
  const yesterday = new Date(now.getTime() - 864e5);
  if (sameDay(d, yesterday)) return "Yesterday";
  if (now.getTime() - d.getTime() < 6 * 864e5) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "2-digit" });
};

export const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return "Today";
  if (sameDay(d, new Date(now.getTime() - 864e5))) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
};

export const lastSeenText = (iso?: string | null) => {
  if (!iso) return "Offline";
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  // relative for the whole last day ("5 min ago", "2 h ago", "3 h 20 min ago" under 6 h), then the day
  if (mins < 1) return "Last seen just now";
  if (mins < 60) return `Last seen ${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 6) return `Last seen ${hours} h${mins % 60 >= 5 ? ` ${mins % 60} min` : ""} ago`;
  if (hours < 24) return `Last seen ${hours} h ago`;
  if (sameDay(d, new Date(Date.now() - 864e5))) return `Last seen yesterday at ${timeOf(iso)}`;
  return `Last seen ${d.toLocaleDateString([], { day: "numeric", month: "short" })}`;
};

export const durationText = (sec?: number) => {
  const s = Math.max(0, Math.round(sec || 0));
  if (!s) return "";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  return m ? `${m}m ${s % 60}s` : `${s}s`;
};

/** "Voice call", "Missed voice call", ... from the call details, from my point of view. */
export const callLabel = (meta: ICallMeta, mine: boolean) => {
  const group = meta.call_type === "group";
  const kind = meta.media === "video" ? "video" : "voice";
  switch (meta.outcome) {
    case "completed":
      return group ? `Group ${kind} call` : mine ? `Outgoing ${kind} call` : `Incoming ${kind} call`;
    case "missed":
      return group ? "Missed group call" : mine ? "No answer" : `Missed ${kind} call`;
    case "declined":
      return mine ? "Call declined" : "You declined";
    case "failed":
      return "Call couldn't connect";
    default:
      return kind === "video" ? "Video call" : "Voice call";
  }
};

export const previewOf = (c: IConversation, myId: number | null) => {
  const m = c.last_message;
  if (!m) return c.type === "group" ? `${c.member_count} members` : "";
  if (m.deleted) return m.sender_id === myId ? "You deleted a message" : "This message was deleted";
  if (m.kind === "call" && m.meta) {
    const meta = m.meta as ICallMeta;
    return `${callLabel(meta, m.sender_id === myId)}${meta.outcome === "completed" && meta.duration_sec ? ` · ${durationText(meta.duration_sec)}` : ""}`;
  }
  if (m.kind === "system") return m.body || "";
  const who = m.sender_id === myId ? "You: " : c.type === "group" ? `${(m.sender_name || "").split(" ")[0]}: ` : "";
  return `${who}${m.body || ""}`;
};

const chatty = (m: IChatMessage) => m.kind === "text" || m.kind === "voice" || m.kind === "file";

/** Whether a message starts a new visual group (different sender or more than 5 minutes apart). */
export const startsGroup = (prev: IChatMessage | undefined, m: IChatMessage) =>
  !prev ||
  !chatty(prev) ||
  !chatty(m) ||
  prev.sender_id !== m.sender_id ||
  new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60000;

/** "1:05" */
export const clockText = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const newClientId = () =>
  `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
