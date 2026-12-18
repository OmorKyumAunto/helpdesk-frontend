import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Modal, Tooltip, message as toast } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { ArrowDown, ArrowLeft, Check, ImageUp, Info, Mic, Paperclip, Phone, PhoneCall, Search, Send, Video } from "lucide-react";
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
  fileRefused,
  markFailed,
  mergeMessages,
  patchLocalFile,
  removeLocalMessage,
  messageEdited,
  prependMessages,
  seedMessages,
  setParticipants,
  setReactions,
  upsertMessage,
} from "../store/chatSlice";
import { IChatMessage, IConversation, IFileInfo, IFileMeta, IPin, IReaction, ITextMeta, IVoiceMeta } from "../types/chatTypes";
import { EditBar, PinnedBar, SearchPanel, SeenByModal } from "./ChatTools";
import { dayLabel, lastSeenText, newClientId, startsGroup } from "../utils/format";
import { VOICE_NOTES_ENABLED, rememberVoice, stopVoice } from "../utils/voice";
import {
  FileSendError,
  MAX_FILES_PER_SEND,
  SIGNED_OUT,
  cancelUpload,
  categoryOf,
  checkPick,
  completeUpload,
  jobDone,
  jobSwitch,
  prepareFile,
  rememberLocalFile,
  signedInAs,
  startUpload,
  uploadTo,
} from "../utils/files";
import SendPreview, { Picked } from "./SendPreview";
import { entryFirst, entryLast, groupAlbums } from "../utils/albums";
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
import { PRESENCE_CLASS, presenceText, type Presence } from "../utils/presence";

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
  /** a message to go to (a result of the search across all chats); `at` lets the same one be asked again */
  jumpToMessage?: { id: number; at: number } | null;
};

const EMPTY: IChatMessage[] = [];
const EMPTY_PINS: IPin[] = [];
// a chat opens with its latest 15 messages; scrolling up loads 15 older ones at a time
const PAGE = 15;

/** One file's place in a batch: settled once it is in the chat, refused, failed or stopped. */
type Turn = { promise: Promise<void>; done: boolean; settle: () => void };
const makeTurn = (): Turn => {
  let open = () => {};
  const turn: Turn = { promise: new Promise<void>((r) => (open = r)), done: false, settle: () => {} };
  turn.settle = () => {
    turn.done = true;
    open();
  };
  return turn;
};
/** A file never waits longer than this for the one before it (e.g. that one's check is retried later). */
const TURN_WAIT_MS = 120_000;

const ConversationView: React.FC<Props> = ({ conversationId, myId, onBack, onMessagePerson, overlayRoot, preview, windowControls, hidden = false, jumpToMessage = null }) => {
  const dispatch = useAppDispatch();
  const { data: convRes, isLoading: convLoading } = useGetChatConversationQuery(conversationId);
  const conv = convRes?.data;
  const messages = useAppSelector((s) => s.chat.messagesByConv[conversationId]) || EMPTY;
  const hasMore = useAppSelector((s) => s.chat.hasMoreByConv[conversationId]);
  const receipts = useAppSelector((s) => s.chat.receiptsByConv[conversationId]);
  const typingMap = useAppSelector((s) => s.chat.typingByConv[conversationId]);
  const onlineMap = useAppSelector((s) => s.chat.onlineMap);
  const presenceMap = useAppSelector((s) => s.chat.presenceMap);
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
  const [firstFetched, setFirstFetched] = useState(false); // the latest page has come (a search result waits for it)
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmGroupCall, setConfirmGroupCall] = useState<"audio" | "video" | null>(null);
  // one message, or every photo of an album
  const [forwarding, setForwarding] = useState<IChatMessage | IChatMessage[] | null>(null);
  const [replyTo, setReplyTo] = useState<IChatMessage | null>(null);
  const [editing, setEditing] = useState<IChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [seenBy, setSeenBy] = useState<IChatMessage | null>(null);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  const inputRef = useRef<TextAreaRef | null>(null);
  // my recordings, kept until the server has them (to send again after a failure)
  const voiceBlobs = useRef(new Map<string, Blob>());
  // files picked (or dropped, or pasted) and not sent yet; the text box is their caption
  const [picked, setPicked] = useState<Picked[]>([]);
  const [original, setOriginal] = useState(false);
  // text already typed in the message box becomes the first file's caption (and leaves the box once sent)
  const draftRef = useRef("");
  draftRef.current = draft;
  const draftInCaption = useRef(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);
  // my files on their way: kept to cancel or send again. Files sent together keep their order: each one
  // waits (`after`) until the one before it is in the chat, refused, failed or stopped (its `turn`).
  // `owner`: who was signed in when it was picked; its requests stop if someone else signs in, and signing
  // out stops it (utils/files resetFileState).
  const fileJobs = useRef(
    new Map<string, { file: File; original: boolean; owner: string; fileId?: string; abort?: AbortController; after?: Turn; turn: Turn }>()
  );
  const progressAt = useRef(new Map<string, number>());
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
        if (!cancelled) {
          setLoadingFirst(false);
          setFirstFetched(true);
        }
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
    setPicked((list) => {
      list.forEach((p) => p.thumb && URL.revokeObjectURL(p.thumb));
      return [];
    });
    setOriginal(false);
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
    if (m.kind === "file") return void deliverFile(m);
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

  /* ── photos, videos and files: picked → shown at once with progress → checked by the server → message ── */
  const addFiles = useCallback((list: File[] | FileList | null) => {
    const files = Array.from(list || []);
    if (!files.length) return;
    const ok: Picked[] = [];
    for (const file of files) {
      const problem = checkPick(file);
      if (problem) {
        toast.error(problem);
        continue;
      }
      const cat = categoryOf(file.name);
      ok.push({ key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`, file, thumb: cat === "image" || cat === "video" ? URL.createObjectURL(file) : undefined });
    }
    if (!ok.length) return;
    const typed = draftRef.current.trim().slice(0, 1000);
    setPicked((prev) => {
      const room = MAX_FILES_PER_SEND - prev.length;
      if (ok.length > room) toast.info(`Up to ${MAX_FILES_PER_SEND} files at a time.`);
      ok.slice(Math.max(0, room)).forEach((p) => p.thumb && URL.revokeObjectURL(p.thumb));
      const add = ok.slice(0, Math.max(0, room));
      if (!prev.length && typed && add[0]) {
        add[0] = { ...add[0], caption: typed };
        draftInCaption.current = true;
      }
      return [...prev, ...add];
    });
    setEditing(null);
  }, []);

  const setCaption = (key: string, caption: string) => setPicked((list) => list.map((p) => (p.key === key ? { ...p, caption } : p)));
  const setOnce = (key: string, once: boolean) => setPicked((list) => list.map((p) => (p.key === key ? { ...p, once } : p)));

  const removePicked = (key: string) =>
    setPicked((list) => {
      const p = list.find((x) => x.key === key);
      if (p?.thumb) URL.revokeObjectURL(p.thumb);
      const rest = list.filter((x) => x.key !== key);
      if (!rest.length) draftInCaption.current = false;
      return rest;
    });
  const clearPicked = () => {
    draftInCaption.current = false; // closed without sending: what was typed stays in the message box
    setPicked((list) => {
      list.forEach((p) => p.thumb && URL.revokeObjectURL(p.thumb));
      return [];
    });
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const patchFile = (clientId: string, patch: Partial<IFileInfo>, flags: { pending?: boolean; failed?: boolean } = {}) =>
    dispatch(patchLocalFile({ conversationId, clientId, patch, ...flags }));

  /** Sends one of my file messages: prepare (shrink, fingerprint), ask for a link, upload, then the check. */
  const deliverFile = async (m: IChatMessage) => {
    const clientId = m.client_id || "";
    const job = fileJobs.current.get(clientId);
    const meta = m.meta as IFileMeta | null;
    if (!job || !meta?.file) {
      toast.error("This file is no longer available. Pick it again.");
      return void dispatch(markFailed({ conversationId, clientId }));
    }
    job.abort = jobSwitch();
    const signal = job.abort.signal;
    // my turn: the file picked before this one is in the chat (or won't be); never more than 2 minutes
    const myTurn = async () => {
      if (job.after && !job.after.done) {
        patchFile(clientId, { phase: "waiting" });
        await Promise.race([job.after.promise, new Promise((r) => window.setTimeout(r, TURN_WAIT_MS))]);
      }
    };
    try {
      patchFile(clientId, { phase: "preparing", progress: 0, refused: undefined }, { pending: true, failed: false });
      const prepared = await prepareFile(job.file, { original: job.original });
      if (signal.aborted) return;
      const once = !!meta.file.view_once;
      patchFile(clientId, { name: prepared.name, size: prepared.blob.size, mime: prepared.mime, width: prepared.width, height: prepared.height, duration_ms: prepared.duration_ms, preview: once ? undefined : prepared.preview });
      const details = {
        name: prepared.name,
        size: prepared.blob.size,
        sha256: prepared.sha256,
        caption: meta.caption || undefined,
        reply_to: meta.reply_to?.id,
        client_id: clientId,
        // a view-once photo carries no little preview (it would show the photo)
        ...(once ? { view_once: true } : { preview: prepared.preview }),
        width: prepared.width,
        height: prepared.height,
        duration_ms: prepared.duration_ms,
      };
      let started = await startUpload(conversationId, { ...details, hold: !!job.after && !job.after.done }, job.owner);
      if (started.status === "duplicate") {
        // a file I sent before: it goes in at once, so only when it's its turn
        await myTurn();
        if (signal.aborted) return;
        started = await startUpload(conversationId, details, job.owner);
      }
      if (started.status === "clean" && started.message) {
        // the same file was sent before: no upload needed
        job.turn.settle();
        jobDone(job.abort);
        fileJobs.current.delete(clientId);
        if (meta.file.local_url) rememberLocalFile(started.file_id, meta.file.local_url);
        dispatch(upsertMessage({ message: { ...started.message, pending: false, failed: false } }));
        return;
      }
      job.fileId = started.file_id;
      if (meta.file.local_url) rememberLocalFile(started.file_id, meta.file.local_url);
      patchFile(clientId, { id: started.file_id, phase: "uploading", progress: 0 });
      if (!started.upload) throw new FileSendError("The file couldn't be sent.", 500);
      await uploadTo(
        started.upload,
        prepared.blob,
        (fraction) => {
          // at most ~8 redraws a second while uploading
          const now = Date.now();
          if (fraction < 1 && now - (progressAt.current.get(clientId) || 0) < 120) return;
          progressAt.current.set(clientId, now);
          patchFile(clientId, { progress: fraction });
        },
        signal
      );
      await myTurn();
      if (signal.aborted) return;
      patchFile(clientId, { phase: "checking", progress: 1 });
      const done = await completeUpload(started.file_id, job.owner);
      if (done.status === "blocked") dispatch(fileRefused({ conversationId, clientId, reason: done.reason || "This file can't be sent." }));
      if (done.status !== "checking") {
        job.turn.settle();
        jobDone(job.abort);
      }
      // otherwise the message arrives (chat:message) once the server has checked it, or a refusal (chat:file-status);
      // in case the live connection drops a refusal, the server is asked again now and then
      if (done.status === "checking") void watchCheck(clientId, started.file_id);
    } catch (e) {
      const err = e as FileSendError;
      // stopped (cancel, or signed out): nothing to say
      if (signal.aborted || err.status === SIGNED_OUT) return;
      job.turn.settle();
      jobDone(job.abort);
      if (err.status === 422 || err.status === 413) {
        dispatch(fileRefused({ conversationId, clientId, reason: err.message }));
      } else {
        toast.error(err.message || "The file couldn't be sent.");
        patchFile(clientId, { phase: undefined }, { pending: false, failed: true });
      }
    }
  };

  /** Asks the server where my file stands a few times while it is checked (5 s … 2 min), for a refusal sent
   *  while this page's connection was down. (A file that went through arrives with the catch-up on reconnect.) */
  const watchCheck = async (clientId: string, fileId: string) => {
    for (const wait of [5, 15, 30, 60, 120]) {
      await new Promise((r) => window.setTimeout(r, wait * 1000));
      const job = fileJobs.current.get(clientId);
      if (!job || job.turn.done || job.abort?.signal.aborted) return;
      try {
        const now = await completeUpload(fileId, job.owner);
        if (now.status === "blocked") {
          job.turn.settle();
          jobDone(job.abort);
          fileJobs.current.delete(clientId);
          dispatch(fileRefused({ conversationId, clientId, reason: now.reason || "This file can't be sent." }));
          return;
        }
        if (now.status === "clean") return;
      } catch {
        /* try again later */
      }
    }
  };

  /** Stops one of my files on its way (before it becomes a message). */
  const cancelFile = useCallback(
    (m: IChatMessage) => {
      const clientId = m.client_id || "";
      const job = fileJobs.current.get(clientId);
      job?.abort?.abort();
      job?.turn.settle();
      if (job?.fileId) void cancelUpload(job.fileId, job.owner);
      fileJobs.current.delete(clientId);
      dispatch(removeLocalMessage({ conversationId, clientId }));
    },
    [conversationId, dispatch]
  );

  const sendFiles = () => {
    if (!myId || !picked.length) return;
    const now = Date.now();
    const owner = signedInAs();
    let before: Turn | undefined;
    picked.forEach((p, i) => {
      const clientId = newClientId();
      const cat = categoryOf(p.file.name);
      const turn = makeTurn();
      fileJobs.current.set(clientId, { file: p.file, original, owner, after: before, turn });
      before = turn;
      const local: IChatMessage = {
        id: -(now + i),
        conversation_id: conversationId,
        sender_id: myId,
        sender_name: "You",
        kind: "file",
        body: null,
        meta: {
          file: {
            id: "",
            name: p.file.name,
            size: p.file.size,
            mime: p.file.type,
            category: cat,
            local_url: cat === "image" || cat === "video" ? p.thumb : undefined,
            phase: "preparing",
            progress: 0,
            ...(p.once && cat === "image" && !isGroup ? { view_once: true } : {}),
          },
          // each file its own caption; the reply goes with the first file
          ...(p.caption?.trim() ? { caption: p.caption.trim() } : {}),
          ...(i === 0 && replyTo ? { reply_to: replyRefOf(replyTo) } : {}),
        },
        client_id: clientId,
        created_at: new Date(now + i).toISOString(),
        deleted: false,
        pending: true,
      };
      dispatch(upsertMessage({ message: local }));
      void deliverFile(local);
    });
    stick.current = true;
    setPicked([]); // the previews now belong to the messages
    setOriginal(false);
    if (draftInCaption.current) setDraft("");
    draftInCaption.current = false;
    setReplyTo(null);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  /* drag files onto the chat, or paste a screenshot */
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e) || (conv && !conv.is_member)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (conv && !conv.is_member) return;
      addFiles(e.dataTransfer.files);
    },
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
    if (picked.length) return sendFiles();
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

  // a message found by the search across all chats: go there once the chat's first messages are on screen
  const jumpedTo = useRef(0);
  useEffect(() => {
    if (!jumpToMessage || jumpedTo.current === jumpToMessage.at || !firstFetched || !messages.length) return;
    const want = jumpToMessage;
    const t = window.setTimeout(() => {
      jumpedTo.current = want.at;
      stick.current = false; // stay at the message, not the newest one
      void jumpTo(want.id);
    }, 80);
    return () => window.clearTimeout(t);
  }, [jumpToMessage, firstFetched, messages.length, jumpTo]);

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

  // my file is in the chat (the next one picked with it may go), or the server refused it: it says why (and it isn't retried)
  useEffect(() => {
    const onMessage = ({ message }: { message: IChatMessage }) => {
      if (message?.kind !== "file" || !message.client_id || message.conversation_id !== conversationId) return;
      const job = fileJobs.current.get(message.client_id);
      if (!job) return;
      job.turn.settle();
      jobDone(job.abort);
      fileJobs.current.delete(message.client_id);
    };
    const onStatus = (e: { conversation_id: number; client_id: string | null; status: string; reason: string | null }) => {
      if (e.conversation_id !== conversationId || !e.client_id || e.status === "clean") return;
      const job = fileJobs.current.get(e.client_id);
      job?.turn.settle();
      jobDone(job?.abort);
      fileJobs.current.delete(e.client_id);
      dispatch(fileRefused({ conversationId, clientId: e.client_id, reason: e.reason || "This file can't be sent." }));
    };
    socket.on("chat:message", onMessage);
    socket.on("chat:file-status", onStatus);
    return () => {
      socket.off("chat:message", onMessage);
      socket.off("chat:file-status", onStatus);
    };
  }, [conversationId, dispatch]);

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
  const otherState: Presence = otherId ? presenceMap[otherId] || "offline" : "offline";
  const subtitle = (() => {
    if (!conv) {
      // details still loading: what the chat list already knows
      if (!preview) return "";
      if (isGroup) return `${preview.member_count} members`;
      if (otherState !== "offline") return presenceText(otherState);
      return otherId && lastSeenMap[otherId] ? lastSeenText(lastSeenMap[otherId]) : "";
    }
    if (typingNames.length) {
      return isGroup
        ? `${typingNames.slice(0, 2).join(", ")}${typingNames.length > 2 ? " and others" : ""} typing…`
        : "typing…";
    }
    if (isGroup) {
      const active = conv.participants.filter((p) => p.id !== myId && onlineMap[p.id]).length;
      return `${conv.participants.length} members${active ? ` · ${active} active` : ""}`;
    }
    if (otherState !== "offline") return presenceText(otherState);
    return lastSeenText(otherId ? lastSeenMap[otherId] ?? other?.last_seen_at : null);
  })();

  const firstLoad = (loadingFirst || convLoading) && !messages.length;
  const entries = useMemo(() => groupAlbums(messages), [messages]);

  return (
    <section className="hdchat-conv" aria-label={conv ? `Chat with ${conv.title}` : "Chat"} {...dropHandlers}>
      {dragging && (
        <div className="hdchat-drop" aria-hidden="true">
          <ImageUp size={34} strokeWidth={1.6} />
          <strong>Drop to send</strong>
          <span>Photos, videos and files up to 25 MB</span>
        </div>
      )}
      <header className="hdchat-conv-head">
        <button type="button" className="hdchat-icon-btn hdchat-round hdchat-back" onClick={onBack} aria-label="Back to chats">
          <ArrowLeft size={19} />
        </button>
        <button type="button" className="hdchat-conv-who" onClick={() => setInfoOpen((v) => !v)} aria-label="Chat details" aria-expanded={infoOpen}>
          <ChatAvatar name={headTitle} group={isGroup} userId={otherId} conversationId={conversationId} size={46} />
          <span className="hdchat-conv-text">
            <span className="hdchat-conv-title">{headTitle}</span>
            <span className={`hdchat-conv-sub${typingNames.length ? " is-typing" : ""}${!isGroup && !typingNames.length ? PRESENCE_CLASS[otherState] : ""}`}>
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

      {/* the thread and the message box; picked files cover both with their preview */}
      <div className="hdchat-body">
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
            entries.map((entry, i) => {
              // a single message, or an album (several photos sent together) drawn as one bubble
              const m = entryFirst(entry);
              const end = entryLast(entry);
              const album = entry.kind === "album" ? entry.items : undefined;
              const prev = i > 0 ? entryLast(entries[i - 1]) : undefined;
              const next = i < entries.length - 1 ? entryFirst(entries[i + 1]) : undefined;
              const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
              const nextNewDay = !next || new Date(next.created_at).toDateString() !== new Date(end.created_at).toDateString();
              const mine = m.sender_id === myId;
              const tick: Tick = !mine ? "sent" : album?.some((x) => x.pending || x.id < 0) ? "pending" : tickFor(end);
              return (
                <React.Fragment key={m.client_id && m.id < 0 ? m.client_id : m.id}>
                  {newDay && (
                    <div className="hdchat-day" role="separator">
                      <span>{dayLabel(m.created_at)}</span>
                    </div>
                  )}
                  <MessageBubble
                    m={m}
                    album={album}
                    mine={mine}
                    isGroup={!!isGroup}
                    first={newDay || startsGroup(prev, m)}
                    last={nextNewDay || !next || startsGroup(end, next)}
                    tick={tick}
                    onDelete={remove}
                    onForward={setForwarding}
                    onRetry={retry}
                    myId={myId}
                    onReply={startReply}
                    onReact={react}
                    onJump={jumpTo}
                    nameOf={nameOf}
                    onEdit={conv?.is_member ? startEdit : undefined}
                    onPin={conv?.is_member && (m.kind === "text" || m.kind === "voice" || m.kind === "file") ? pin : undefined}
                    onCancelFile={cancelFile}
                    pinned={album ? album.some((x) => pinnedIds.has(x.id)) : pinnedIds.has(m.id)}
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
          {editing ? <EditBar m={editing} onCancel={cancelEdit} /> : replyTo && !picked.length && <ReplyBar m={replyTo} myId={myId} onCancel={() => setReplyTo(null)} />}
          {recorder.recording ? (
            <RecordingBar elapsed={recorder.elapsed} live={recorder.live} onCancel={recorder.cancel} onSend={() => void sendRecording()} />
          ) : (
          <>
          {!editing && (
            <Tooltip title="Send photos, videos or files">
              <button type="button" className="hdchat-attach" onClick={() => fileInput.current?.click()} aria-label="Attach photos, videos or files">
                <Paperclip size={20} strokeWidth={1.9} />
              </button>
            </Tooltip>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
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
            onPaste={(e) => {
              // a pasted screenshot (or copied files) opens the send preview
              const files = Array.from(e.clipboardData?.files || []);
              if (!files.length || editing) return;
              e.preventDefault();
              addFiles(files);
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

      {picked.length > 0 && (
        <SendPreview
          items={picked}
          hd={original}
          onHd={setOriginal}
          onCaption={setCaption}
          onRemove={removePicked}
          onClose={clearPicked}
          onAddMore={() => fileInput.current?.click()}
          onAddFiles={addFiles}
          onSend={sendFiles}
          canAddMore={picked.length < MAX_FILES_PER_SEND}
          canViewOnce={!isGroup}
          onOnce={setOnce}
          reply={replyTo ? <ReplyBar m={replyTo} myId={myId} onCancel={() => setReplyTo(null)} /> : undefined}
        />
      )}
      </div>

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
        onShowInChat={(id) => {
          setInfoOpen(false);
          void jumpTo(id);
        }}
        container={overlayRoot}
      />
    </section>
  );
};

export default ConversationView;
