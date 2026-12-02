import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { MessageCircle, X } from "lucide-react";
import { socket } from "../../hooks/socket";
import { useGetChatMeQuery, useGetChatUnreadQuery } from "./api/chatEndPoints";
import { IChatMessage } from "./types/chatTypes";
import ChatAvatar from "./components/ChatAvatar";
import ChatPage from "./pages/ChatPage";
import "./chatPanel.css";

/* The messenger inside the app: a round button beside the AI Assistant capsule (bottom right)
   that opens the chat in a floating window over the current page.
   Anything can open it with openChatPanel() (e.g. the header's Messenger button). */

const OPEN_EVENT = "hdchat:open";

/** Opens the in-app messenger, optionally on a given chat. */
export const openChatPanel = (conversationId?: number) =>
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { conversationId } }));

type Preview = { message: IChatMessage; at: number };

const ChatPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<{ id: number; at: number } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const { data: unreadRes } = useGetChatUnreadQuery();
  const { data: meRes } = useGetChatMeQuery();
  const unread = unreadRes?.data?.unread_conversations || 0;
  const myId = meRes?.data?.id ?? null;
  const myIdRef = useRef(myId);
  myIdRef.current = myId;

  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ conversationId?: number }>).detail?.conversationId;
      if (id) setTarget({ id, at: Date.now() });
      setPreview(null);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // a new message while the window is closed: a short preview beside the button
  useEffect(() => {
    let timer: number | null = null;
    const onMessage = ({ message }: { message: IChatMessage }) => {
      if (openRef.current || message.kind !== "text" || message.sender_id === myIdRef.current) return;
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

  // lets the page step aside on small screens while the messenger is open (see chatPanel.css)
  useEffect(() => {
    document.body.classList.toggle("hdchat-panel-open", open);
    return () => document.body.classList.remove("hdchat-panel-open");
  }, [open]);

  // Esc closes the window (but not while one of its dialogs is open)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(".ant-modal-wrap:not([style*='display: none']), .ant-drawer-open")) return;
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return createPortal(
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            className="hdchat-panel"
            role="dialog"
            aria-label="Messages"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.97, transition: { duration: 0.16 } }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
          >
            <ChatPage embedded openConversation={target} onClose={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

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
        onClick={() => (open ? setOpen(false) : openChatPanel())}
        aria-label={open ? "Close messages" : unread ? `Messages, ${unread} unread` : "Messages"}
        aria-expanded={open}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: "spring", stiffness: 500, damping: 28 }}
      >
        <AnimatePresence initial={false} mode="wait">
          <motion.span
            key={open ? "x" : "chat"}
            initial={{ rotate: -45, opacity: 0 }}
            animate={{ rotate: 0, opacity: 1 }}
            exit={{ rotate: 45, opacity: 0 }}
            transition={{ duration: 0.15 }}
            style={{ display: "inline-flex" }}
          >
            {open ? <X size={24} /> : <MessageCircle size={25} />}
          </motion.span>
        </AnimatePresence>
        {!open && unread > 0 && <span className="hdchat-launcher-badge">{unread > 99 ? "99+" : unread}</span>}
      </motion.button>
    </>,
    document.body
  );
};

export default ChatPanel;
