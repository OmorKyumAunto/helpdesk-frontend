import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { ChatsCircle } from "@phosphor-icons/react";
import { socket } from "../../hooks/socket";
import { INBOX_PAGE, useGetChatInboxQuery, useGetChatMeQuery, useGetChatUnreadQuery } from "./api/chatEndPoints";
import { IChatMessage, IConversation } from "./types/chatTypes";
import ChatAvatar from "./components/ChatAvatar";
import ChatHead from "./components/ChatHead";
import { WindowActions } from "./components/WindowControls";
import ChatPage from "./pages/ChatPage";
import "./chatPanel.css";

/* The messenger inside the app: a round button in the same glass style as the AI Assistant capsule,
   just to its left (AIAssistantDock sets --ai-dock-space, see chatPanel.css), that opens the chat in a
   floating window over the current page. Anything can open it with openChatPanel().

   The window can be minimised, expanded and closed (WindowControls). Minimising a chat hides the
   window (it stays in the page, so that chat and a half-typed message are still there) and puts the
   chat in a stack of oval pills above the button and the AI capsule (ChatHead: name, designation,
   or a new message), the last three minimised, the latest on top (a new message brings its chat to
   the top too); a pill reopens its chat. A head goes away with its own ✕, or when that chat is closed with the
   window's ✕ (a click outside or Esc only hides the window). Expanded, the window fills the page. Closing it (✕, the round button, Esc, or a click
   anywhere outside the window) shuts it. */

const OPEN_EVENT = "hdchat:open";

/** Opens the in-app messenger, optionally on a given chat. */
export const openChatPanel = (conversationId?: number) =>
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { conversationId } }));

type Preview = { message: IChatMessage; at: number };
type Mode = "closed" | "open" | "minimized";
const HEADS = 3; // minimised chats shown above the button

// Esc closes these first (a dialog, a menu, the chat details pane), not the window
const OPEN_LAYERS =
  ".ant-modal-wrap:not([style*='display: none']), .ant-drawer-open, .ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden), .hdchat-info";
// clicks on these don't close the window: the button itself, the message preview, the minimised pill,
// the call cards, and antd pop-ups that aren't part of the messenger (e.g. a page dialog or a toast)
const KEEP_OPEN =
  ".hdchat-launcher, .hdchat-preview, .hdchat-heads, .callcard, .vstage, .hdcall-devices, .ant-modal-root, .ant-message, .ant-notification, .ant-image-preview-root, .ant-tooltip";

const ChatPanel: React.FC = () => {
  const [mode, setMode] = useState<Mode>("closed");
  const open = mode === "open";
  const [maximized, setMaximized] = useState(false);
  const [activeChat, setActiveChat] = useState<IConversation | null>(null);
  const activeRef = useRef(activeChat);
  activeRef.current = activeChat;
  const [heads, setHeads] = useState<IConversation[]>([]); // minimised chats, newest first
  const headsRef = useRef(heads);
  headsRef.current = heads;
  // the newest chats (for minimised chats and new-message previews): the same first page the list shows
  const { data: inboxRes } = useGetChatInboxQuery({ limit: INBOX_PAGE });
  const [target, setTarget] = useState<{ id: number; at: number } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  // set by any pointer-down inside the window, including its menus and dialogs: React passes
  // those through portals to the window's handler, so they count as inside
  const pressedInside = useRef<Event | null>(null);
  const { data: unreadRes } = useGetChatUnreadQuery();
  const { data: meRes } = useGetChatMeQuery();
  const unread = unreadRes?.data?.unread_conversations || 0;
  const myId = meRes?.data?.id ?? null;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;

  const close = useCallback(() => {
    setMode("closed");
    setMaximized(false);
  }, []);

  const windowActions = useMemo<WindowActions>(
    () => ({
      maximized,
      onMinimize: () => {
        const chat = activeRef.current;
        if (chat) setHeads((h) => [chat, ...h.filter((x) => x.id !== chat.id)].slice(0, HEADS));
        setMode("minimized");
      },
      onToggleMaximize: () => setMaximized((v) => !v),
      // the window's ✕ closes this chat for good: it no longer waits as a head either
      onClose: () => {
        const chat = activeRef.current;
        if (chat) setHeads((h) => h.filter((x) => x.id !== chat.id));
        close();
      },
    }),
    [maximized, close],
  );

  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ conversationId?: number }>).detail?.conversationId;
      if (id) setTarget({ id, at: Date.now() });
      setPreview(null);
      setMode("open");
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // heads take the room above the button: the message preview sits above them (chatPanel.css)
  const headCount = open ? 0 : heads.length;
  useEffect(() => {
    document.documentElement.style.setProperty("--hdchat-heads", String(headCount));
  }, [headCount]);
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty("--hdchat-heads");
    },
    [],
  );

  // a new message while the window is closed or minimised: a short preview beside the button
  useEffect(() => {
    let timer: number | null = null;
    const onMessage = ({ message }: { message: IChatMessage }) => {
      if (openRef.current || message.kind !== "text" || message.sender_id === myIdRef.current) return;
      // a minimised chat shows its new message in its own pill, which moves to the top
      if (headsRef.current.some((h) => h.id === message.conversation_id)) {
        setHeads((list) => {
          const i = list.findIndex((h) => h.id === message.conversation_id);
          return i > 0 ? [list[i], ...list.slice(0, i), ...list.slice(i + 1)] : list;
        });
        return;
      }
      setPreview({ message, at: Date.now() });
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setPreview(null), 6000);
    };
    socket.on("chat:message", onMessage);
    return () => {
      if (timer) window.clearTimeout(timer);
      socket.off("chat:message", onMessage);
    };
  }, []);

  // a click outside the window closes it
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (pressedInside.current === e) return;
      const target = e.target;
      if (!(target instanceof Element) || !target.isConnected || target.closest(KEEP_OPEN)) return;
      close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  // lets the page step aside while the messenger fills the screen (see chatPanel.css)
  useEffect(() => {
    document.body.classList.toggle("hdchat-panel-open", open);
    document.body.classList.toggle("hdchat-panel-max", open && maximized);
    return () => {
      document.body.classList.remove("hdchat-panel-open");
      document.body.classList.remove("hdchat-panel-max");
    };
  }, [open, maximized]);

  // Esc closes the window (but not while one of its dialogs, menus or the chat details pane is open)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(OPEN_LAYERS)) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const minimized = mode === "minimized";

  return createPortal(
    <>
      <AnimatePresence>
        {mode !== "closed" && (
          <motion.div
            key="panel"
            className={`hdchat-panel${maximized ? " is-max" : ""}`}
            role="dialog"
            aria-label="Messages"
            aria-hidden={minimized || undefined}
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={
              minimized
                ? { opacity: 0, y: 24, scale: 0.97, transitionEnd: { visibility: "hidden" } }
                : { opacity: 1, y: 0, scale: 1, visibility: "visible" }
            }
            exit={{ opacity: 0, y: 18, scale: 0.97, transition: { duration: 0.16 } }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            onPointerDownCapture={(e) => {
              pressedInside.current = e.nativeEvent;
            }}
          >
            <ChatPage embedded openConversation={target} windowActions={windowActions} onActiveChange={setActiveChat} hidden={minimized} />
          </motion.div>
        )}
      </AnimatePresence>

      {!open && heads.length > 0 && (
        <div className="hdchat-heads" aria-label="Minimized chats">
          <AnimatePresence initial={false}>
            {heads.map((h) => (
              <ChatHead
                key={h.id}
                chat={h}
                live={inboxRes?.data?.find((c) => c.id === h.id)}
                myId={myId}
                onOpen={() => openChatPanel(h.id)}
                onRemove={() => setHeads((list) => list.filter((x) => x.id !== h.id))}
              />
            ))}
          </AnimatePresence>
        </div>
      )}

      <AnimatePresence>
        {preview && !open && (
          <motion.button
            key={preview.at}
            type="button"
            className="hdchat-preview"
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            onClick={() => openChatPanel(preview.message.conversation_id)}
          >
            <ChatAvatar name={preview.message.sender_name} userId={preview.message.sender_id} size={34} />
            <span className="hdchat-preview-text">
              <strong>{preview.message.sender_name}</strong>
              <span>{preview.message.body}</span>
            </span>
            <span
              role="button"
              tabIndex={0}
              className="hdchat-preview-close"
              aria-label="Dismiss"
              onClick={(e) => {
                e.stopPropagation();
                setPreview(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.stopPropagation();
                  setPreview(null);
                }
              }}
            >
              <X size={13} />
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        className={`hdchat-launcher${open ? " is-open" : ""}`}
        onClick={() => (open ? close() : openChatPanel())}
        aria-label={open ? "Close messages" : unread ? `Messages, ${unread} unread` : "Messages"}
        aria-expanded={open}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: "spring", stiffness: 500, damping: 28 }}
      >
        <span className="hdchat-launcher-icon">
          <AnimatePresence initial={false} mode="wait">
            <motion.span
              key={open ? "x" : "chat"}
              initial={{ rotate: -45, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={{ rotate: 45, opacity: 0 }}
              transition={{ duration: 0.15 }}
              style={{ display: "inline-flex" }}
            >
              {open ? <X size={22} /> : <ChatsCircle size={24} weight="fill" />}
            </motion.span>
          </AnimatePresence>
        </span>
        {!open && unread > 0 && <span className="hdchat-launcher-badge">{unread > 99 ? "99+" : unread}</span>}
      </motion.button>
    </>,
    document.body,
  );
};

export default ChatPanel;
