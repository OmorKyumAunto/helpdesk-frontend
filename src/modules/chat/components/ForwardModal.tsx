import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button, Empty, Input, Modal, Spin, message as toast } from "antd";
import { Check, Forward, Search, X } from "lucide-react";
import ChatAvatar from "./ChatAvatar";
import {
  useGetChatInboxQuery,
  useLazyGetChatContactsQuery,
  useOpenDirectChatMutation,
  useSendChatMessageMutation,
} from "../api/chatEndPoints";
import { IChatMessage, IFileMeta } from "../types/chatTypes";
import { newClientId } from "../utils/format";
import { fileLabel } from "../utils/files";

/* "Forward": pick chats and people, and the message's text is sent to each of them, marked "Forwarded".
   One list with one search box: the chats you already have (people and groups) first, then other people.
   The server copies the text from the original message (forward_of), so it is forwarded as it was written. */

type Props = {
  /** the message being forwarded (or every photo of an album, sent in order); null keeps the dialog closed */
  message: IChatMessage | IChatMessage[] | null;
  onClose: () => void;
};

type Target = {
  key: string;
  name: string;
  sub: string;
  group?: boolean;
  /** a chat that exists already */
  conversationId?: number;
  /** a person: their one-to-one chat is opened (or found) when the message is sent */
  userId?: number;
};

/** How many chats one forward can go to. */
const MAX_TARGETS = 10;

const ForwardModal: React.FC<Props> = ({ message, onClose }) => {
  const open = !!message;
  const list = message ? (Array.isArray(message) ? message : [message]) : [];
  const quote =
    list.length > 1
      ? `🖼 ${list.length} photos and videos`
      : list[0]?.kind === "file"
        ? fileLabel(list[0].meta as IFileMeta | null)
        : list[0]?.body;
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [chosen, setChosen] = useState<Target[]>([]);
  const [sending, setSending] = useState(false);
  const timer = useRef<number | null>(null);

  const { data: inbox, isFetching: loadingChats } = useGetChatInboxQuery(
    { limit: 12, ...(term ? { search: term } : {}) },
    { skip: !open, refetchOnMountOrArgChange: true }
  );
  const [fetchContacts, { data: contacts, isFetching: loadingPeople }] = useLazyGetChatContactsQuery();
  const [openDirect] = useOpenDirectChatMutation();
  const [sendRest] = useSendChatMessageMutation();

  // the search runs a moment after typing stops
  useEffect(() => {
    if (!open) return undefined;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTerm(search.trim()), search ? 250 : 0);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [search, open]);

  useEffect(() => {
    if (open) fetchContacts({ search: term, limit: 20 });
  }, [open, term, fetchContacts]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setTerm("");
      setChosen([]);
      setSending(false);
    }
  }, [open]);

  const chats: Target[] = useMemo(
    () =>
      (inbox?.data || [])
        .filter((c) => c.is_member)
        .map((c) => ({
          key: `c:${c.id}`,
          name: c.title,
          sub: c.type === "group" ? `Group · ${c.member_count} people` : c.other_user?.employee_id || "Chat",
          group: c.type === "group",
          conversationId: c.id,
          userId: c.type === "direct" ? c.other_user?.id : undefined,
        })),
    [inbox]
  );
  // people you have no chat with in the list above
  const people: Target[] = useMemo(() => {
    const inChats = new Set(chats.map((c) => c.userId).filter(Boolean));
    return (contacts?.data || [])
      .filter((p) => !inChats.has(p.id))
      .map((p) => ({
        key: `u:${p.id}`,
        name: p.name,
        sub: [p.designation, p.department, p.employee_id].filter(Boolean).join(" · "),
        userId: p.id,
      }));
  }, [contacts, chats]);

  const isChosen = (t: Target) => chosen.some((x) => x.key === t.key);
  const toggle = (t: Target) => {
    if (isChosen(t)) return setChosen((list) => list.filter((x) => x.key !== t.key));
    if (chosen.length >= MAX_TARGETS) return void toast.info(`You can forward to ${MAX_TARGETS} chats at a time.`);
    setChosen((list) => [...list, t]);
  };

  const submit = async () => {
    if (!list.length || !chosen.length || sending) return;
    setSending(true);
    const failed: string[] = [];
    for (const t of chosen) {
      try {
        let conversationId = t.conversationId;
        if (!conversationId && t.userId) conversationId = (await openDirect(t.userId).unwrap()).data?.id;
        if (!conversationId) throw new Error("no chat");
        // an album goes in the order it was sent
        for (const one of list) await sendRest({ conversationId, body: one.body || "", client_id: newClientId(), forward_of: one.id }).unwrap();
      } catch {
        failed.push(t.name);
      }
    }
    setSending(false);
    const sent = chosen.length - failed.length;
    if (sent) toast.success(sent === 1 ? "Forwarded" : `Forwarded to ${sent} chats`);
    if (failed.length) toast.error(`Couldn't forward to ${failed.join(", ")}.`);
    if (!failed.length) onClose();
    else setChosen((list) => list.filter((t) => failed.includes(t.name)));
  };

  const row = (t: Target) => {
    const on = isChosen(t);
    return (
      <button type="button" key={t.key} role="option" aria-selected={on} className={`hdchat-person${on ? " is-chosen" : ""}`} onClick={() => toggle(t)}>
        <ChatAvatar name={t.name} userId={t.group ? undefined : t.userId} group={t.group} conversationId={t.conversationId} size={38} />
        <span className="hdchat-person-text">
          <span className="hdchat-person-name">
            <span className="hdchat-person-label">{t.name}</span>
          </span>
          {t.sub && <span className="hdchat-person-sub">{t.sub}</span>}
        </span>
        <span className={`hdchat-check${on ? " is-on" : ""}`}>{on && <Check size={13} strokeWidth={3} />}</span>
      </button>
    );
  };

  const loading = (loadingChats || loadingPeople) && !chats.length && !people.length;

  return (
    <Modal
      open={open}
      onCancel={sending ? undefined : onClose}
      destroyOnClose
      centered
      width={500}
      className="hdchat-modal"
      title={
        <div className="hdchat-modal-head">
          <span className="hdchat-modal-icon" aria-hidden="true">
            <Forward size={19} />
          </span>
          <span>
            <strong>Forward message</strong>
            <small>Pick the chats or people to send it to</small>
          </span>
        </div>
      }
      footer={
        <div className="hdchat-modal-foot">
          <span className="hdchat-modal-hint" aria-live="polite">
            {chosen.length ? `${chosen.length} selected` : "Nothing selected yet"}
          </span>
          <Button onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button type="primary" loading={sending} disabled={!chosen.length} onClick={submit}>
            Forward
          </Button>
        </div>
      }
    >
      <blockquote className="hdchat-forward-quote">{quote}</blockquote>
      {chosen.length > 0 && (
        <div className="hdchat-chips" aria-label="Forward to">
          {chosen.map((t) => (
            <span key={t.key} className="hdchat-chip">
              <ChatAvatar name={t.name} userId={t.group ? undefined : t.userId} group={t.group} conversationId={t.conversationId} size={24} />
              <span className="hdchat-chip-name">{t.name}</span>
              <button type="button" aria-label={`Remove ${t.name}`} onClick={() => toggle(t)}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className={`hdchat-picker${sending ? " hdchat-busy" : ""}`}>
        <Input
          allowClear
          autoFocus
          prefix={<Search size={15} className="hdchat-muted" />}
          placeholder="Search chats and people"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="hdchat-picker-search"
        />
        <div className="hdchat-picker-list" role="listbox" aria-multiselectable="true">
          {loading ? (
            <div className="hdchat-center">
              <Spin />
            </div>
          ) : !chats.length && !people.length ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={term ? "No chat or person matches that search" : "No chats yet"} />
          ) : (
            <>
              {chats.length > 0 && <div className="hdchat-picker-label">Your chats</div>}
              {chats.map(row)}
              {people.length > 0 && <div className="hdchat-picker-label">People</div>}
              {people.map(row)}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default ForwardModal;
