import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tooltip, message as toast } from "antd";
import { MessageCirclePlus, MessagesSquare, Search, Users, WifiOff } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { IConversation } from "../types/chatTypes";
import { useAppDispatch, useAppSelector } from "../../../app/store/store";
import {
  INBOX_PAGE,
  InboxArgs,
  useGetChatConversationQuery,
  useGetChatInboxQuery,
  useGetChatMeQuery,
  useGetChatUnreadQuery,
  useOpenDirectChatMutation,
} from "../api/chatEndPoints";
import { forgetConversation, setActiveConversation } from "../store/chatSlice";
import { useGroupCall } from "../../calls/GroupCallProvider";
import { usePresence } from "../hooks/usePresence";
import ConversationList from "../components/ConversationList";
import CallHistory from "../components/CallHistory";
import ConversationView from "../components/ConversationView";
import MessageSearchResults from "../components/MessageSearchResults";
import NewChatModal from "../components/NewChatModal";
import WindowControls, { WindowActions } from "../components/WindowControls";
import { OPEN_CHAT_EVENT } from "../utils/openChat";
import "../chat.css";

// lists whose scrollbar shows only while they scroll (see chat.css)
const SCROLLERS = ".hdchat-list, .hdchat-scroll, .hdchat-info-body, .hdchat-picker-list, .hdchat-chips";
const scrollTimers = new WeakMap<Element, number>();

type Filter = "all" | "unread" | "groups" | "calls" | "archived";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "groups", label: "Groups" },
  { key: "calls", label: "Calls" },
  { key: "archived", label: "Archived" },
];

type Props = {
  /** inside the floating window (ChatPanel): the open chat is kept here, not in the page URL */
  embedded?: boolean;
  /** asks the window to open a chat (`at` makes the same chat openable again) */
  openConversation?: { id: number; at: number } | null;
  /** the floating window's minimise / expand / close */
  windowActions?: WindowActions;
  /** tells the window which chat is open (its minimised pill shows it) */
  onActiveChange?: (conversation: IConversation | null) => void;
  /** the window is minimised: the open chat stays, but isn't being looked at */
  hidden?: boolean;
};

/* The messenger: chats on the left, the open chat on the right (one at a time when narrow).
   Lives in the floating window beside the AI Assistant (ChatPanel); /chat-standalone?c=<id>
   still opens it full screen. */
export default function ChatPage({ embedded = false, openConversation = null, windowActions, onActiveChange, hidden = false }: Props) {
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
  // a message picked from the search across all chats: its chat opens there
  const [jump, setJump] = useState<{ conversationId: number; id: number; at: number } | null>(null);

  // The chat list: 10 chats, and 10 more each time it's scrolled to the end. Search and the Unread /
  // Groups / Archived filters run on the server, so they find older chats that aren't loaded yet.
  const [query, setQuery] = useState(""); // the search, once typing pauses
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);
  const [limit, setLimit] = useState(INBOX_PAGE);
  const listKey = `${filter}|${query}`;
  useEffect(() => setLimit(INBOX_PAGE), [listKey]);
  const inboxArgs = useMemo<InboxArgs>(() => {
    const a: InboxArgs = { limit };
    if (archived) a.archived = true;
    if (filter === "unread" || filter === "groups") a.filter = filter;
    if (query) a.search = query;
    return a;
  }, [limit, archived, filter, query]);
  // the Calls tab shows the call history instead (the chat list isn't fetched meanwhile)
  const showCalls = filter === "calls";
  const { currentData: inboxNow, isFetching } = useGetChatInboxQuery(inboxArgs, { skip: showCalls });
  // while 10 more load, the chats already shown stay on screen (but not another filter's or search's)
  const shown = useRef<{ key: string; list: IConversation[]; more: boolean } | null>(null);
  if (inboxNow) shown.current = { key: listKey, list: inboxNow.data || [], more: !!inboxNow.has_more };
  const view = shown.current?.key === listKey ? shown.current : null;
  const inboxList = useMemo(() => view?.list || [], [view?.list]);
  const hasMore = !!view?.more;
  const loadMore = useCallback(() => {
    if (hasMore && !isFetching) setLimit((n) => n + INBOX_PAGE);
  }, [hasMore, isFetching]);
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

  // the chat being looked at: its new messages count as read (not while the window is minimised)
  useEffect(() => {
    dispatch(setActiveConversation(hidden ? null : activeId));
    return () => {
      dispatch(setActiveConversation(null));
    };
  }, [activeId, hidden, dispatch]);

  const open = (id: number | null) => {
    setActiveId(id);
    if (embedded) return;
    const next = new URLSearchParams(params);
    if (id) next.set("c", String(id));
    else next.delete("c");
    setParams(next, { replace: false });
  };

  // full-screen tab (no floating messenger here): "open this chat" from elsewhere, e.g. a call's chat button
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (embedded) return;
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ conversationId?: number }>).detail?.conversationId;
      if (id) openRef.current(id);
    };
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
  }, [embedded]);

  const conversations = inboxList;

  // the open chat: from the chat list, or (a chat just started, or further down the list) from its details
  const { data: activeDetails } = useGetChatConversationQuery(activeId || 0, { skip: !activeId });
  const activeConv = useMemo(
    () => inboxList.find((c) => c.id === activeId) || (activeDetails?.data?.id === activeId ? activeDetails.data : null) || null,
    [inboxList, activeId, activeDetails],
  );
  useEffect(() => {
    onActiveChange?.(activeConv);
  }, [activeConv, onActiveChange]);

  // who is online among the people in my chats (the dots on the list)
  usePresence(inboxList.map((c) => c.other_user?.id));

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
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={showCalls ? "Search calls" : "Search chats and messages"}
            aria-label={showCalls ? "Search calls" : "Search chats"}
          />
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
              {windowActions && <WindowControls {...windowActions} className="is-side" />}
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
        {showCalls ? (
          <CallHistory search={search} onOpenChat={open} />
        ) : (
        <ConversationList
          conversations={conversations}
          loading={isFetching && !view}
          hasMore={hasMore}
          onLoadMore={loadMore}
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
          extra={
            // 2 letters or more: the messages with those words, under the chats (not among archived chats)
            query.length >= 2 && !archived ? (
              <MessageSearchResults
                query={query}
                myId={myId}
                onOpen={(conversationId, id) => {
                  setJump({ conversationId, id, at: Date.now() });
                  open(conversationId);
                }}
              />
            ) : undefined
          }
        />
        )}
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
            preview={activeConv || undefined}
            hidden={hidden}
            jumpToMessage={jump && jump.conversationId === activeId ? jump : null}
            windowControls={windowActions ? <WindowControls {...windowActions} className="is-head" canMinimize /> : null}
          />
        ) : (
          <>
          {windowActions && <WindowControls {...windowActions} className="is-float" />}
          <div className="hdchat-welcome">
            <span className="hdchat-welcome-icon" aria-hidden="true">
              <MessagesSquare size={34} />
            </span>
            <h2>DBL Connect Messenger</h2>
            <p>Chat, voice call or video call anyone in DBL Group, one-to-one or in a group.</p>
            <div className="hdchat-welcome-actions">
              <button type="button" className="hdchat-pill is-primary" onClick={() => setModal("direct")}>
                <MessageCirclePlus size={16} /> New chat
              </button>
              <button type="button" className="hdchat-pill" onClick={() => setModal("group")}>
                <Users size={16} /> New group
              </button>
            </div>
          </div>
          </>
        )}
      </main>

      <NewChatModal open={!!modal} mode={modal || "direct"} onClose={() => setModal(null)} onOpened={(id) => open(id)} />
    </div>
    </div>
  );
}
