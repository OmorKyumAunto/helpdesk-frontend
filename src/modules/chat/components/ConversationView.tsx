import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Modal, Tooltip, message as toast } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { ArrowDown, ArrowLeft, Check, Info, Mic, Phone, PhoneCall, Search, Send, Video } from "lucide-react";
import { socket } from "../../../hooks/socket";
import { useAppDispatch, useAppSelector } from "../../../app/store/store";
import {
  chatEndPoint,
  useDeleteChatMessageMutation,
  useEditChatMessageMutation,
  useGetChatConversationQuery,
  useLazyGetChatMessagesQuery,
  usePinChatMessageMutation,
  useReactChatMessageMutation,
  useSendChatMessageMutation,
  useSendChatVoiceMutation,
} from "../api/chatEndPoints";
import {
  markFailed,
  mergeMessages,
  messageEdited,
  prependMessages,
  seedMessages,
  setParticipants,
  setReactions,
  upsertMessage,
} from "../store/chatSlice";
import { IChatMessage, IConversation, IPin, IReaction, ITextMeta, IVoiceMeta } from "../types/chatTypes";
import { EditBar, PinnedBar, SearchPanel, SeenByModal } from "./ChatTools";
import { dayLabel, lastSeenText, newClientId, startsGroup } from "../utils/format";
import { VOICE_NOTES_ENABLED, rememberVoice, stopVoice } from "../utils/voice";
import { useVoiceRecorder } from "../hooks/useVoiceRecorder";
import { RecordingBar, ReplyBar, myReaction, replyRefOf, withMine } from "./MessageExtras";
import { useCall } from "../../calls/CallProvider";
import { inGroupCall, useGroupCall } from "../../calls/GroupCallProvider";
import ChatAvatar from "./ChatAvatar";
import { MessagesSkeleton, RingSpinner } from "./Loading";
import MessageBubble, { Tick } from "./MessageBubble";
import ForwardModal from "./ForwardModal";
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
const EMPTY_PINS: IPin[] = [];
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
  const [sendVoiceRest] = useSendChatVoiceMutation();
  const [reactRest] = useReactChatMessageMutation();
  const [deleteMessage] = useDeleteChatMessageMutation();
  const [editRest] = useEditChatMessageMutation();
  const [pinRest] = usePinChatMessageMutation();
  const call = useCall();
  const groupCall = useGroupCall();

  const [draft, setDraft] = useState("");
  const [loadingFirst, setLoadingFirst] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmGroupCall, setConfirmGroupCall] = useState<"audio" | "video" | null>(null);
  const [forwarding, setForwarding] = useState<IChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<IChatMessage | null>(null);
  const [editing, setEditing] = useState<IChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [seenBy, setSeenBy] = useState<IChatMessage | null>(null);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  const inputRef = useRef<TextAreaRef | null>(null);
  // my recordings, kept until the server has them (to send again after a failure)
  const voiceBlobs = useRef(new Map<string, Blob>());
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
    setReplyTo(null);
    setEditing(null);
    setSearchOpen(false);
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
    if (m.kind === "voice") return deliverVoice(m);
    const body = m.body || "";
    const clientId = m.client_id || newClientId();
    const replyId = (m.meta as ITextMeta | null)?.reply_to?.id;
    const fail = () => dispatch(markFailed({ conversationId, clientId }));
    if (socket.connected) {
      socket.timeout(10000).emit(
        "chat:send",
        { conversation_id: conversationId, body, client_id: clientId, reply_to: replyId },
        (err: unknown, res?: { ok: boolean; message?: IChatMessage | string }) => {
          if (err || !res?.ok || typeof res.message !== "object") {
            if (res && !res.ok && typeof res.message === "string") toast.error(res.message);
            return fail();
          }
          dispatch(upsertMessage({ message: { ...res.message, pending: false, failed: false } }));
        }
      );
    } else {
      sendRest({ conversationId, body, client_id: clientId, reply_to: replyId })
        .unwrap()
        .then((res) => res.data && dispatch(upsertMessage({ message: { ...res.data, pending: false, failed: false } })))
        .catch(fail);
    }
  };

  const deliverVoice = (m: IChatMessage) => {
    const clientId = m.client_id || newClientId();
    const meta = m.meta as IVoiceMeta | null;
    const blob = voiceBlobs.current.get(clientId);
    const fail = (text?: string) => {
      if (text) toast.error(text);
      dispatch(markFailed({ conversationId, clientId }));
    };
    if (!blob || !meta?.voice) return fail("This recording is no longer available.");
    const form = new FormData();
    const ext = blob.type.includes("webm") ? "webm" : blob.type.includes("ogg") ? "ogg" : "m4a";
    form.append("file", blob, `voice.${ext}`);
    form.append("duration_ms", String(meta.voice.duration_ms));
    if (meta.voice.waveform?.length) form.append("waveform", JSON.stringify(meta.voice.waveform));
    form.append("client_id", clientId);
    if (meta.reply_to) form.append("reply_to", String(meta.reply_to.id));
    sendVoiceRest({ conversationId, form })
      .unwrap()
      .then((res) => {
        if (!res.data) return fail();
        if (meta.voice.local_url) rememberVoice(res.data.id, meta.voice.local_url);
        voiceBlobs.current.delete(clientId);
        dispatch(upsertMessage({ message: { ...res.data, pending: false, failed: false } }));
      })
      .catch((e: { data?: { message?: string } }) => fail(e?.data?.message || "Voice message not sent."));
  };

  /* ── editing one of my texts: the composer holds it until saved (shown at once, put back on failure) ── */
  const startEdit = useCallback((m: IChatMessage) => {
    setReplyTo(null);
    setEditing(m);
    setDraft(m.body || "");
    window.setTimeout(() => {
      const el = inputRef.current?.resizableTextArea?.textArea;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    }, 0);
  }, []);

  const cancelEdit = () => {
    setEditing(null);
    setDraft("");
  };

  const saveEdit = (m: IChatMessage) => {
    const body = draft.trim();
    if (!body) return;
    setEditing(null);
    setDraft("");
    if (body === (m.body || "").trim()) return;
    dispatch(messageEdited({ ...m, body, edited_at: new Date().toISOString() }));
    editRest({ id: m.id, body })
      .unwrap()
      .then((res) => res.data && dispatch(messageEdited(res.data)))
      .catch((e: { data?: { message?: string } }) => {
        dispatch(messageEdited(m));
        toast.error(e?.data?.message || "Couldn't edit the message.");
      });
  };

  const send = () => {
    if (editing) return saveEdit(editing);
    const body = draft.trim();
    if (!body || !myId) return;
    const local: IChatMessage = {
      id: -Date.now(),
      conversation_id: conversationId,
      sender_id: myId,
      sender_name: "You",
      kind: "text",
      body,
      meta: replyTo ? { reply_to: replyRefOf(replyTo) } : null,
      client_id: newClientId(),
      created_at: new Date().toISOString(),
      deleted: false,
      pending: true,
    };
    stick.current = true;
    dispatch(upsertMessage({ message: local }));
    setDraft("");
    setReplyTo(null);
    if (typingStop.current) window.clearTimeout(typingStop.current);
    typingSent.current = 0;
    emitTyping(false);
    deliver(local);
  };

  /* ── voice messages: click the mic, talk, send (or throw away) ── */
  const sendRecording = async () => {
    const rec = await recorder.stop();
    if (!rec || !myId) return;
    if (rec.durationMs < 1000) {
      toast.info("Too short. Keep talking a little longer.");
      return;
    }
    const clientId = newClientId();
    voiceBlobs.current.set(clientId, rec.blob);
    const local: IChatMessage = {
      id: -Date.now(),
      conversation_id: conversationId,
      sender_id: myId,
      sender_name: "You",
      kind: "voice",
      body: null,
      meta: {
        voice: { mime: rec.mime, duration_ms: rec.durationMs, size: rec.blob.size, waveform: rec.waveform, local_url: URL.createObjectURL(rec.blob) },
        ...(replyTo ? { reply_to: replyRefOf(replyTo) } : {}),
      },
      client_id: clientId,
      created_at: new Date().toISOString(),
      deleted: false,
      pending: true,
    };
    stick.current = true;
    dispatch(upsertMessage({ message: local }));
    setReplyTo(null);
    deliverVoice(local);
  };
  const sendRecordingRef = useRef(sendRecording);
  sendRecordingRef.current = sendRecording;
  const recorder = useVoiceRecorder(() => void sendRecordingRef.current()); // at 5 minutes it sends itself

  const startRecording = async () => {
    if (busy) {
      toast.info("You can't record during a call.");
      return;
    }
    stopVoice();
    const problem = await recorder.start();
    if (problem) toast.error(problem);
  };

  // a recording or a voice message playing doesn't carry over to another chat
  useEffect(
    () => () => {
      recorder.cancel();
      stopVoice();
    },
    [conversationId, recorder.cancel]
  );

  /* ── replies ── */
  const startReply = useCallback((m: IChatMessage) => {
    setReplyTo(m);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  // Shows a message (a quoted, pinned or found one) and highlights it. One that isn't loaded yet is
  // loaded first, with everything between it and the messages already on screen.
  const jumpTo = useCallback(
    async (id: number) => {
      const find = () => scrollRef.current?.querySelector<HTMLElement>(`#hdchat-m-${id}`) || null;
      let el = find();
      if (!el) {
        const first = messagesRef.current.find((m) => m.id > 0);
        if (!first || id >= first.id) {
          toast.info("That message isn't available any more.");
          return;
        }
        const hide = toast.loading("Finding the message…", 0);
        try {
          const res = await fetchMessages({ conversationId, beforeId: first.id, fromId: id, limit: 500 }).unwrap();
          stick.current = false; // stay at the message, not the newest one
          if (res.data) dispatch(mergeMessages({ conversationId, messages: res.data.messages }));
        } catch {
          toast.error("Couldn't load that part of the chat.");
          return;
        } finally {
          hide();
        }
        // wait for it to be drawn
        await new Promise((r) => window.setTimeout(r, 60));
        el = find();
        if (!el) {
          toast.info("That message isn't available any more.");
          return;
        }
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("is-flash");
      void el.offsetWidth; // restart the highlight
      el.classList.add("is-flash");
      const flashed = el;
      window.setTimeout(() => flashed.classList.remove("is-flash"), 1600);
    },
    [conversationId, dispatch, fetchMessages]
  );

  /* ── pins: up to 3 per chat; anyone in it can pin or unpin ── */
  const pins: IPin[] = conv?.pins || EMPTY_PINS;
  const pinnedIds = useMemo(() => new Set(pins.map((p) => p.message_id)), [pins]);
  const pin = useCallback(
    (m: IChatMessage | number, pinned: boolean) => {
      const id = typeof m === "number" ? m : m.id;
      pinRest({ id, pinned })
        .unwrap()
        .then((res) => {
          if (!res.data) return;
          const next = res.data.pins;
          dispatch(
            chatEndPoint.util.updateQueryData("getChatConversation", conversationId, (draft) => {
              if (draft.data) draft.data.pins = next;
            })
          );
          if (pinned && pins.length >= 3 && !pins.some((p) => p.message_id === id)) toast.info("Pinned. The oldest pin was removed (3 at most).");
        })
        .catch((e: { data?: { message?: string } }) => toast.error(e?.data?.message || (pinned ? "Couldn't pin the message." : "Couldn't unpin the message.")));
    },
    [conversationId, dispatch, pinRest, pins]
  );

  /* ── reactions: shown at once, then confirmed (or put back) ── */
  const react = useCallback(
    (m: IChatMessage, emoji: string) => {
      if (!myId || m.id < 0) return;
      const before: IReaction[] = m.reactions || [];
      const next = myReaction(m, myId) === emoji ? null : emoji;
      const put = (reactions: IReaction[]) => dispatch(setReactions({ conversation_id: conversationId, message_id: m.id, reactions }));
      put(withMine(before, myId, next));
      const viaRest = () =>
        reactRest({ id: m.id, emoji: next })
          .unwrap()
          .then((res) => res.data && put(res.data.reactions))
          .catch((e: { data?: { message?: string } }) => {
            put(before);
            toast.error(e?.data?.message || "Couldn't react. Try again.");
          });
      if (!socket.connected) return void viaRest();
      socket.timeout(8000).emit(
        "chat:react",
        { message_id: m.id, emoji: next || "" },
        (err: unknown, res?: { ok: boolean; reactions?: IReaction[]; message?: string }) => {
          if (!err && res?.ok && res.reactions) return put(res.reactions);
          if (res && !res.ok) {
            put(before);
            toast.error(res.message || "Couldn't react. Try again.");
            return;
          }
          void viaRest();
        }
      );
    },
    [conversationId, dispatch, myId, reactRest]
  );

  const nameOf = useCallback(
    (id: number) => conv?.participants.find((p) => p.id === id)?.name || "Someone",
    [conv?.participants]
  );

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
          <ChatAvatar name={headTitle} group={isGroup} userId={otherId} conversationId={conversationId} size={46} />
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
          {/* a one-to-one chat searches from the contact info; groups keep the button here */}
          {isGroup && (
            <Tooltip title="Search in this chat">
              <button
                type="button"
                className={`hdchat-icon-btn hdchat-round hdchat-soft${searchOpen ? " is-on" : ""}`}
                onClick={() => setSearchOpen((v) => !v)}
                disabled={!conv}
                aria-label="Search in this chat"
                aria-expanded={searchOpen}
              >
                <Search size={18} />
              </button>
            </Tooltip>
          )}
          <Tooltip title={isGroup ? "Group info" : "Contact info"}>
            <button type="button" className={`hdchat-icon-btn hdchat-round hdchat-soft${infoOpen ? " is-on" : ""}`} onClick={() => setInfoOpen((v) => !v)} aria-label="Chat details" aria-expanded={infoOpen}>
              <Info size={19} />
            </button>
          </Tooltip>
        </div>
        {windowControls}
      </header>

      {searchOpen && (
        <SearchPanel
          conversationId={conversationId}
          myId={myId}
          onClose={() => setSearchOpen(false)}
          onJump={(id) => {
            setSearchOpen(false);
            void jumpTo(id);
          }}
        />
      )}
      {!searchOpen && pins.length > 0 && (
        <PinnedBar pins={pins} myId={myId} canUnpin={!!conv?.is_member} onJump={(id) => void jumpTo(id)} onUnpin={(id) => pin(id, false)} />
      )}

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
              <ChatAvatar name={conv?.title} group={isGroup} userId={otherId} conversationId={conversationId} size={64} />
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
                    onForward={setForwarding}
                    onRetry={retry}
                    myId={myId}
                    onReply={startReply}
                    onReact={react}
                    onJump={jumpTo}
                    nameOf={nameOf}
                    onEdit={conv?.is_member ? startEdit : undefined}
                    onPin={conv?.is_member && (m.kind === "text" || m.kind === "voice") ? pin : undefined}
                    pinned={pinnedIds.has(m.id)}
                    onInfo={isGroup ? setSeenBy : undefined}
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
        <div className={`hdchat-composer${replyTo || editing ? " has-reply" : ""}`}>
          {editing ? <EditBar m={editing} onCancel={cancelEdit} /> : replyTo && <ReplyBar m={replyTo} myId={myId} onCancel={() => setReplyTo(null)} />}
          {recorder.recording ? (
            <RecordingBar elapsed={recorder.elapsed} live={recorder.live} onCancel={recorder.cancel} onSend={() => void sendRecording()} />
          ) : (
          <>
          <Input.TextArea
            ref={inputRef}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && editing) {
                e.preventDefault();
                e.stopPropagation();
                cancelEdit();
              } else if (e.key === "Escape" && replyTo) {
                e.preventDefault();
                setReplyTo(null);
              }
            }}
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
          {editing ? (
            <button type="button" className="hdchat-send" onClick={send} disabled={!draft.trim()} aria-label="Save changes">
              <Check size={21} strokeWidth={2} />
            </button>
          ) : draft.trim() || !VOICE_NOTES_ENABLED ? (
            <button type="button" className="hdchat-send" onClick={send} disabled={!draft.trim()} aria-label="Send">
              <Send size={20} strokeWidth={1.8} />
            </button>
          ) : (
            <Tooltip title="Record a voice message">
              <button type="button" className="hdchat-send" onClick={() => void startRecording()} aria-label="Record a voice message">
                <Mic size={21} strokeWidth={1.8} />
              </button>
            </Tooltip>
          )}
          </>
          )}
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
                  <ChatAvatar key={p.id} name={p.name} userId={p.id} size={36} />
                ))}
              {conv.participants.length - 1 > 5 && <span className="hdchat-confirm-more">+{conv.participants.length - 6}</span>}
            </div>
            <p>
              Everyone in this group ({conv.participants.length - 1} {conv.participants.length - 1 === 1 ? "person" : "people"}) will be called.
            </p>
          </div>
        )}
      </Modal>

      <ForwardModal message={forwarding} onClose={() => setForwarding(null)} />
      <SeenByModal message={seenBy} onClose={() => setSeenBy(null)} />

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
        onSearch={() => {
          setInfoOpen(false);
          setSearchOpen(true);
        }}
        onMessagePerson={onMessagePerson}
        container={overlayRoot}
      />
    </section>
  );
};

export default ConversationView;
