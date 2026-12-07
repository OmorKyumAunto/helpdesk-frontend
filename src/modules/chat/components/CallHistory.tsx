import React, { useEffect, useMemo, useRef, useState } from "react";
import { Empty, Modal, Tooltip, message as toast } from "antd";
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from "lucide-react";
import { useGetCallHistoryQuery, useLazyGetCallHistoryQuery } from "../api/chatEndPoints";
import { ICallHistoryItem } from "../types/chatTypes";
import { dayLabel, durationText, inboxTime } from "../utils/format";
import { useCall } from "../../calls/CallProvider";
import { inGroupCall, useGroupCall } from "../../calls/GroupCallProvider";
import ChatAvatar from "./ChatAvatar";
import { ChatListSkeleton, RingSpinner } from "./Loading";

/* The "Calls" tab of the messenger: every call in my chats, newest first, as it went for me
   (missed ones in red). A row opens the chat; the round button calls back the same way. */

type Tab = "all" | "missed";

/** "Missed voice call", "Outgoing video call · 3m 12s", "Group call · 4 people" */
const lineOf = (c: ICallHistoryItem) => {
  const kind = c.media === "video" ? "video" : "voice";
  const group = c.call_type === "group";
  let text: string;
  if (c.missed) text = group ? `Missed group ${kind} call` : `Missed ${kind} call`;
  else if (c.outcome === "declined") text = c.direction === "outgoing" ? "Declined" : "You declined";
  else if (c.outcome === "failed") text = "Couldn't connect";
  else if (c.outcome === "missed") text = c.direction === "outgoing" ? "No answer" : `Missed ${kind} call`;
  else text = group ? `Group ${kind} call` : `${c.direction === "outgoing" ? "Outgoing" : "Incoming"} ${kind} call`;
  if (c.outcome === "completed" && c.duration_sec) text += ` · ${durationText(c.duration_sec)}`;
  if (group && c.people && c.outcome === "completed") text += ` · ${c.people} people`;
  return text;
};

const CallHistory: React.FC<{
  /** only calls whose name contains this */
  search: string;
  onOpenChat: (conversationId: number) => void;
}> = ({ search, onOpenChat }) => {
  const [tab, setTab] = useState<Tab>("all");
  const filter = tab === "missed" ? "missed" : undefined;
  const { data, isLoading, isError, refetch } = useGetCallHistoryQuery({ filter }, { refetchOnMountOrArgChange: 30 });
  const [fetchOlder] = useLazyGetCallHistoryQuery();
  const [older, setOlder] = useState<{ items: ICallHistoryItem[]; more: boolean } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [confirm, setConfirm] = useState<ICallHistoryItem | null>(null);
  const call = useCall();
  const groupCall = useGroupCall();
  const busy = (call && call.state.phase !== "idle" && call.state.phase !== "ended") || inGroupCall(groupCall?.state);

  useEffect(() => setOlder(null), [tab]);

  const first = data?.data;
  const items = useMemo(() => {
    const seen = new Set<number>();
    return [...(first?.items || []), ...(older?.items || [])].filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  }, [first, older]);
  const hasMore = older ? older.more : !!first?.has_more;
  const q = search.trim().toLowerCase();
  const shown = q ? items.filter((c) => c.title.toLowerCase().includes(q)) : items;

  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!last || loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    try {
      const res = await fetchOlder({ filter, beforeId: last.id }).unwrap();
      if (res.data) {
        const page = res.data;
        setOlder((o) => ({ items: [...(o?.items || []), ...page.items], more: page.has_more }));
      }
    } catch {
      toast.error("Couldn't load older calls.");
    } finally {
      setLoadingOlder(false);
    }
  };
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  // reaching the end of the list loads older calls
  const listRef = useRef<HTMLUListElement | null>(null);
  const moreRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void loadMoreRef.current(), {
      root: listRef.current,
      rootMargin: "160px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, items.length]);

  const callBack = (c: ICallHistoryItem) => {
    if (busy) return;
    if (c.call_type === "group" || c.conversation_type === "group") {
      const live = groupCall?.rooms[c.conversation_id];
      if (live) groupCall?.join(live.call_id);
      else setConfirm(c); // it rings everyone in the group: ask first
      return;
    }
    call?.startCall({ conversationId: c.conversation_id, peerName: c.title, media: c.media });
  };

  return (
    <div className="hdchat-calls">
      <div className="hdchat-calls-tabs" role="tablist" aria-label="Show calls">
        {(["all", "missed"] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`hdchat-calls-tab${tab === t ? " is-on" : ""}`} onClick={() => setTab(t)}>
            {t === "all" ? "All calls" : "Missed"}
          </button>
        ))}
      </div>
      {isLoading && !items.length ? (
        <ChatListSkeleton />
      ) : isError && !items.length ? (
        <div className="hdchat-list-empty">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Couldn't load your calls" />
          <button type="button" className="hdchat-pill" onClick={() => refetch()}>
            Try again
          </button>
        </div>
      ) : !shown.length ? (
        <div className="hdchat-list-empty">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={q ? "No calls match that search" : tab === "missed" ? "No missed calls" : "No calls yet. Call someone from a chat."}
          />
        </div>
      ) : (
        <ul ref={listRef} className="hdchat-list hdchat-calls-list" aria-label={tab === "missed" ? "Missed calls" : "Calls"}>
          {shown.map((c, i) => {
            const day = dayLabel(c.created_at);
            const newDay = i === 0 || dayLabel(shown[i - 1].created_at) !== day;
            const group = c.conversation_type === "group";
            const Arrow = c.missed ? PhoneMissed : c.direction === "outgoing" ? PhoneOutgoing : PhoneIncoming;
            return (
              <React.Fragment key={c.id}>
                {newDay && <li className="hdchat-calls-day">{day}</li>}
                <li>
                  <div
                    role="button"
                    tabIndex={0}
                    className={`hdchat-item hdchat-call-row${c.missed ? " is-missed" : ""}`}
                    onClick={() => onOpenChat(c.conversation_id)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpenChat(c.conversation_id)}
                    aria-label={`${c.title}, ${lineOf(c)}, ${inboxTime(c.created_at)}. Open the chat`}
                  >
                    <ChatAvatar name={c.title} group={group} userId={c.person?.id} conversationId={c.conversation_id} size={46} />
                    <div className="hdchat-item-body">
                      <div className="hdchat-item-top">
                        <span className="hdchat-item-title">{c.title}</span>
                        <span className="hdchat-item-time">{inboxTime(c.created_at)}</span>
                      </div>
                      <div className="hdchat-item-bottom">
                        <span className="hdchat-call-line">
                          <Arrow size={13} aria-hidden="true" />
                          {lineOf(c)}
                        </span>
                      </div>
                    </div>
                    <Tooltip title={busy ? "You're already in a call" : group ? "Call the group" : c.media === "video" ? "Video call" : "Call"}>
                      <button
                        type="button"
                        className="hdchat-call-again"
                        onClick={(e) => {
                          e.stopPropagation();
                          callBack(c);
                        }}
                        onKeyDown={(e) => e.stopPropagation()}
                        disabled={!!busy}
                        aria-label={group ? `Call ${c.title}` : c.media === "video" ? `Video call ${c.title}` : `Call ${c.title}`}
                      >
                        {c.media === "video" ? <Video size={17} /> : <Phone size={16} />}
                      </button>
                    </Tooltip>
                  </div>
                </li>
              </React.Fragment>
            );
          })}
          {hasMore && (
            <li ref={moreRef} className="hdchat-more">
              {loadingOlder ? <RingSpinner size={20} label="Loading older calls" /> : <span />}
            </li>
          )}
        </ul>
      )}

      <Modal
        open={!!confirm}
        onCancel={() => setConfirm(null)}
        onOk={() => {
          const c = confirm;
          setConfirm(null);
          if (c && !busy) groupCall?.startGroupCall({ conversationId: c.conversation_id, title: c.title, media: c.media });
        }}
        okText="Start call"
        cancelText="Cancel"
        width={420}
        centered
        className="hdchat-modal hdchat-confirm"
        title={
          <div className="hdchat-modal-head">
            <span className="hdchat-modal-icon" aria-hidden="true">
              {confirm?.media === "video" ? <Video size={19} /> : <Phone size={19} />}
            </span>
            <span>
              <strong>Start a group {confirm?.media === "video" ? "video" : "voice"} call?</strong>
              <small>{confirm?.title}</small>
            </span>
          </div>
        }
      >
        <p className="hdchat-calls-confirm">Everyone in this group will be called.</p>
      </Modal>
    </div>
  );
};

export default CallHistory;
