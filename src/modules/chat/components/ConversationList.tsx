import React from "react";
import { Dropdown, Empty, Spin, message as toast } from "antd";
import type { MenuProps } from "antd";
import { MoreHorizontal, Phone, PhoneCall } from "lucide-react";
import {
  useArchiveChatMutation,
  useDeleteChatForMeMutation,
  useMarkChatReadMutation,
  useMarkChatUnreadMutation,
} from "../api/chatEndPoints";
import { ICallMeta, IConversation, IGroupRoom } from "../types/chatTypes";
import { useAppSelector } from "../../../app/store/store";
import { inboxTime, previewOf } from "../utils/format";
import ChatAvatar from "./ChatAvatar";

type Props = {
  conversations: IConversation[];
  loading: boolean;
  activeId: number | null;
  myId: number | null;
  archived: boolean;
  liveRooms: Record<number, IGroupRoom>;
  onOpen: (id: number) => void;
  onClosed: (id: number) => void;
  search: string;
  /** what to say when the current filter has no chats */
  emptyText?: string;
};

const ConversationList: React.FC<Props> = ({ conversations, loading, activeId, myId, archived, liveRooms, onOpen, onClosed, search, emptyText }) => {
  const [markRead] = useMarkChatReadMutation();
  const [markUnread] = useMarkChatUnreadMutation();
  const [archive] = useArchiveChatMutation();
  const [deleteForMe] = useDeleteChatForMeMutation();
  const typingByConv = useAppSelector((s) => s.chat.typingByConv);

  const menuFor = (c: IConversation): MenuProps => {
    const unread = c.unread_count > 0 || c.marked_unread;
    return {
      items: [
        { key: unread ? "read" : "unread", label: unread ? "Mark as read" : "Mark as unread" },
        { key: "archive", label: archived ? "Unarchive" : "Archive" },
        { type: "divider" },
        { key: "delete", label: "Delete chat", danger: true },
      ],
      onClick: async ({ key, domEvent }) => {
        domEvent.stopPropagation();
        try {
          if (key === "read") await markRead({ id: c.id }).unwrap();
          if (key === "unread") await markUnread(c.id).unwrap();
          if (key === "archive") {
            await archive({ id: c.id, archived: !archived }).unwrap();
            onClosed(c.id);
          }
          if (key === "delete") {
            await deleteForMe(c.id).unwrap();
            onClosed(c.id);
            toast.success("Chat deleted");
          }
        } catch {
          toast.error("That didn't work. Try again.");
        }
      },
    };
  };

  if (loading && !conversations.length) {
    return (
      <div className="hdchat-center">
        <Spin />
      </div>
    );
  }

  if (!conversations.length) {
    return (
      <div className="hdchat-list-empty">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={search ? "No chats match that search" : emptyText || (archived ? "No archived chats" : "No chats yet. Start one with the New button above.")}
        />
      </div>
    );
  }

  return (
    <ul className="hdchat-list" aria-label={archived ? "Archived chats" : "Chats"}>
      {conversations.map((c) => {
        const unread = c.unread_count || (c.marked_unread ? 1 : 0);
        const now = Date.now();
        const typers = Object.entries(typingByConv[c.id] || {}).filter(([id, t]) => Number(id) !== myId && t.until > now);
        const live = liveRooms[c.id];
        return (
          <li key={c.id}>
            <div
              role="button"
              tabIndex={0}
              className={`hdchat-item${c.id === activeId ? " is-active" : ""}${unread ? " is-unread" : ""}`}
              onClick={() => onOpen(c.id)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(c.id)}
              aria-current={c.id === activeId ? "true" : undefined}
            >
              <ChatAvatar name={c.title} group={c.type === "group"} userId={c.other_user?.id} size={46} />
              <div className="hdchat-item-body">
                <div className="hdchat-item-top">
                  <span className="hdchat-item-title">{c.title}</span>
                  <span className="hdchat-item-time">{inboxTime(c.last_activity_at)}</span>
                </div>
                <div className="hdchat-item-bottom">
                  {live ? (
                    <span className="hdchat-item-live">
                      <PhoneCall size={12} /> Call in progress · {live.members.length}
                    </span>
                  ) : typers.length ? (
                    <span className="hdchat-item-typing">
                      {c.type === "group" ? `${typers[0][1].name.split(" ")[0]} is typing…` : "typing…"}
                    </span>
                  ) : (
                    <span className="hdchat-item-preview">
                      {c.last_message?.kind === "call" && !c.last_message.deleted && (
                        <Phone size={12} className={(c.last_message.meta as ICallMeta | null)?.outcome === "completed" ? "is-ok" : "is-missed"} />
                      )}
                      {previewOf(c, myId)}
                    </span>
                  )}
                  {unread > 0 && <span className="hdchat-badge" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
                  <Dropdown menu={menuFor(c)} trigger={["click"]} placement="bottomRight">
                    <button
                      type="button"
                      className="hdchat-item-menu"
                      aria-label={`Options for ${c.title}`}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </Dropdown>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
};

export default ConversationList;
