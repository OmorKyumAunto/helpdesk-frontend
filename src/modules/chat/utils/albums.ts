import { IChatMessage, IFileMeta, ITextMeta } from "../types/chatTypes";

/* Photos and videos sent together show as one album (a 2×2 grid with "+N"), like WhatsApp: four or more in a
   row from the same person, each within two minutes of the one before. Only the first may carry a caption or
   a reply; a later one with a caption (or a reply) starts again on its own. */

export const ALBUM_MIN = 4;
const GAP_MS = 2 * 60 * 1000;

export type ThreadEntry = { kind: "one"; m: IChatMessage } | { kind: "album"; items: IChatMessage[] };

const fileMeta = (m: IChatMessage) => (m.meta as IFileMeta | null) || null;

/** A photo or video that can sit in an album (not deleted, expired, refused or failed). */
const albumable = (m: IChatMessage) => {
  if (m.kind !== "file" || m.deleted || m.failed) return false;
  const f = fileMeta(m)?.file;
  return !!f && !f.state && !f.refused && !f.view_once && (f.category === "image" || f.category === "video");
};

const forwarded = (m: IChatMessage) => !!(m.meta as { forwarded?: boolean } | null)?.forwarded;

const joins = (prev: IChatMessage, m: IChatMessage) =>
  albumable(prev) &&
  albumable(m) &&
  prev.sender_id === m.sender_id &&
  !fileMeta(m)?.caption &&
  !(m.meta as ITextMeta | null)?.reply_to &&
  forwarded(prev) === forwarded(m) &&
  new Date(prev.created_at).toDateString() === new Date(m.created_at).toDateString() &&
  Math.abs(new Date(m.created_at).getTime() - new Date(prev.created_at).getTime()) <= GAP_MS;

/** The thread as single messages and albums, in order. */
export const groupAlbums = (messages: IChatMessage[]): ThreadEntry[] => {
  const out: ThreadEntry[] = [];
  let i = 0;
  while (i < messages.length) {
    let j = i + 1;
    if (albumable(messages[i])) while (j < messages.length && joins(messages[j - 1], messages[j])) j++;
    if (j - i >= ALBUM_MIN) out.push({ kind: "album", items: messages.slice(i, j) });
    else for (let k = i; k < j; k++) out.push({ kind: "one", m: messages[k] });
    i = j;
  }
  return out;
};

export const entryFirst = (e: ThreadEntry) => (e.kind === "one" ? e.m : e.items[0]);
export const entryLast = (e: ThreadEntry) => (e.kind === "one" ? e.m : e.items[e.items.length - 1]);
