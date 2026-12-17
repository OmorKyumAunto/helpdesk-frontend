import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { IChatMessage, IFileInfo, IFileMeta, IParticipant, IReaction, IReceipt, ITextMeta } from "../types/chatTypes";
import { asPresence, isHere, type Presence } from "../utils/presence";

/* Live chat state: messages of the chats opened in this tab, who is typing, who is online,
   and how far each member has read (for the ticks under my messages). */

type Pointers = { read: number; delivered: number };

interface ChatState {
  connected: boolean;
  activeConversationId: number | null;
  messagesByConv: Record<number, IChatMessage[]>;
  hasMoreByConv: Record<number, boolean>;
  /** conversation id -> user id -> { name, until } */
  typingByConv: Record<number, Record<number, { name: string; until: number }>>;
  /** shown as here right now: active or in a call (see utils/presence.ts) */
  onlineMap: Record<number, boolean>;
  /** user id -> available | away | busy | offline */
  presenceMap: Record<number, Presence>;
  lastSeenMap: Record<number, string | null>;
  /** conversation id -> user id -> read/delivered message ids */
  receiptsByConv: Record<number, Record<number, Pointers>>;
  /** user id -> profile photo (null: initials), from what the server sent and live "chat:photo" events */
  photoMap: Record<number, string | null>;
  /** group chat id -> its photo (null: initials) */
  groupPhotoMap: Record<number, string | null>;
  /** employee code -> photo, for screens that only know the code (tasks, the address book) */
  employeePhotoMap: Record<string, string | null>;
  /** the signed-in person's user id (from /chat/me), for avatars of "me" */
  myId: number | null;
}

export type PhotoNote = { id: number; photo?: string | null };
export type EmployeePhotoNote = { code?: string | null; photo?: string | null };

const initialState: ChatState = {
  connected: false,
  activeConversationId: null,
  messagesByConv: {},
  hasMoreByConv: {},
  typingByConv: {},
  onlineMap: {},
  presenceMap: {},
  lastSeenMap: {},
  receiptsByConv: {},
  photoMap: {},
  groupPhotoMap: {},
  employeePhotoMap: {},
  myId: null,
};

const sortById = (list: IChatMessage[]) =>
  list.sort((a, b) => {
    // unconfirmed messages (negative temporary ids) stay at the end in send order
    if (a.id < 0 && b.id < 0) return b.id - a.id;
    if (a.id < 0) return 1;
    if (b.id < 0) return -1;
    return a.id - b.id;
  });

const chatSlice = createSlice({
  name: "chat",
  initialState,
  reducers: {
    setConnected: (s, a: PayloadAction<boolean>) => {
      s.connected = a.payload;
    },
    setActiveConversation: (s, a: PayloadAction<number | null>) => {
      s.activeConversationId = a.payload;
    },
    seedMessages: (s, a: PayloadAction<{ conversationId: number; messages: IChatMessage[]; hasMore: boolean }>) => {
      const { conversationId, messages, hasMore } = a.payload;
      const pending = (s.messagesByConv[conversationId] || []).filter(
        (m) => m.id < 0 && !messages.some((x) => x.client_id && x.client_id === m.client_id)
      );
      s.messagesByConv[conversationId] = sortById([...messages, ...pending]);
      s.hasMoreByConv[conversationId] = hasMore;
    },
    prependMessages: (s, a: PayloadAction<{ conversationId: number; messages: IChatMessage[]; hasMore: boolean }>) => {
      const { conversationId, messages, hasMore } = a.payload;
      const current = s.messagesByConv[conversationId] || [];
      const known = new Set(current.map((m) => m.id));
      s.messagesByConv[conversationId] = sortById([...messages.filter((m) => !known.has(m.id)), ...current]);
      s.hasMoreByConv[conversationId] = hasMore;
    },
    /** Adds messages that aren't loaded yet (a gap loaded to reach a pinned or found message). */
    mergeMessages: (s, a: PayloadAction<{ conversationId: number; messages: IChatMessage[] }>) => {
      const { conversationId, messages } = a.payload;
      const current = s.messagesByConv[conversationId] || [];
      const known = new Set(current.map((m) => m.id));
      s.messagesByConv[conversationId] = sortById([...current, ...messages.filter((m) => !known.has(m.id))]);
    },
    /** A text was edited: its new words, and the quotes of it in replies. */
    messageEdited: (s, a: PayloadAction<IChatMessage>) => {
      const edited = a.payload;
      const list = s.messagesByConv[edited.conversation_id];
      if (!list) return;
      const i = list.findIndex((m) => m.id === edited.id);
      if (i >= 0) list[i] = { ...list[i], body: edited.body, meta: edited.meta, edited_at: edited.edited_at };
      list.forEach((x) => {
        const reply = (x.meta as ITextMeta | null)?.reply_to;
        if (reply && reply.id === edited.id && !reply.deleted) reply.text = (edited.body || "").slice(0, 160);
      });
    },
    /** Adds or replaces a message (matched by id, or by client_id for my own unconfirmed ones). */
    upsertMessage: (s, a: PayloadAction<{ message: IChatMessage; onlyIfLoaded?: boolean }>) => {
      const { message, onlyIfLoaded } = a.payload;
      const list = s.messagesByConv[message.conversation_id];
      if (!list) {
        if (onlyIfLoaded) return;
        s.messagesByConv[message.conversation_id] = [message];
        return;
      }
      const i = list.findIndex(
        (m) => m.id === message.id || (!!message.client_id && m.client_id === message.client_id)
      );
      if (i >= 0) list[i] = { ...list[i], ...message, pending: message.pending, failed: message.failed };
      else list.push(message);
      sortById(list);
    },
    markFailed: (s, a: PayloadAction<{ conversationId: number; clientId: string }>) => {
      const m = (s.messagesByConv[a.payload.conversationId] || []).find((x) => x.client_id === a.payload.clientId);
      if (m) {
        m.pending = false;
        m.failed = true;
      }
    },
    /** Updates my file message while it is still mine only (preparing, uploading, checking). */
    patchLocalFile: (s, a: PayloadAction<{ conversationId: number; clientId: string; patch: Partial<IFileInfo>; pending?: boolean; failed?: boolean }>) => {
      const m = (s.messagesByConv[a.payload.conversationId] || []).find((x) => x.client_id === a.payload.clientId);
      if (!m || m.id > 0 || m.kind !== "file") return; // the server's message has already taken its place
      const meta = m.meta as IFileMeta | null;
      if (meta?.file) meta.file = { ...meta.file, ...a.payload.patch };
      if (a.payload.pending !== undefined) m.pending = a.payload.pending;
      if (a.payload.failed !== undefined) m.failed = a.payload.failed;
    },
    /** The server refused my file (chat:file-status): it says why, and it won't be retried. */
    fileRefused: (s, a: PayloadAction<{ conversationId: number; clientId: string; reason: string }>) => {
      const m = (s.messagesByConv[a.payload.conversationId] || []).find((x) => x.client_id === a.payload.clientId);
      if (!m || m.id > 0 || m.kind !== "file") return;
      const meta = m.meta as IFileMeta | null;
      if (meta?.file) meta.file = { ...meta.file, phase: undefined, refused: a.payload.reason };
      m.pending = false;
      m.failed = true;
    },
    removeLocalMessage: (s, a: PayloadAction<{ conversationId: number; clientId: string }>) => {
      const list = s.messagesByConv[a.payload.conversationId];
      if (list) s.messagesByConv[a.payload.conversationId] = list.filter((m) => m.client_id !== a.payload.clientId || m.id > 0);
    },
    messageDeleted: (s, a: PayloadAction<{ conversation_id: number; message_id: number }>) => {
      const list = s.messagesByConv[a.payload.conversation_id] || [];
      const m = list.find((x) => x.id === a.payload.message_id);
      if (m) {
        m.deleted = true;
        m.body = null;
        m.meta = null;
        m.reactions = [];
      }
      // replies quoting it now say it was deleted (the server cleared their copies too)
      list.forEach((x) => {
        const reply = (x.meta as ITextMeta | null)?.reply_to;
        if (reply && reply.id === a.payload.message_id) {
          reply.text = "";
          reply.deleted = true;
        }
      });
    },
    /** a message's reactions, as the server (or my own tap, at once) has them */
    setReactions: (s, a: PayloadAction<{ conversation_id: number; message_id: number; reactions: IReaction[] }>) => {
      const m = (s.messagesByConv[a.payload.conversation_id] || []).find((x) => x.id === a.payload.message_id);
      if (m) m.reactions = a.payload.reactions;
    },
    forgetConversation: (s, a: PayloadAction<number>) => {
      delete s.messagesByConv[a.payload];
      delete s.hasMoreByConv[a.payload];
    },
    setTyping: (s, a: PayloadAction<{ conversation_id: number; user_id: number; name: string; typing: boolean }>) => {
      const { conversation_id, user_id, name, typing } = a.payload;
      const map = (s.typingByConv[conversation_id] ||= {});
      if (typing) map[user_id] = { name, until: Date.now() + 6000 };
      else delete map[user_id];
    },
    clearTypingFor: (s, a: PayloadAction<{ conversation_id: number; user_id: number }>) => {
      delete s.typingByConv[a.payload.conversation_id]?.[a.payload.user_id];
    },
    /** the server's answer to presence:query; everyone asked who isn't listed is offline */
    setPresence: (
      s,
      a: PayloadAction<{ online: number[]; states?: Record<number, string>; last_seen?: Record<number, string | null>; asked?: number[] }>
    ) => {
      const states = a.payload.states || {};
      const ids = new Set([...(a.payload.asked || []), ...a.payload.online, ...Object.keys(states).map(Number)]);
      ids.forEach((id) => {
        const p = asPresence(states[id], a.payload.online.includes(id));
        s.presenceMap[id] = p;
        s.onlineMap[id] = isHere(p);
      });
      Object.entries(a.payload.last_seen || {}).forEach(([id, at]) => {
        s.lastSeenMap[Number(id)] = at;
      });
    },
    updatePresence: (s, a: PayloadAction<{ user_id: number; online: boolean; state?: string; last_seen_at?: string | null }>) => {
      const p = asPresence(a.payload.state, a.payload.online);
      s.presenceMap[a.payload.user_id] = p;
      s.onlineMap[a.payload.user_id] = isHere(p);
      if (!isHere(p)) s.lastSeenMap[a.payload.user_id] = a.payload.last_seen_at || new Date().toISOString();
    },
    setParticipants: (s, a: PayloadAction<{ conversationId: number; participants: IParticipant[] }>) => {
      const map: Record<number, Pointers> = { ...(s.receiptsByConv[a.payload.conversationId] || {}) };
      a.payload.participants.forEach((p) => {
        const old = map[p.id] || { read: 0, delivered: 0 };
        map[p.id] = {
          read: Math.max(old.read, p.last_read_message_id || 0),
          delivered: Math.max(old.delivered, p.last_delivered_message_id || 0, p.last_read_message_id || 0),
        };
        if (p.online !== undefined || p.presence) {
          const st = asPresence(p.presence, !!p.online);
          s.presenceMap[p.id] = st;
          s.onlineMap[p.id] = isHere(st);
        }
        if (p.last_seen_at) s.lastSeenMap[p.id] = p.last_seen_at;
      });
      // members who left no longer count for ticks
      const ids = new Set(a.payload.participants.map((p) => p.id));
      Object.keys(map).forEach((id) => {
        if (!ids.has(Number(id))) delete map[Number(id)];
      });
      s.receiptsByConv[a.payload.conversationId] = map;
    },
    applyReceipt: (s, a: PayloadAction<IReceipt>) => {
      const { conversation_id, user_id, last_read_message_id = 0, last_delivered_message_id = 0 } = a.payload;
      const map = s.receiptsByConv[conversation_id];
      if (!map) return; // ticks are only drawn for chats this tab has opened
      const old = map[user_id] || { read: 0, delivered: 0 };
      map[user_id] = {
        read: Math.max(old.read, last_read_message_id),
        delivered: Math.max(old.delivered, last_delivered_message_id, last_read_message_id),
      };
    },
    /** Photos seen in the server's answers (people, chats); a missing photo field leaves what is known. */
    notePhotos: (s, a: PayloadAction<{ people?: PhotoNote[]; groups?: PhotoNote[]; employees?: EmployeePhotoNote[] }>) => {
      (a.payload.people || []).forEach((p) => {
        if (p.id && p.photo !== undefined) s.photoMap[p.id] = p.photo || null;
      });
      (a.payload.groups || []).forEach((g) => {
        if (g.id && g.photo !== undefined) s.groupPhotoMap[g.id] = g.photo || null;
      });
      (a.payload.employees || []).forEach((e) => {
        const code = String(e.code ?? "").trim();
        if (code && e.photo !== undefined) s.employeePhotoMap[code] = e.photo || null;
      });
    },
    /** Someone changed or removed their photo ("chat:photo", or my own change). */
    setPhoto: (s, a: PayloadAction<{ user_id: number; photo: string | null; employee_id?: string | null }>) => {
      s.photoMap[a.payload.user_id] = a.payload.photo || null;
      const code = String(a.payload.employee_id ?? "").trim();
      if (code) s.employeePhotoMap[code] = a.payload.photo || null;
    },
    setMyId: (s, a: PayloadAction<number | null>) => {
      s.myId = a.payload;
    },
    resetChat: () => initialState,
  },
});

export const {
  setConnected,
  setActiveConversation,
  seedMessages,
  prependMessages,
  mergeMessages,
  messageEdited,
  upsertMessage,
  markFailed,
  patchLocalFile,
  fileRefused,
  removeLocalMessage,
  messageDeleted,
  setReactions,
  forgetConversation,
  setTyping,
  clearTypingFor,
  setPresence,
  updatePresence,
  setParticipants,
  notePhotos,
  setPhoto,
  setMyId,
  applyReceipt,
  resetChat,
} = chatSlice.actions;

export default chatSlice.reducer;
