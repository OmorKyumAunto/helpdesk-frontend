import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "antd";
import { CheckCheck, Check, Clock3, Eye, Mic, Pencil, Pin, PinOff, Search, X } from "lucide-react";
import { useGetChatReceiptsQuery, useLazySearchChatMessagesQuery } from "../api/chatEndPoints";
import { IChatMessage, IChatPerson, IFileMeta, IPin } from "../types/chatTypes";
import { fileLabel } from "../utils/files";
import { dayLabel, timeOf } from "../utils/format";
import ChatAvatar from "./ChatAvatar";
import { RingSpinner } from "./Loading";

/* Edit, pins, search and "seen by" for an open chat (ConversationView). */

/* ── above the composer while editing one of my texts ── */
export const EditBar: React.FC<{ m: IChatMessage; onCancel: () => void }> = ({ m, onCancel }) => (
  <div className="hdchat-replybar is-edit" role="status">
    <Pencil size={15} className="hdchat-replybar-icon" aria-hidden="true" />
    <div className="hdchat-replybar-text">
      <strong>Editing message</strong>
      <span>{m.body}</span>
    </div>
    <button type="button" className="hdchat-replybar-close" onClick={onCancel} aria-label="Cancel editing">
      <X size={16} />
    </button>
  </div>
);

/* ── under the header: the pinned messages, one at a time (a click shows it and moves to the next) ── */
export const PinnedBar: React.FC<{
  pins: IPin[];
  myId: number | null;
  canUnpin: boolean;
  onJump: (id: number) => void;
  onUnpin: (id: number) => void;
}> = ({ pins, myId, canUnpin, onJump, onUnpin }) => {
  const [index, setIndex] = useState(0);
  // a new pin is shown first; a removed one moves the bar on
  const newest = pins[0]?.message_id;
  useEffect(() => setIndex(0), [newest]);
  if (!pins.length) return null;
  const at = Math.min(index, pins.length - 1);
  const pin = pins[at];
  const who = pin.sender_id === myId ? "You" : pin.sender_name || "Message";
  return (
    <div className="hdchat-pinbar">
      {pins.length > 1 && (
        <span className="hdchat-pinbar-steps" aria-hidden="true">
          {pins.map((p, i) => (
            <i key={p.message_id} className={i === at ? "is-on" : undefined} />
          ))}
        </span>
      )}
      <button
        type="button"
        className="hdchat-pinbar-main"
        onClick={() => {
          onJump(pin.message_id);
          setIndex((at + 1) % pins.length);
        }}
        aria-label={`Pinned message ${at + 1} of ${pins.length}, from ${who}: show it`}
      >
        <Pin size={15} className="hdchat-pinbar-icon" aria-hidden="true" />
        <span className="hdchat-pinbar-text">
          <strong>{pins.length > 1 ? `Pinned message ${at + 1} of ${pins.length}` : "Pinned message"}</strong>
          <span>
            {who}: {pin.kind === "voice" && <Mic size={12} aria-hidden="true" />} {pin.text}
          </span>
        </span>
      </button>
      {canUnpin && (
        <button type="button" className="hdchat-pinbar-unpin" onClick={() => onUnpin(pin.message_id)} aria-label="Unpin this message" title="Unpin">
          <PinOff size={15} />
        </button>
      )}
    </div>
  );
};

/** [text] with every match of [q] marked. */
const Marked: React.FC<{ text: string; q: string }> = ({ text, q }) => {
  const needle = q.trim().toLowerCase();
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (let i = lower.indexOf(needle); i >= 0 && parts.length < 40; i = lower.indexOf(needle, from)) {
    if (i > from) parts.push(text.slice(from, i));
    parts.push(<mark key={i}>{text.slice(i, i + needle.length)}</mark>);
    from = i + needle.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
};

/** The words around the first match, so it shows in one or two lines. */
const snippetOf = (body: string, q: string) => {
  const i = body.toLowerCase().indexOf(q.trim().toLowerCase());
  if (i <= 40) return body;
  return `…${body.slice(i - 30)}`;
};

/* ── search inside this chat: newest first, a click shows the message ── */
export const SearchPanel: React.FC<{
  conversationId: number;
  myId: number | null;
  onJump: (id: number) => void;
  onClose: () => void;
}> = ({ conversationId, myId, onJump, onClose }) => {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<IChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [search] = useLazySearchChatMessagesQuery();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const runRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(t);
  }, [text]);

  const load = async (more: boolean) => {
    if (q.length < 2) {
      setResults([]);
      setHasMore(false);
      return;
    }
    const run = ++runRef.current;
    setLoading(true);
    setFailed(false);
    try {
      const beforeId = more ? results[results.length - 1]?.id : undefined;
      const res = await search({ conversationId, q, beforeId }).unwrap();
      if (run !== runRef.current || !res.data) return;
      setResults((list) => (more ? [...list, ...res.data!.messages] : res.data!.messages));
      setHasMore(res.data.has_more);
    } catch {
      if (run === runRef.current) setFailed(true);
    } finally {
      if (run === runRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
    // a new search starts from the newest again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, conversationId]);

  return (
    <div className="hdchat-searchpanel" role="search">
      <div className="hdchat-searchpanel-bar">
        <Search size={17} aria-hidden="true" />
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}
          placeholder="Search in this chat"
          aria-label="Search in this chat"
          maxLength={100}
        />
        {loading && <RingSpinner size={16} label="Searching" />}
        <button type="button" className="hdchat-replybar-close" onClick={onClose} aria-label="Close search">
          <X size={16} />
        </button>
      </div>
      {q.length >= 2 && (
        <div className="hdchat-searchpanel-results">
          {failed ? (
            <p className="hdchat-searchpanel-note">Couldn't search. Try again.</p>
          ) : !loading && !results.length ? (
            <p className="hdchat-searchpanel-note">No messages match "{q}"</p>
          ) : (
            <ul>
              {results.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => onJump(m.id)}>
                    <ChatAvatar name={m.sender_name} userId={m.sender_id} size={32} />
                    <span className="hdchat-searchpanel-body">
                      <span className="hdchat-searchpanel-top">
                        <strong>{m.sender_id === myId ? "You" : m.sender_name}</strong>
                        <small>
                          {dayLabel(m.created_at)} · {timeOf(m.created_at)}
                        </small>
                      </span>
                      <span className="hdchat-searchpanel-text">
                        <Marked text={snippetOf(m.body || "", q)} q={q} />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {hasMore && (
                <li className="hdchat-searchpanel-more">
                  <button type="button" onClick={() => void load(true)} disabled={loading}>
                    Show older results
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

/* ── "Seen by": who has read one of my messages in a group ── */
const PeopleSection: React.FC<{ title: string; icon: React.ReactNode; people: IChatPerson[] }> = ({ title, icon, people }) =>
  people.length ? (
    <section className="hdchat-seen-section">
      <h3>
        {icon} {title} · {people.length}
      </h3>
      <ul>
        {people.map((p) => (
          <li key={p.id}>
            <ChatAvatar name={p.name} userId={p.id} size={34} />
            <span>
              <strong>{p.name}</strong>
              {p.designation && <small>{p.designation}</small>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  ) : null;

export const SeenByModal: React.FC<{ message: IChatMessage | null; onClose: () => void }> = ({ message, onClose }) => {
  const { data, isFetching, isError } = useGetChatReceiptsQuery(message?.id || 0, { skip: !message, refetchOnMountOrArgChange: true });
  const r = message && data?.data?.message_id === message.id ? data.data : null;
  const preview = useMemo(() => (message?.kind === "voice" ? "Voice message" : message?.kind === "file" ? fileLabel(message.meta as IFileMeta | null) : message?.body || ""), [message]);
  return (
    <Modal
      open={!!message}
      onCancel={onClose}
      footer={null}
      width={420}
      centered
      zIndex={1300}
      className="hdchat-modal"
      title={
        <div className="hdchat-modal-head">
          <span className="hdchat-modal-icon" aria-hidden="true">
            <Eye size={19} />
          </span>
          <span>
            <strong>Seen by</strong>
            <small className="hdchat-seen-preview">{preview}</small>
          </span>
        </div>
      }
    >
      {!r ? (
        <div className="hdchat-seen-loading">{isError && !isFetching ? "Couldn't load this. Try again." : <RingSpinner size={22} label="Loading" />}</div>
      ) : !r.read.length && !r.delivered.length && !r.waiting.length ? (
        <p className="hdchat-seen-empty">No one else was in the group when this was sent.</p>
      ) : (
        <div className="hdchat-seen">
          <PeopleSection title="Read by" icon={<CheckCheck size={15} className="is-read" />} people={r.read} />
          <PeopleSection title="Delivered to" icon={<CheckCheck size={15} />} people={r.delivered} />
          <PeopleSection title="Not delivered yet" icon={<Clock3 size={14} />} people={r.waiting} />
          {!r.read.length && (
            <p className="hdchat-seen-empty">
              <Check size={14} /> No one has read it yet.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
};
