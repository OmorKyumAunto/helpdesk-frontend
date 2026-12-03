import React, { useEffect, useMemo, useState } from "react";
import { Tooltip, message as toast } from "antd";
import { MessageCirclePlus, MessagesSquare, Search, Users, WifiOff, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../../app/store/store";
import {
  useGetChatInboxQuery,
  useGetChatMeQuery,
  useGetChatUnreadQuery,
  useOpenDirectChatMutation,
} from "../api/chatEndPoints";
import { forgetConversation, setActiveConversation } from "../store/chatSlice";
import { useGroupCall } from "../../calls/GroupCallProvider";
import { usePresence } from "../hooks/usePresence";
import ConversationList from "../components/ConversationList";
import ConversationView from "../components/ConversationView";
import NewChatModal from "../components/NewChatModal";
import "../chat.css";

// lists whose scrollbar shows only while they scroll (see chat.css)
const SCROLLERS = ".hdchat-list, .hdchat-scroll, .hdchat-info-body, .hdchat-picker-list, .hdchat-chips";
const scrollTimers = new WeakMap<Element, number>();

type Filter = "all" | "unread" | "groups" | "archived";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "groups", label: "Groups" },
  { key: "archived", label: "Archived" },
];

type Props = {
  /** inside the floating window (ChatPanel): the open chat is kept here, not in the page URL */
  embedded?: boolean;
  /** asks the window to open a chat (`at` makes the same chat openable again) */
  openConversation?: { id: number; at: number } | null;
  onClose?: () => void;
};

/* The messenger: chats on the left, the open chat on the right (one at a time when narrow).
   Lives in the floating window beside the AI Assistant (ChatPanel); /chat-standalone?c=<id>
   still opens it full screen. */
export default function ChatPage({ embedded = false, openConversation = null, onClose }: Props) {
  const dispatch = useAppDispatch();
  const [params, setParams] = useSearchParams();
  const urlActive = Number(params.get("c")) || null;
  // The open chat switches at once (the URL, when used, follows). Waiting for the URL left the
  // previous chat on screen for a moment, so a first message could land in the wrong chat.
  const [activeId, setActiveId] = useState<number | null>(embedded ? null : urlActive);
  const { data: meRes } = useGetChatMeQuery();
  const myId = meRes?.data?.id ?? null;
  const connected = useAppSelector((s) => s.chat.connected);
  const [filter, setFilter] = useState<Filter>("all");
  const archived = filter === "archived";
  const { data: unreadRes } = useGetChatUnreadQuery();
  const unreadChats = unreadRes?.data?.unread_conversations || 0;
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<"direct" | "group" | null>(null);
  const [root, setRoot] = useState<HTMLDivElement | null>(null); // the chat details card is centred over this
  const { data: inboxRes, isFetching } = useGetChatInboxQuery(archived ? { archived: true } : undefined);
  const [openDirect] = useOpenDirectChatMutation();
  const groupCall = useGroupCall();

  // scrollbars stay hidden until a list is scrolled, and fade out shortly after it stops
  useEffect(() => {
    const onScroll = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Element) || !el.matches(SCROLLERS)) return;
      el.classList.add("is-scrolling");
      window.clearTimeout(scrollTimers.get(el));
      scrollTimers.set(el, window.setTimeout(() => el.classList.remove("is-scrolling"), 900));
    };
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, []);

  // the browser's back/forward buttons (full-screen tab only)
  useEffect(() => {
    if (!embedded) setActiveId(urlActive);
  }, [embedded, urlActive]);

  useEffect(() => {
    if (embedded && openConversation) setActiveId(openConversation.id);
  }, [embedded, openConversation]);

  useEffect(() => {
    dispatch(setActiveConversation(activeId));
    return () => {
      dispatch(setActiveConversation(null));
    };
  }, [activeId, dispatch]);

  const open = (id: number | null) => {
    setActiveId(id);
    if (embedded) return;
    const next = new URLSearchParams(params);
    if (id) next.set("c", String(id));
    else next.delete("c");
    setParams(next, { replace: false });
  };

  const conversations = useMemo(() => {
    let list = inboxRes?.data || [];
    if (filter === "unread") list = list.filter((c) => c.unread_count > 0 || c.marked_unread);
    if (filter === "groups") list = list.filter((c) => c.type === "group");
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) => c.title.toLowerCase().includes(q) || (c.other_user?.employee_id || "").toLowerCase().includes(q)
    );
  }, [inboxRes, search, filter]);

  // who is online among the people in my chats (the dots on the list)
  usePresence((inboxRes?.data || []).map((c) => c.other_user?.id));

  const emptyText =
    filter === "unread" ? "You're all caught up" : filter === "groups" ? "No groups yet. Make one with the group button above." : undefined;

  const messagePerson = async (userId: number) => {
    try {
      const res = await openDirect(userId).unwrap();
      if (res.data) open(res.data.id);
    } catch {
      toast.error("Couldn't open the chat.");
    }
  };

  return (
    <div className="hdchat-host">
    <div ref={setRoot} className={`hdchat${activeId ? " has-active" : ""}${embedded ? " is-embedded" : ""}`}>
      <aside className="hdchat-side" aria-label="Chats">
        <label className="hdchat-search">
          <Search size={18} aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search chats" />
        </label>
        <div className="hdchat-side-card">
          <div className="hdchat-side-title">
            <h1>Messages</h1>
            <div className="hdchat-side-actions">
              <Tooltip title="Start a chat">
                <button type="button" className="hdchat-new" onClick={() => setModal("direct")} aria-label="New chat">
                  <MessageCirclePlus size={16} />
                  <span>New</span>
                </button>
              </Tooltip>
              <Tooltip title="New group">
                <button type="button" className="hdchat-icon-btn hdchat-round hdchat-soft" onClick={() => setModal("group")} aria-label="New group">
                  <Users size={17} />
                </button>
              </Tooltip>
              {onClose && (
                <Tooltip title="Close">
                  <button type="button" className="hdchat-icon-btn hdchat-round hdchat-soft hdchat-close" onClick={onClose} aria-label="Close messages">
                    <X size={17} />
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
          <div className="hdchat-filters" role="tablist" aria-label="Show chats">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={filter === f.key}
                className={`hdchat-filter${filter === f.key ? " is-on" : ""}`}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
                {f.key === "unread" && unreadChats > 0 && <em>{unreadChats > 99 ? "99+" : unreadChats}</em>}
              </button>
            ))}
          </div>
          {!connected && (
            <div className="hdchat-offline" role="status">
              <WifiOff size={14} /> Connecting… messages will send when you're back online.
            </div>
          )}
        <ConversationList
          conversations={conversations}
          loading={isFetching}
          activeId={activeId}
          myId={myId}
          archived={archived}
          liveRooms={groupCall?.rooms || {}}
          onOpen={open}
          onClosed={(id) => {
            dispatch(forgetConversation(id));
            if (id === activeId) open(null);
          }}
          search={search}
          emptyText={emptyText}
        />
        </div>
      </aside>

      <main className="hdchat-main">
        {activeId ? (
          <ConversationView
            key={activeId}
            conversationId={activeId}
            myId={myId}
            onBack={() => open(null)}
            onMessagePerson={messagePerson}
            overlayRoot={root}
            preview={(inboxRes?.data || []).find((c) => c.id === activeId)}
          />
        ) : (
          <div className="hdchat-welcome">
            <span className="hdchat-welcome-icon" aria-hidden="true">
              <MessagesSquare size={34} />
            </span>
            <h2>DBL Helpdesk Messenger</h2>
            <p>Message or call anyone in DBL Group, one-to-one or in groups. Calls ring on their phone too.</p>
            <div className="hdchat-welcome-actions">
              <button type="button" className="hdchat-pill is-primary" onClick={() => setModal("direct")}>
                <MessageCirclePlus size={16} /> New chat
              </button>
              <button type="button" className="hdchat-pill" onClick={() => setModal("group")}>
                <Users size={16} /> New group
              </button>
            </div>
          </div>
        )}
      </main>

      <NewChatModal open={!!modal} mode={modal || "direct"} onClose={() => setModal(null)} onOpened={(id) => open(id)} />
    </div>
    </div>
  );
}
