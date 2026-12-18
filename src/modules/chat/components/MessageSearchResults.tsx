import React, { useEffect, useRef, useState } from "react";
import { FileText, Image as ImageIcon } from "lucide-react";
import { useLazySearchAllChatsQuery } from "../api/chatEndPoints";
import { IChatSearchHit, IFileMeta } from "../types/chatTypes";
import { inboxTime } from "../utils/format";
import ChatAvatar from "./ChatAvatar";
import { RingSpinner } from "./Loading";

type Props = {
  /** what was typed, once typing paused (2 letters or more) */
  query: string;
  myId: number | null;
  /** opens a chat at one of its messages */
  onOpen: (conversationId: number, messageId: number) => void;
};

/** What a found message says: a file's caption, else its name; cut to start a little before the match. */
const snippetOf = (hit: IChatSearchHit, query: string) => {
  const m = hit.message;
  const meta = (m.meta || {}) as Partial<IFileMeta>;
  const raw = (m.kind === "file" ? meta.caption || meta.file?.name || "" : m.body || "").replace(/\s+/g, " ").trim();
  const at = raw.toLowerCase().indexOf(query.toLowerCase());
  if (at <= 36) return raw;
  const start = raw.lastIndexOf(" ", at - 24);
  return `…${raw.slice(start < 0 ? at - 24 : start + 1)}`;
};

/** The typed words in bold. */
const Marked: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const q = query.toLowerCase();
  const parts: React.ReactNode[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(q); q && at >= 0; at = lower.indexOf(q, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at}>{text.slice(at, at + q.length)}</mark>);
    from = at + q.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
};

/**
 * Search across all chats (like WhatsApp): the messages with what was typed, newest first, under the chats
 * that match. Rendered as rows of the chat list, so they scroll with it. More load near the end.
 */
const MessageSearchResults: React.FC<Props> = ({ query, myId, onOpen }) => {
  const [search] = useLazySearchAllChatsQuery();
  const [hits, setHits] = useState<IChatSearchHit[] | null>(null); // null while the first page loads
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    setHits(null);
    setHasMore(false);
    setFailed(false);
    search({ q: query })
      .unwrap()
      .then((res) => {
        if (mine !== seq.current) return;
        setHits(res.data?.results || []);
        setHasMore(!!res.data?.has_more);
      })
      .catch(() => {
        if (mine !== seq.current) return;
        setHits([]);
        setFailed(true);
      });
  }, [query, search]);

  const loadMore = () => {
    if (busy.current || !hits?.length || !hasMore) return;
    const mine = seq.current;
    busy.current = true;
    search({ q: query, beforeId: hits[hits.length - 1].message.id })
      .unwrap()
      .then((res) => {
        if (mine !== seq.current) return;
        setHits((h) => [...(h || []), ...(res.data?.results || [])]);
        setHasMore(!!res.data?.has_more);
      })
      .catch(() => undefined) // reaching the end again tries once more
      .finally(() => (busy.current = false));
  };

  // the end of the results coming into view loads the next ones
  const moreRef = useRef<HTMLLIElement | null>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;
  useEffect(() => {
    const el = moreRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMoreRef.current(), {
      root: el.closest(".hdchat-list"),
      rootMargin: "160px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, hits?.length]);

  return (
    <>
      <li className="hdchat-section-label" role="presentation">
        Messages
      </li>
      {hits === null ? (
        <li className="hdchat-more">
          <RingSpinner size={20} label="Searching messages" />
        </li>
      ) : !hits.length ? (
        <li className="hdchat-hit-empty">{failed ? "Couldn't search the messages. Try again." : "No messages match that search"}</li>
      ) : (
        hits.map((h) => {
          const m = h.message;
          const group = h.conversation.type === "group";
          const who = m.sender_id === myId ? "You" : group ? (m.sender_name || "").split(" ")[0] : "";
          const file = m.kind === "file" ? ((m.meta || {}) as Partial<IFileMeta>).file : undefined;
          return (
            <li key={m.id}>
              <div
                role="button"
                tabIndex={0}
                className="hdchat-item hdchat-hit"
                onClick={() => onOpen(h.conversation.id, m.id)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(h.conversation.id, m.id)}
              >
                <ChatAvatar name={h.conversation.title} group={group} userId={h.conversation.other_user?.id} conversationId={h.conversation.id} size={42} />
                <div className="hdchat-item-body">
                  <div className="hdchat-item-top">
                    <span className="hdchat-item-title">{h.conversation.title}</span>
                    <span className="hdchat-item-time">{inboxTime(m.created_at)}</span>
                  </div>
                  <p className="hdchat-hit-text">
                    {file && (file.category === "image" ? <ImageIcon size={13} aria-hidden="true" /> : <FileText size={13} aria-hidden="true" />)}
                    {who && <b>{who}: </b>}
                    <Marked text={snippetOf(h, query)} query={query} />
                  </p>
                </div>
              </div>
            </li>
          );
        })
      )}
      {hasMore && (
        <li ref={moreRef} className="hdchat-more">
          <RingSpinner size={20} label="Loading more messages" />
        </li>
      )}
    </>
  );
};

export default MessageSearchResults;
