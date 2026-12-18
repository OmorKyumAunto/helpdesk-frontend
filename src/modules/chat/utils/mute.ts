import { store } from "../../../app/store/store";
import { chatEndPoint } from "../api/chatEndPoints";
import { timeOf } from "./format";

/** How long "Mute notifications" lasts (like WhatsApp); "off" turns them back on. */
export type MuteFor = "8h" | "1w" | "always";

export const MUTE_CHOICES: { key: MuteFor; label: string }[] = [
  { key: "8h", label: "For 8 hours" },
  { key: "1w", label: "For 1 week" },
  { key: "always", label: "Always" },
];

/** A chat muted right now. */
export const isMuted = (c?: { muted_until?: string | null } | null) => !!c?.muted_until && new Date(c.muted_until).getTime() > Date.now();

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "Muted until 6:30 PM", "Muted until tomorrow 2:30 AM", "Muted until Fri 6:30 PM", "Muted until 25 Dec", or "Muted". */
export const muteLabel = (until?: string | null) => {
  if (!until) return "";
  const d = new Date(until);
  if (d.getFullYear() >= 2099) return "Muted";
  const now = new Date();
  if (sameDay(d, now)) return `Muted until ${timeOf(until)}`;
  if (sameDay(d, new Date(now.getTime() + 864e5))) return `Muted until tomorrow ${timeOf(until)}`;
  if (d.getTime() - now.getTime() < 6 * 864e5) return `Muted until ${d.toLocaleDateString([], { weekday: "short" })} ${timeOf(until)}`;
  return `Muted until ${d.toLocaleDateString([], { day: "numeric", month: "short" })}`;
};

/** Muted by me, from the unread count's list (which covers every chat, not only the pages of the list loaded). */
export const isChatMuted = (conversationId: number) => {
  const res = chatEndPoint.endpoints.getChatUnread.select()(store.getState());
  return !!res.data?.data?.muted_ids?.includes(conversationId);
};
