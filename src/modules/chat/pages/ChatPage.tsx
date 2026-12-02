import React, { useEffect, useMemo, useState } from "react";
import { Tooltip, message as toast } from "antd";
import { Archive, ArrowLeft, MessageCirclePlus, MessagesSquare, Search, Users, WifiOff, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../../../app/store/store";
import {
  useGetChatConversationQuery,
  useGetChatInboxQuery,
  useGetChatMeQuery,
  useOpenDirectChatMutation,
} from "../api/chatEndPoints";
import { forgetConversation, setActiveConversation } from "../store/chatSlice";
import { useCall } from "../../calls/CallProvider";
import { useGroupCall } from "../../calls/GroupCallProvider";
import ConversationList from "../components/ConversationList";
import ConversationView from "../components/ConversationView";
import NewChatModal from "../components/NewChatModal";
import ChatInfoDrawer from "../components/ChatInfoDrawer";
import "../chat.css";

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
  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<"direct" | "group" | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const { data: inboxRes, isFetching } = useGetChatInboxQuery(archived ? { archived: true } : undefined);
  const [openDirect] = useOpenDirectChatMutation();
  const call = useCall();
  const groupCall = useGroupCall();

  // the browser's back/forward buttons (full-screen tab only)
  useEffect(() => {
    if (!embedded) setActiveId(urlActive);
  }, [embedded, urlActive]);

  useEffect(() => {
    if (embedded && openConversation) setActiveId(openConversation.id);
  }, [embedded, openConversation]);
  const { data: activeRes } = useGetChatConversationQuery(activeId as number, { skip: !activeId });

  useEffect(() => {
    dispatch(setActiveConversation(activeId));
    return () => {
      dispatch(setActiveConversation(null));
    };
  }, [activeId, dispatch]);

  const open = (id: number | null) => {
    setInfoOpen(false);
    setActiveId(id);
    if (embedded) return;
    const next = new URLSearchParams(params);
    if (id) next.set("c", String(id));
    else next.delete("c");
    setParams(next, { replace: false });
  };

  const conversations = useMemo(() => {
    const list = inboxRes?.data || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) => c.title.toLowerCase().includes(q) || (c.other_user?.employee_id || "").toLowerCase().includes(q)
    );
  }, [inboxRes, search]);

  const messagePerson = async (userId: number) => {
    try {
      const res = await openDirect(userId).unwrap();
      if (res.data) open(res.data.id);
    } catch {
      toast.error("Couldn't open the chat.");
    }
  };

  const callActive = () => {
    const c = activeRes?.data;
    if (!c || c.type !== "direct") return;
    call?.startCall({ conversationId: c.id, peerName: c.title });
  };

  return (
    <div className="hdchat-host">
    <div className={`hdchat${activeId ? " has-active" : ""}${embedded ? " is-embedded" : ""}`}>
      <aside className="hdchat-side" aria-label="Chats">
        <label className="hdchat-search">
          <Search size={18} aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search chats" />
        </label>
        <div className="hdchat-side-card">
          <div className="hdchat-side-title">
            {archived && (
              <button type="button" className="hdchat-icon-btn hdchat-round" onClick={() => setArchived(false)} aria-label="Back to chats">
                <ArrowLeft size={18} />
              </button>
            )}
            <h1>{archived ? "Archived" : "Messages"}</h1>
            <div className="hdchat-side-actions">
              <Tooltip title="New chat">
                <button type="button" className="hdchat-icon-btn hdchat-round" onClick={() => setModal("direct")} aria-label="New chat">
                  <MessageCirclePlus size={18} />
                </button>
              </Tooltip>
              <Tooltip title="New group">
                <button type="button" className="hdchat-icon-btn hdchat-round" onClick={() => setModal("group")} aria-label="New group">
                  <Users size={18} />
                </button>
              </Tooltip>
              {!archived && (
                <Tooltip title="Archived chats">
                  <button type="button" className="hdchat-icon-btn hdchat-round" onClick={() => setArchived(true)} aria-label="Archived chats">
                    <Archive size={17} />
                  </button>
                </Tooltip>
              )}
              {onClose && (
                <Tooltip title="Close">
                  <button type="button" className="hdchat-icon-btn hdchat-round" onClick={onClose} aria-label="Close messages">
                    <X size={18} />
                  </button>
                </Tooltip>
              )}
            </div>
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
            onOpenInfo={() => setInfoOpen(true)}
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
      <ChatInfoDrawer
        open={infoOpen && !!activeRes?.data}
        onClose={() => setInfoOpen(false)}
        conversation={activeRes?.data}
        myId={myId}
        onLeft={() => setInfoOpen(false)}
        onCall={() => {
          setInfoOpen(false);
          callActive();
        }}
        onMessagePerson={messagePerson}
      />
    </div>
    </div>
  );
}
