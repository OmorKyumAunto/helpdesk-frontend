import React, { useEffect, useRef } from "react";
import { Dropdown, Empty, message as toast } from "antd";
import type { MenuProps } from "antd";
import { BellOff, MoreHorizontal, Phone, PhoneCall } from "lucide-react";
import {
  useArchiveChatMutation,
  useDeleteChatForMeMutation,
  useMarkChatReadMutation,
  useMarkChatUnreadMutation,
  useMuteChatMutation,
} from "../api/chatEndPoints";
import { ICallMeta, IConversation, IGroupRoom } from "../types/chatTypes";
import { useAppSelector } from "../../../app/store/store";
import { inboxTime, previewOf } from "../utils/format";
import { isMuted, MUTE_CHOICES, MuteFor, muteLabel } from "../utils/mute";
import ChatAvatar from "./ChatAvatar";
import { ChatListSkeleton, RingSpinner } from "./Loading";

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
  /** there are more chats further down: reaching the end of the list asks for them */
  hasMore?: boolean;
  onLoadMore?: () => void;
  /** more rows at the end, in the same scrolling list (the messages found by a search) */
  extra?: React.ReactNode;
};

const ConversationList: React.FC<Props> = ({ conversations, loading, activeId, myId, archived, liveRooms, onOpen, onClosed, search, emptyText, hasMore = false, onLoadMore, extra }) => {
  const [markRead] = useMarkChatReadMutation();
  const [markUnread] = useMarkChatUnreadMutation();
  const [archive] = useArchiveChatMutation();
  const [deleteForMe] = useDeleteChatForMeMutation();
  const [mute] = useMuteChatMutation();
  const typingByConv = useAppSelector((s) => s.chat.typingByConv);

  // the end of the list coming into view loads the next chats (and again, until the list fills it)
  const listRef = useRef<HTMLUListElement | null>(null);
  const moreRef = useRef<HTMLLIElement | null>(null);
  const loadMoreRef = useRef(onLoadMore);
  loadMoreRef.current = onLoadMore;
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMoreRef.current?.(), {
      root: listRef.current,
      rootMargin: "160px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, conversations.length]);

  const menuFor = (c: IConversation): MenuProps => {
    const unread = c.unread_count > 0 || c.marked_unread;
    const muted = isMuted(c);
    return {
      items: [
        { key: unread ? "read" : "unread", label: unread ? "Mark as read" : "Mark as unread" },
        muted
          ? { key: "mute:off", label: <span title={muteLabel(c.muted_until)}>Unmute notifications</span> }
          : { key: "mute", label: "Mute notifications", children: MUTE_CHOICES.map((m) => ({ key: `mute:${m.key}`, label: m.label })) },
        { key: "archive", label: archived ? "Unarchive" : "Archive" },
        { type: "divider" },
        { key: "delete", label: "Delete chat", danger: true },
      ],
      onClick: async ({ key, domEvent }) => {
        domEvent.stopPropagation();
        try {
          if (key.startsWith("mute:")) await mute({ id: c.id, for: key.slice(5) as MuteFor | "off" }).unwrap();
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

  if (loading && !conversations.length && !extra) return <ChatListSkeleton />;

  if (!conversations.length && !extra) {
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
    <ul ref={listRef} className="hdchat-list" aria-label={archived ? "Archived chats" : "Chats"}>
      {extra && (
        <li className="hdchat-section-label" role="presentation">
          Chats
        </li>
      )}
      {extra && !conversations.length && (
        <li className="hdchat-hit-empty">{loading ? "Searching…" : "No chats match that search"}</li>
      )}
      {conversations.map((c) => {
        const unread = c.unread_count || (c.marked_unread ? 1 : 0);
        const now = Date.now();
        const typers = Object.entries(typingByConv[c.id] || {}).filter(([id, t]) => Number(id) !== myId && t.until > now);
        const live = liveRooms[c.id];
        const muted = isMuted(c);
        return (
          <li key={c.id}>
            <div
              role="button"
              tabIndex={0}
              className={`hdchat-item${c.id === activeId ? " is-active" : ""}${unread ? " is-unread" : ""}${muted ? " is-muted" : ""}`}
              onClick={() => onOpen(c.id)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(c.id)}
              aria-current={c.id === activeId ? "true" : undefined}
            >
              <ChatAvatar name={c.title} group={c.type === "group"} userId={c.other_user?.id} conversationId={c.id} size={46} />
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
                  {muted && !live && (
                    <span className="hdchat-item-muted" title={muteLabel(c.muted_until)} aria-label={muteLabel(c.muted_until)}>
                      <BellOff size={13} />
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
      {hasMore && (
        <li ref={moreRef} className="hdchat-more">
          <RingSpinner size={20} label="Loading more chats" />
        </li>
      )}
      {extra}
    </ul>
  );
};

export default ConversationList;
