import React from "react";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { useGetChatConversationQuery } from "../api/chatEndPoints";
import { IConversation } from "../types/chatTypes";
import ChatAvatar from "./ChatAvatar";

type Props = {
  /** the chat as it was minimised */
  chat: IConversation;
  /** the same chat from the live chat list (unread count, last message), when loaded */
  live?: IConversation;
  myId: number | null;
  onOpen: () => void;
  onRemove: () => void;
};

/* A minimised chat: an oval pill above the messenger button and the AI Assistant capsule (ChatPanel),
   with the full name and who they are (designation · department, or the member count of a group).
   A new message shows here instead, with the unread count, until the chat is opened. */
const ChatHead: React.FC<Props> = ({ chat, live, myId, onOpen, onRemove }) => {
  const info = live || chat;
  const group = info.type === "group";
  const { data } = useGetChatConversationQuery(info.id, { skip: group });
  const other = group ? null : data?.data?.participants?.find((p) => p.id !== myId) || null;
  const unread = info.unread_count || 0;
  const last = info.last_message;
  const fresh = unread > 0 && last && last.kind === "text" && !last.deleted && last.sender_id !== myId ? last : null;
  const freshText = fresh ? (group && fresh.sender_name ? `${fresh.sender_name.split(" ")[0]}: ${fresh.body}` : fresh.body) : null;
  const about = group ? `Group · ${info.member_count} members` : [other?.designation, other?.department].filter(Boolean).join(" · ") || "Minimized chat";

  return (
    <motion.div
      layout
      className={`hdchat-head${fresh ? " has-new" : ""}`}
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.14 } }}
      transition={{ type: "spring", stiffness: 460, damping: 32 }}
    >
      <button
        type="button"
        className="hdchat-head-btn"
        onClick={onOpen}
        aria-label={`Open the chat with ${info.title}${unread ? `, ${unread} unread` : ""}`}
      >
        <ChatAvatar name={info.title} group={group} userId={info.other_user?.id} conversationId={info.id} size={40} />
        <span className="hdchat-head-text">
          <strong>{info.title}</strong>
          <span className={fresh ? "is-new" : undefined}>{freshText || about}</span>
        </span>
        {unread > 0 && <span className="hdchat-head-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>
      <button type="button" className="hdchat-head-close" onClick={onRemove} aria-label={`Remove ${info.title} from minimized chats`}>
        <X size={15} />
      </button>
    </motion.div>
  );
};

export default ChatHead;
