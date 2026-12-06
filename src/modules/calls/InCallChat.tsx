import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { message as toast } from "antd";
import { ExternalLink, Mic, Send, X } from "lucide-react";
import { socket } from "../../hooks/socket";
import { store, useAppDispatch, useAppSelector } from "../../app/store/store";
import { useGetChatMeQuery, useLazyGetChatMessagesQuery, useSendChatMessageMutation } from "../chat/api/chatEndPoints";
import { markFailed, seedMessages, upsertMessage } from "../chat/store/chatSlice";
import { ICallMeta, IChatMessage } from "../chat/types/chatTypes";
import { callLabel, durationText, newClientId, timeOf } from "../chat/utils/format";
import { openChatPanel } from "../chat/utils/openChat";
import ChatAvatar from "../chat/components/ChatAvatar";

/* Chat during a call: the call's own chat (the one-to-one chat, or the group), in a panel on the
   call window. Messages sent here are ordinary messages in that chat. */

const EMPTY: IChatMessage[] = [];
const SHOWN = 60; // the latest messages shown in the panel

/** New messages from others in the call's chat while it isn't being looked at (the badge on the chat button). */
export const useCallChatUnread = (conversationId: number | null, active: boolean, panelOpen: boolean) => {
  const [count, setCount] = useState(0);
  const { data: meRes } = useGetChatMeQuery(undefined, { skip: !active });
  const myIdRef = useRef<number | null>(null);
  myIdRef.current = meRes?.data?.id ?? null;
  // the messenger has that chat open (and in view)
  const looking = useAppSelector((s) => !!conversationId && s.chat.activeConversationId === conversationId);
  const seen = panelOpen || looking;
  const seenRef = useRef(seen);
  seenRef.current = seen;

  useEffect(() => {
    if (seen) setCount(0);
  }, [seen]);

  useEffect(() => {
    setCount(0);
    if (!active || !conversationId) return;
    const onMessage = ({ message }: { message: IChatMessage }) => {
      if (message.conversation_id !== conversationId || (message.kind !== "text" && message.kind !== "voice")) return;
      if (message.sender_id === myIdRef.current || seenRef.current) return;
      setCount((n) => n + 1);
    };
    socket.on("chat:message", onMessage);
    return () => {
      socket.off("chat:message", onMessage);
    };
  }, [active, conversationId]);

  return count;
};

const Line: React.FC<{ m: IChatMessage; mine: boolean; showName: boolean }> = ({ m, mine, showName }) => {
  if (m.kind === "call") {
    // "Group voice call · 31s", "Missed voice call" (as in the chat itself)
    const meta = m.meta as ICallMeta | null;
    const text = meta?.outcome
      ? [callLabel(meta, mine), meta.outcome === "completed" ? durationText(meta.duration_sec) : ""].filter(Boolean).join(" · ")
      : "Call";
    return <div className="incall-chat-note">{text}</div>;
  }
  if (m.kind === "system") return <div className="incall-chat-note">{m.body}</div>;
  return (
    <div className={`incall-chat-row${mine ? " is-mine" : ""}`}>
      {!mine && showName && <ChatAvatar name={m.sender_name} userId={m.sender_id} size={24} />}
      <div className={`incall-chat-bubble${m.failed ? " is-failed" : ""}${!mine && !showName ? " is-follow" : ""}`}>
        {!mine && showName && <span className="incall-chat-name">{m.sender_name}</span>}
        {m.deleted ? (
          <em>This message was deleted</em>
        ) : m.kind === "voice" ? (
          <span className="incall-chat-voice">
            <Mic size={13} /> Voice message
          </span>
        ) : (
          <span className="incall-chat-text">{m.body}</span>
        )}
        <span className="incall-chat-time">
          {m.failed ? "Not sent" : m.pending ? "Sending…" : timeOf(m.created_at)}
          {m.edited_at && !m.deleted ? " · Edited" : ""}
        </span>
      </div>
    </div>
  );
};

const InCallChat: React.FC<{ conversationId: number; title: string; onClose: () => void }> = ({ conversationId, title, onClose }) => {
  const dispatch = useAppDispatch();
  const { data: meRes } = useGetChatMeQuery();
  const myId = meRes?.data?.id ?? null;
  const all = useAppSelector((s) => s.chat.messagesByConv[conversationId]) || EMPTY;
  const messages = all.length > SHOWN ? all.slice(-SHOWN) : all;
  const [fetchMessages] = useLazyGetChatMessagesQuery();
  const [sendRest] = useSendChatMessageMutation();
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const readSent = useRef(0);

  // the chat isn't loaded in this tab yet: its latest messages
  useEffect(() => {
    if (store.getState().chat.messagesByConv[conversationId]) return;
    let cancelled = false;
    setLoading(true);
    fetchMessages({ conversationId, limit: 30 })
      .unwrap()
      .then((res) => {
        if (!cancelled && res.data) dispatch(seedMessages({ conversationId, messages: res.data.messages, hasMore: res.data.has_more }));
      })
      .catch(() => !cancelled && toast.error("Couldn't load the chat."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [conversationId, dispatch, fetchMessages]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // always at the newest message
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, loading]);

  // what is shown here counts as read
  useEffect(() => {
    if (!myId || document.visibilityState !== "visible") return;
    const last = [...all].reverse().find((m) => m.id > 0);
    const fromOthers = all.some((m) => m.id > 0 && m.sender_id !== myId && m.id > readSent.current);
    if (!last || !fromOthers || last.id <= readSent.current) return;
    readSent.current = last.id;
    socket.emit("chat:read", { conversation_id: conversationId, message_id: last.id });
  }, [all, conversationId, myId]);

  const deliver = (m: IChatMessage) => {
    const clientId = m.client_id || newClientId();
    const fail = () => dispatch(markFailed({ conversationId, clientId }));
    if (socket.connected) {
      socket.timeout(10000).emit(
        "chat:send",
        { conversation_id: conversationId, body: m.body || "", client_id: clientId },
        (err: unknown, res?: { ok: boolean; message?: IChatMessage | string }) => {
          if (err || !res?.ok || typeof res.message !== "object") {
            if (res && !res.ok && typeof res.message === "string") toast.error(res.message);
            return fail();
          }
          dispatch(upsertMessage({ message: { ...res.message, pending: false, failed: false } }));
        }
      );
    } else {
      sendRest({ conversationId, body: m.body || "", client_id: clientId })
        .unwrap()
        .then((res) => res.data && dispatch(upsertMessage({ message: { ...res.data, pending: false, failed: false } })))
        .catch(fail);
    }
  };

  const send = () => {
    const body = draft.trim();
    if (!body || !myId) return;
    const local: IChatMessage = {
      id: -Date.now(),
      conversation_id: conversationId,
      sender_id: myId,
      sender_name: "You",
      kind: "text",
      body,
      meta: null,
      client_id: newClientId(),
      created_at: new Date().toISOString(),
      deleted: false,
      pending: true,
    };
    dispatch(upsertMessage({ message: local }));
    setDraft("");
    deliver(local);
  };

  return (
    <aside className="incall-chat" aria-label={`Chat in ${title}`} data-nodrag>
      <header className="incall-chat-head">
        <div className="incall-chat-title">
          <strong>Chat</strong>
          <span>{title}</span>
        </div>
        <button type="button" className="incall-chat-icon" onClick={() => openChatPanel(conversationId)} aria-label="Open in Messages" title="Open in Messages">
          <ExternalLink size={16} />
        </button>
        <button type="button" className="incall-chat-icon" onClick={onClose} aria-label="Close chat" title="Close">
          <X size={17} />
        </button>
      </header>
      <div className="incall-chat-list" ref={scrollRef}>
        {loading && !messages.length ? (
          <p className="incall-chat-empty">Loading…</p>
        ) : !messages.length ? (
          <p className="incall-chat-empty">No messages yet. Say something to everyone in the call.</p>
        ) : (
          messages.map((m, i) => {
            const prev = messages[i - 1];
            const showName = !prev || prev.sender_id !== m.sender_id || prev.kind === "system" || prev.kind === "call";
            return <Line key={m.client_id && m.id < 0 ? m.client_id : m.id} m={m} mine={m.sender_id === myId} showName={showName} />;
          })
        )}
      </div>
      <div className="incall-chat-compose">
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          maxLength={4000}
          placeholder="Message everyone"
          aria-label="Message"
        />
        <button type="button" className="incall-chat-send" onClick={send} disabled={!draft.trim()} aria-label="Send">
          <Send size={17} />
        </button>
      </div>
    </aside>
  );
};

export default InCallChat;
