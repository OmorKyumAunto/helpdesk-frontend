import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Modal, Tooltip, message as toast } from "antd";
import { ArrowDown, ArrowLeft, Info, Phone, PhoneCall, Send, Video } from "lucide-react";
import { socket } from "../../../hooks/socket";
import { useAppDispatch, useAppSelector } from "../../../app/store/store";
import {
  useDeleteChatMessageMutation,
  useGetChatConversationQuery,
  useLazyGetChatMessagesQuery,
  useSendChatMessageMutation,
} from "../api/chatEndPoints";
import {
  markFailed,
  prependMessages,
  seedMessages,
  setParticipants,
  upsertMessage,
} from "../store/chatSlice";
import { IChatMessage, IConversation } from "../types/chatTypes";
import { dayLabel, lastSeenText, newClientId, startsGroup } from "../utils/format";
import { useCall } from "../../calls/CallProvider";
import { inGroupCall, useGroupCall } from "../../calls/GroupCallProvider";
import ChatAvatar from "./ChatAvatar";
import { MessagesSkeleton, RingSpinner } from "./Loading";
import MessageBubble, { Tick } from "./MessageBubble";
import ChatInfoPanel from "./ChatInfoPanel";
import { useNow, usePresence } from "../hooks/usePresence";

type Props = {
  conversationId: number;
  myId: number | null;
  onBack: () => void;
  /** opens a one-to-one chat with someone (from the group members list) */
  onMessagePerson: (userId: number) => void;
  /** this chat's row in the chat list: the header shows its name and status at once, before the details load */
  preview?: IConversation;
  /** the messenger window's minimise / expand / close, at the end of the header */
  windowControls?: React.ReactNode;
  /** the messenger window is minimised: nothing counts as read meanwhile */
  hidden?: boolean;
  /** the messenger's root element: the chat details card is centred over it */
  overlayRoot?: HTMLElement | null;
};

const EMPTY: IChatMessage[] = [];
// a chat opens with its latest 15 messages; scrolling up loads 15 older ones at a time
const PAGE = 15;

const ConversationView: React.FC<Props> = ({ conversationId, myId, onBack, onMessagePerson, overlayRoot, preview, windowControls, hidden = false }) => {
  const dispatch = useAppDispatch();
  const { data: convRes, isLoading: convLoading } = useGetChatConversationQuery(conversationId);
  const conv = convRes?.data;
  const messages = useAppSelector((s) => s.chat.messagesByConv[conversationId]) || EMPTY;
  const hasMore = useAppSelector((s) => s.chat.hasMoreByConv[conversationId]);
  const receipts = useAppSelector((s) => s.chat.receiptsByConv[conversationId]);
  const typingMap = useAppSelector((s) => s.chat.typingByConv[conversationId]);
  const onlineMap = useAppSelector((s) => s.chat.onlineMap);
  const lastSeenMap = useAppSelector((s) => s.chat.lastSeenMap);
  const connected = useAppSelector((s) => s.chat.connected);
  const [fetchMessages] = useLazyGetChatMessagesQuery();
  const [sendRest] = useSendChatMessageMutation();
  const [deleteMessage] = useDeleteChatMessageMutation();
  const call = useCall();
  const groupCall = useGroupCall();

  const [draft, setDraft] = useState("");
  const [loadingFirst, setLoadingFirst] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmGroupCall, setConfirmGroupCall] = useState<"audio" | "video" | null>(null);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  const [, setTick] = useState(0);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const restoreFrom = useRef<number | null>(null); // scrollHeight before older messages were added
  const typingSent = useRef(0);
  const typingStop = useRef<number | null>(null);
  const readSent = useRef(0);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const isGroup = (conv ?? preview)?.type === "group";
  const other = !isGroup ? conv?.participants.find((p) => p.id !== myId) : undefined;
  const otherId = other?.id ?? conv?.other_user?.id ?? preview?.other_user?.id;
  const headTitle = conv?.title || preview?.title || " ";

  // "Online" / "Last seen …" for the people in this chat, checked with the server and kept current
  usePresence(conv?.participants.filter((p) => p.id !== myId).map((p) => p.id) || [otherId]);
  useNow(30000);

  /* ── load: first page when opened, then catch up after reconnects ── */
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const known = messagesRef.current.filter((m) => m.id > 0);
      if (!known.length) setLoadingFirst(true);
      try {
        const res = await fetchMessages({ conversationId, limit: PAGE }).unwrap();
        if (cancelled || !res.data) return;
        if (known.length && res.data.messages.length && res.data.messages[0].id > known[known.length - 1].id) {
          // a gap: replace with the fresh latest page
          dispatch(seedMessages({ conversationId, messages: res.data.messages, hasMore: res.data.has_more }));
        } else if (known.length) {
          res.data.messages.forEach((message) => dispatch(upsertMessage({ message })));
        } else {
          dispatch(seedMessages({ conversationId, messages: res.data.messages, hasMore: res.data.has_more }));
        }
        stick.current = true;
      } catch {
        if (!cancelled && !known.length) toast.error("Couldn't load messages.");
      } finally {
        if (!cancelled) setLoadingFirst(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
    // reload on reconnect too (messages sent while the connection was down)
  }, [conversationId, connected, fetchMessages, dispatch]);

  useEffect(() => {
    if (conv?.participants) dispatch(setParticipants({ conversationId, participants: conv.participants }));
  }, [conv?.participants, conversationId, dispatch]);

  /* ── read receipts: everything visible while the tab is in front (and the window isn't
     minimised) counts as read ── */
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const markRead = useCallback(() => {
    if (hiddenRef.current || document.visibilityState !== "visible" || !myId) return;
    const lastFromOthers = [...messagesRef.current].reverse().find((m) => m.id > 0 && m.sender_id !== myId);
    const last = [...messagesRef.current].reverse().find((m) => m.id > 0);
    if (!last || !lastFromOthers || last.id <= readSent.current) return;
    readSent.current = last.id;
    socket.emit("chat:read", { conversation_id: conversationId, message_id: last.id });
  }, [conversationId, myId]);

  useEffect(() => {
    readSent.current = 0;
  }, [conversationId]);

  useEffect(() => {
    markRead();
  }, [messages, hidden, markRead]);

  useEffect(() => {
    const onVisible = () => markRead();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [markRead]);

  /* ── scrolling ── */
  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (restoreFrom.current !== null) {
      el.scrollTop = el.scrollHeight - restoreFrom.current;
      restoreFrom.current = null;
      return;
    }
    if (stick.current) scrollToBottom();
    else if (messages.length) setShowJump(true);
  }, [messages]);

  useEffect(() => {
    stick.current = true;
    setShowJump(false);
    setDraft("");
  }, [conversationId]);

  const loadOlder = async () => {
    const first = messagesRef.current.find((m) => m.id > 0);
    if (!first || loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    try {
      const res = await fetchMessages({ conversationId, beforeId: first.id, limit: PAGE }).unwrap();
      if (res.data) {
        restoreFrom.current = scrollRef.current ? scrollRef.current.scrollHeight - scrollRef.current.scrollTop : null;
        dispatch(prependMessages({ conversationId, messages: res.data.messages, hasMore: res.data.has_more }));
      }
    } catch {
      toast.error("Couldn't load older messages.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = fromBottom < 80;
    if (stick.current) setShowJump(false);
    if (el.scrollTop < 120) void loadOlder();
  };

  // a page that doesn't fill the window can't be scrolled up: load older ones until it does (or none are left)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || loadingFirst || loadingOlder || !hasMore || !messages.length) return;
    if (el.scrollHeight <= el.clientHeight + 40) void loadOlder();
    // loadOlder reads the latest messages through a ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, hasMore, loadingFirst, loadingOlder]);

  /* ── typing (expire stale indicators) ── */
  const typingNames = useMemo(() => {
    const now = Date.now();
    return Object.entries(typingMap || {})
      .filter(([id, t]) => Number(id) !== myId && t.until > now)
      .map(([, t]) => t.name.split(" ")[0]);
  }, [typingMap, myId]);

  useEffect(() => {
    if (!typingNames.length) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 2000);
    return () => window.clearInterval(t);
  }, [typingNames.length]);

  const emitTyping = (typing: boolean) => socket.emit("chat:typing", { conversation_id: conversationId, typing });

  const onDraftChange = (value: string) => {
    setDraft(value);
    const now = Date.now();
    if (value.trim() && now - typingSent.current > 2500) {
      typingSent.current = now;
      emitTyping(true);
    }
    if (typingStop.current) window.clearTimeout(typingStop.current);
    typingStop.current = window.setTimeout(() => {
      typingSent.current = 0;
      emitTyping(false);
    }, 3000);
  };

  /* ── sending: shown at once, confirmed by the server (or marked "Not sent") ── */
  const deliver = (m: IChatMessage) => {
    const body = m.body || "";
    const clientId = m.client_id || newClientId();
    const fail = () => dispatch(markFailed({ conversationId, clientId }));
    if (socket.connected) {
      socket.timeout(10000).emit(
        "chat:send",
        { conversation_id: conversationId, body, client_id: clientId },
        (err: unknown, res?: { ok: boolean; message?: IChatMessage | string }) => {
          if (err || !res?.ok || typeof res.message !== "object") {
            if (res && !res.ok && typeof res.message === "string") toast.error(res.message);
            return fail();
          }
          dispatch(upsertMessage({ message: { ...res.message, pending: false, failed: false } }));
        }
      );
    } else {
      sendRest({ conversationId, body, client_id: clientId })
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
    stick.current = true;
    dispatch(upsertMessage({ message: local }));
    setDraft("");
    if (typingStop.current) window.clearTimeout(typingStop.current);
    typingSent.current = 0;
    emitTyping(false);
    deliver(local);
  };

  const retry = (m: IChatMessage) => {
    dispatch(upsertMessage({ message: { ...m, pending: true, failed: false } }));
    deliver(m);
  };

  const remove = async (m: IChatMessage) => {
    try {
      await deleteMessage(m.id).unwrap();
    } catch {
      toast.error("Couldn't delete the message.");
    }
  };

  /* ── ticks under my messages ── */
  const tickFor = (m: IChatMessage): Tick => {
    if (m.failed) return "failed";
    if (m.pending || m.id < 0) return "pending";
    const others = Object.entries(receipts || {}).filter(([id]) => Number(id) !== myId);
    if (!others.length) return "sent";
    if (others.every(([, p]) => p.read >= m.id)) return "read";
    if (others.every(([, p]) => p.delivered >= m.id)) return "delivered";
    return "sent";
  };

  /* ── calls ── */
  const liveRoom = groupCall?.rooms[conversationId] || conv?.live_call || null;
  const busy =
    (call && call.state.phase !== "idle" && call.state.phase !== "ended") || inGroupCall(groupCall?.state);

  const startCall = (media: "audio" | "video" = "audio") => {
    if (!conv || busy) return;
    if (!conv.is_member) return;
    if (isGroup) {
      if (liveRoom) groupCall?.join(liveRoom.call_id); // already going on: just join
      else setConfirmGroupCall(media); // it rings everyone in the group: ask first
    } else {
      call?.startCall({ conversationId, peerName: conv.title, media });
    }
  };

  /* ── header text ── */
  const subtitle = (() => {
    if (!conv) {
      // details still loading: what the chat list already knows
      if (!preview) return "";
      if (isGroup) return `${preview.member_count} members`;
      if (otherId && onlineMap[otherId]) return "Online";
      return otherId && lastSeenMap[otherId] ? lastSeenText(lastSeenMap[otherId]) : "";
    }
    if (typingNames.length) {
      return isGroup
        ? `${typingNames.slice(0, 2).join(", ")}${typingNames.length > 2 ? " and others" : ""} typing…`
        : "typing…";
    }
    if (isGroup) {
      const online = conv.participants.filter((p) => p.id !== myId && onlineMap[p.id]).length;
      return `${conv.participants.length} members${online ? ` · ${online} online` : ""}`;
    }
    if (otherId && onlineMap[otherId]) return "Online";
    return lastSeenText(otherId ? lastSeenMap[otherId] ?? other?.last_seen_at : null);
  })();

  const firstLoad = (loadingFirst || convLoading) && !messages.length;

  return (
    <section className="hdchat-conv" aria-label={conv ? `Chat with ${conv.title}` : "Chat"}>
      <header className="hdchat-conv-head">
        <button type="button" className="hdchat-icon-btn hdchat-round hdchat-back" onClick={onBack} aria-label="Back to chats">
          <ArrowLeft size={19} />
        </button>
        <button type="button" className="hdchat-conv-who" onClick={() => setInfoOpen((v) => !v)} aria-label="Chat details" aria-expanded={infoOpen}>
          <ChatAvatar name={headTitle} group={isGroup} userId={otherId} size={46} />
          <span className="hdchat-conv-text">
            <span className="hdchat-conv-title">{headTitle}</span>
            <span className={`hdchat-conv-sub${typingNames.length ? " is-typing" : ""}${!isGroup && otherId && onlineMap[otherId] ? " is-online" : ""}`}>
              {subtitle}
            </span>
          </span>
        </button>
        <div className="hdchat-conv-actions">
          {isGroup && liveRoom && groupCall?.state.room?.call_id === liveRoom.call_id && inGroupCall(groupCall?.state) ? (
            <span className="hdchat-incall" role="status">
              <PhoneCall size={14} /> In call
            </span>
          ) : isGroup && liveRoom && conv?.is_member ? (
            <Button type="primary" className="hdchat-join" icon={<PhoneCall size={15} />} onClick={() => startCall()} disabled={!!busy}>
              Join call · {liveRoom.members.length}
            </Button>
          ) : (
            <>
              <Tooltip title={busy ? "You're already in a call" : isGroup ? "Group video call" : "Video call"}>
                <button type="button" className="hdchat-icon-btn hdchat-round hdchat-soft" onClick={() => startCall("video")} disabled={!conv || !!busy || !conv.is_member} aria-label="Video call">
                  <Video size={20} />
                </button>
              </Tooltip>
              <Tooltip title={busy ? "You're already in a call" : isGroup ? "Group voice call" : "Voice call"}>
                <button type="button" className="hdchat-icon-btn hdchat-round hdchat-soft" onClick={() => startCall("audio")} disabled={!conv || !!busy || !conv.is_member} aria-label="Voice call">
                  <Phone size={19} />
                </button>
              </Tooltip>
            </>
          )}
          <Tooltip title={isGroup ? "Group info" : "Contact info"}>
            <button type="button" className={`hdchat-icon-btn hdchat-round hdchat-soft${infoOpen ? " is-on" : ""}`} onClick={() => setInfoOpen((v) => !v)} aria-label="Chat details" aria-expanded={infoOpen}>
              <Info size={19} />
            </button>
          </Tooltip>
        </div>
        {windowControls}
      </header>

      <div className="hdchat-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="hdchat-messages">
          {loadingOlder && (
            <div className="hdchat-loading-more">
              <RingSpinner size={20} label="Loading older messages" />
            </div>
          )}
          {!hasMore && messages.length > 0 && !firstLoad && (
            <div className="hdchat-start">
              {isGroup ? "This is the start of the group." : "This is the start of your conversation."}
            </div>
          )}
          {firstLoad ? (
            <MessagesSkeleton />
          ) : messages.length === 0 ? (
            <div className="hdchat-empty-thread">
              <ChatAvatar name={conv?.title} group={isGroup} size={64} />
              <p>{isGroup ? "Say hello to the group." : `Say hello to ${conv?.title?.split(" ")[0] || "them"}.`}</p>
            </div>
          ) : (
            messages.map((m, i) => {
              const prev = messages[i - 1];
              const next = messages[i + 1];
              const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
              const nextNewDay = !next || new Date(next.created_at).toDateString() !== new Date(m.created_at).toDateString();
              const mine = m.sender_id === myId;
              return (
                <React.Fragment key={m.client_id && m.id < 0 ? m.client_id : m.id}>
                  {newDay && (
                    <div className="hdchat-day" role="separator">
                      <span>{dayLabel(m.created_at)}</span>
                    </div>
                  )}
                  <MessageBubble
                    m={m}
                    mine={mine}
                    isGroup={!!isGroup}
                    first={newDay || startsGroup(prev, m)}
                    last={nextNewDay || !next || startsGroup(m, next)}
                    tick={mine ? tickFor(m) : "sent"}
                    onDelete={remove}
                    onRetry={retry}
                    onCallBack={m.kind === "call" && conv?.is_member && !busy ? () => startCall((m.meta as { media?: "audio" | "video" } | null)?.media === "video" ? "video" : "audio") : undefined}
                  />
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>

      {showJump && (
        <button
          type="button"
          className="hdchat-jump"
          onClick={() => {
            stick.current = true;
            setShowJump(false);
            scrollToBottom(true);
          }}
          aria-label="Jump to latest messages"
        >
          <ArrowDown size={18} />
        </button>
      )}

      {conv && !conv.is_member ? (
        <div className="hdchat-composer is-closed">You're no longer a member of this group.</div>
      ) : (
        <div className="hdchat-composer">
          <Input.TextArea
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onPressEnter={(e) => {
              if (e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
            placeholder={connected ? "Write a message" : "Write a message (reconnecting…)"}
            autoSize={{ minRows: 1, maxRows: 6 }}
            // desktop: typing goes straight into the chat that just opened (no keyboard pop-up on phones)
            autoFocus={typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches}
            maxLength={4000}
            aria-label="Message"
            className="hdchat-input"
          />
          <button type="button" className="hdchat-send" onClick={send} disabled={!draft.trim()} aria-label="Send">
            <Send size={20} strokeWidth={1.8} />
          </button>
        </div>
      )}

      <Modal
        open={!!confirmGroupCall}
        onCancel={() => setConfirmGroupCall(null)}
        onOk={() => {
          const media = confirmGroupCall || "audio";
          setConfirmGroupCall(null);
          if (conv && !busy) groupCall?.startGroupCall({ conversationId, title: conv.title, media });
        }}
        okText="Start call"
        cancelText="Cancel"
        width={420}
        centered
        className="hdchat-modal hdchat-confirm"
        title={
          <div className="hdchat-modal-head">
            <span className="hdchat-modal-icon" aria-hidden="true">
              {confirmGroupCall === "video" ? <Video size={19} /> : <Phone size={19} />}
            </span>
            <span>
              <strong>Start a group {confirmGroupCall === "video" ? "video" : "voice"} call?</strong>
              <small>{conv?.title}</small>
            </span>
          </div>
        }
      >
        {conv && (
          <div className="hdchat-confirm-body">
            <div className="hdchat-confirm-people" aria-hidden="true">
              {conv.participants
                .filter((p) => p.id !== myId)
                .slice(0, 5)
                .map((p) => (
                  <ChatAvatar key={p.id} name={p.name} size={36} />
                ))}
              {conv.participants.length - 1 > 5 && <span className="hdchat-confirm-more">+{conv.participants.length - 6}</span>}
            </div>
            <p>
              Everyone in this group ({conv.participants.length - 1} {conv.participants.length - 1 === 1 ? "person" : "people"}) will be called.
            </p>
          </div>
        )}
      </Modal>

      <ChatInfoPanel
        open={infoOpen}
        onClose={closeInfo}
        conversation={conv}
        myId={myId}
        busy={!!busy}
        liveCall={!!(isGroup && liveRoom)}
        onCall={(media) => {
          setInfoOpen(false);
          startCall(media);
        }}
        onMessagePerson={onMessagePerson}
        container={overlayRoot}
      />
    </section>
  );
};

export default ConversationView;
