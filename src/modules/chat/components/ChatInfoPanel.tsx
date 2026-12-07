import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Dropdown, Input, Modal, Popconfirm, Tooltip, message } from "antd";
import type { MenuProps } from "antd";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Check, IdCard, LogOut, Mail, MapPin, MoreHorizontal, Pencil, Phone, PhoneCall, Search, UserPlus, Video, X } from "lucide-react";
import ChatAvatar from "./ChatAvatar";
import ContactPicker from "./ContactPicker";
import {
  useAddChatGroupMembersMutation,
  useLeaveChatGroupMutation,
  useRemoveChatGroupMemberMutation,
  useRemoveChatGroupPhotoMutation,
  useRenameChatGroupMutation,
  useSetChatGroupAdminMutation,
  useSetChatGroupPhotoMutation,
} from "../api/chatEndPoints";
import PhotoChanger from "./PhotoChanger";
import { usePhoto } from "../utils/photos";
import { IChatPerson, IConversationDetails } from "../types/chatTypes";
import { useAppSelector } from "../../../app/store/store";
import { lastSeenText } from "../utils/format";
import { useNow } from "../hooks/usePresence";

type Props = {
  open: boolean;
  onClose: () => void;
  conversation: IConversationDetails | undefined;
  myId: number | null;
  /** already in a call: the call buttons are off */
  busy: boolean;
  /** a group call is going on in this chat */
  liveCall: boolean;
  onCall: (media: "audio" | "video") => void;
  /** opens the search bar in the conversation (a one-to-one chat has no search button of its own) */
  onSearch: () => void;
  onMessagePerson: (userId: number) => void;
  /** the messenger's root: the card is centred over the whole messenger (falls back to in place) */
  container?: HTMLElement | null;
};

const errorText = (e: unknown, fallback: string) =>
  (e as { data?: { message?: string } })?.data?.message || fallback;

/** One fact in the details grid: a small label with its icon, the value under it. */
const Detail: React.FC<{ icon: React.ReactNode; label: string; value?: string | null; href?: string; wide?: boolean }> = ({
  icon,
  label,
  value,
  href,
  wide,
}) =>
  value ? (
    <div className={`hdchat-info-detail${wide ? " is-wide" : ""}`}>
      <span className="hdchat-info-detail-label">
        {icon}
        {label}
      </span>
      {href ? (
        <a className="hdchat-info-detail-value" href={href}>
          {value}
        </a>
      ) : (
        <strong className="hdchat-info-detail-value">{value}</strong>
      )}
    </div>
  ) : null;

/* Details of the open chat as a card centred over the messenger (inside its window, not the page):
   the other person's profile, or a group's members with the admin actions. */
const ChatInfoPanel: React.FC<Props> = ({ open, onClose, conversation: c, myId, busy, liveCall, onCall, onSearch, onMessagePerson, container }) => {
  const [rename, { isLoading: renaming }] = useRenameChatGroupMutation();
  const [setGroupPhoto] = useSetChatGroupPhotoMutation();
  const [removeGroupPhoto] = useRemoveChatGroupPhotoMutation();
  const [addMembers, { isLoading: adding }] = useAddChatGroupMembersMutation();
  const [removeMember] = useRemoveChatGroupMemberMutation();
  const [setAdmin] = useSetChatGroupAdminMutation();
  const [leave, { isLoading: leaving }] = useLeaveChatGroupMutation();
  const onlineMap = useAppSelector((s) => s.chat.onlineMap);
  const lastSeenMap = useAppSelector((s) => s.chat.lastSeenMap);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [picking, setPicking] = useState(false);
  const [toAdd, setToAdd] = useState<IChatPerson[]>([]);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useNow(30000, open);

  // Esc closes the pane (the messenger window stays open, see ChatPanel), unless a dialog is up
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => closeRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || picking || editing) return;
      if (document.querySelector(".ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden)")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, picking, editing]);

  useEffect(() => {
    if (!open) setEditing(false);
  }, [open]);

  const isGroup = c?.type === "group";
  const other = c && !isGroup ? c.participants.find((p) => p.id !== myId) : undefined;
  const canAdmin = !!c && isGroup && c.is_admin && c.is_member;
  const canCall = !!c && c.is_member && !busy;

  const status = (id: number) =>
    onlineMap[id] ? "Online" : lastSeenText(lastSeenMap[id] ?? c?.participants.find((p) => p.id === id)?.last_seen_at);

  // an empty name is fine: the group then shows its members' names
  const saveTitle = async () => {
    if (!c) return;
    try {
      await rename({ id: c.id, title: title.trim() }).unwrap();
      setEditing(false);
    } catch (e) {
      message.error(errorText(e, "Couldn't rename the group."));
    }
  };

  const submitAdd = async () => {
    if (!c) return;
    try {
      await addMembers({ id: c.id, user_ids: toAdd.map((p) => p.id) }).unwrap();
      setPicking(false);
      setToAdd([]);
    } catch (e) {
      message.error(errorText(e, "Couldn't add people."));
    }
  };

  const memberMenu = (userId: number, isAdmin: boolean): MenuProps => ({
    items: [
      { key: "msg", label: "Message" },
      ...(canAdmin
        ? [
            { key: "admin", label: isAdmin ? "Dismiss as admin" : "Make group admin" },
            { type: "divider" as const },
            { key: "remove", label: "Remove from group", danger: true },
          ]
        : []),
    ],
    onClick: async ({ key }) => {
      if (!c) return;
      try {
        if (key === "msg") onMessagePerson(userId);
        if (key === "admin") await setAdmin({ id: c.id, userId, is_admin: !isAdmin }).unwrap();
        if (key === "remove") await removeMember({ id: c.id, userId }).unwrap();
      } catch (e) {
        message.error(errorText(e, "That didn't work. Try again."));
      }
    },
  });

  const doLeave = async () => {
    if (!c) return;
    try {
      await leave(c.id).unwrap();
      onClose();
    } catch (e) {
      message.error(errorText(e, "Couldn't leave the group."));
    }
  };

  const callTip = busy ? "You're already in a call" : c && !c.is_member ? "You're not in this group" : undefined;

  const card = (
    <AnimatePresence>
      {open && c && (
          <motion.div
            key="scrim"
            className="hdchat-info-scrim"
            // a click beside the card closes it (the messenger stays open)
            onClick={(e) => e.target === e.currentTarget && onClose()}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.16 } }}
            transition={{ duration: 0.18 }}
          >
          <motion.section
            className="hdchat-info"
            role="dialog"
            aria-modal="true"
            aria-label={isGroup ? "Group info" : "Contact info"}
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <header className="hdchat-info-bar">
              <h2>{isGroup ? "Group info" : "Contact info"}</h2>
              <button ref={closeRef} type="button" className="hdchat-icon-btn hdchat-round hdchat-soft" onClick={onClose} aria-label="Close details">
                <X size={18} />
              </button>
            </header>

            <div className="hdchat-info-body">
              <div className="hdchat-info-hero">
                <span className="hdchat-info-avatar">
                  {canAdmin ? (
                    // group admins can change the group's photo
                    <GroupPhoto
                      conversationId={c.id}
                      upload={(jpeg) => {
                        const form = new FormData();
                        form.append("photo", jpeg, "photo.jpg");
                        return setGroupPhoto({ id: c.id, form }).unwrap();
                      }}
                      remove={() => removeGroupPhoto(c.id).unwrap()}
                    >
                      <ChatAvatar name={c.title} group conversationId={c.id} size={80} />
                    </GroupPhoto>
                  ) : (
                    <ChatAvatar name={c.title} group={isGroup} userId={other?.id} conversationId={c.id} size={80} />
                  )}
                </span>
                {editing ? (
                  <div className="hdchat-info-edit">
                    <Input
                      value={title}
                      maxLength={120}
                      autoFocus
                      onChange={(e) => setTitle(e.target.value)}
                      onPressEnter={saveTitle}
                      onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
                      placeholder="Group name (empty: members' names)"
                      aria-label="Group name"
                    />
                    <Button type="primary" icon={<Check size={15} />} loading={renaming} onClick={saveTitle} aria-label="Save name" />
                  </div>
                ) : (
                  <h3>
                    <span>{c.title}</span>
                    {canAdmin && (
                      <Tooltip title={c.named === false ? "Name this group" : "Rename group"}>
                        <button
                          type="button"
                          className="hdchat-icon-btn is-small"
                          aria-label="Rename group"
                          onClick={() => {
                            setTitle(c.named === false ? "" : c.title);
                            setEditing(true);
                          }}
                        >
                          <Pencil size={14} />
                        </button>
                      </Tooltip>
                    )}
                  </h3>
                )}
                <p className={!isGroup && other && onlineMap[other.id] ? "is-online" : undefined}>
                  {isGroup ? `Group · ${c.participants.length} members` : other ? status(other.id) : ""}
                </p>
                {!isGroup && other?.designation && <p className="hdchat-info-role">{other.designation}</p>}
              </div>

              <div className="hdchat-info-actions">
                {isGroup && liveCall ? (
                  <Tooltip title={callTip}>
                    <button type="button" className="hdchat-info-action is-live" onClick={() => onCall("audio")} disabled={!canCall}>
                      <PhoneCall size={17} />
                      Join call
                    </button>
                  </Tooltip>
                ) : (
                  <>
                    <Tooltip title={callTip}>
                      <button type="button" className="hdchat-info-action is-primary" onClick={() => onCall("audio")} disabled={!canCall}>
                        <Phone size={17} />
                        {isGroup ? "Group call" : "Voice call"}
                      </button>
                    </Tooltip>
                    <Tooltip title={callTip}>
                      <button type="button" className="hdchat-info-action" onClick={() => onCall("video")} disabled={!canCall}>
                        <Video size={17} />
                        Video call
                      </button>
                    </Tooltip>
                  </>
                )}
                <Tooltip title="Search in this chat">
                  <button type="button" className="hdchat-info-action is-icon" onClick={onSearch} aria-label="Search in this chat">
                    <Search size={17} />
                  </button>
                </Tooltip>
                {canAdmin && (
                  <Tooltip title="Add people">
                    <button type="button" className="hdchat-info-action is-icon" onClick={() => setPicking(true)} aria-label="Add people">
                      <UserPlus size={17} />
                    </button>
                  </Tooltip>
                )}
              </div>

              {!isGroup && other && (other.department || other.unit_name || other.employee_id || other.email) && (
                <section className="hdchat-info-grid" aria-label="Details">
                  <Detail icon={<Building2 size={13} />} label="Department" value={other.department} />
                  <Detail icon={<MapPin size={13} />} label="Unit" value={other.unit_name} />
                  <Detail icon={<IdCard size={13} />} label="Employee ID" value={other.employee_id} wide />
                  <Detail icon={<Mail size={13} />} label="Email" value={other.email} href={other.email ? `mailto:${other.email}` : undefined} wide />
                </section>
              )}

              {isGroup && (
                <section className="hdchat-info-card" aria-label="Members">
                  <div className="hdchat-info-title">
                    <span>{c.participants.length} members</span>
                  </div>
                  {c.participants.map((p) => (
                    <div key={p.id} className="hdchat-member">
                      <ChatAvatar name={p.name} userId={p.id} size={38} />
                      <div className="hdchat-person-text">
                        <span className="hdchat-person-name">
                          <span className="hdchat-person-label">{p.id === myId ? "You" : p.name}</span>
                          {p.is_admin && <em className="hdchat-role">Admin</em>}
                        </span>
                        <span className="hdchat-person-sub">{p.designation || p.unit_name || status(p.id)}</span>
                      </div>
                      {p.id !== myId && (
                        <Dropdown menu={memberMenu(p.id, p.is_admin)} trigger={["click"]} placement="bottomRight">
                          <button type="button" className="hdchat-icon-btn is-small" aria-label={`Options for ${p.name}`}>
                            <MoreHorizontal size={16} />
                          </button>
                        </Dropdown>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {isGroup && c.is_member && (
                <Popconfirm
                  title="Leave this group?"
                  description="You won't get its messages any more."
                  okText="Leave"
                  okButtonProps={{ danger: true }}
                  onConfirm={doLeave}
                >
                  <button type="button" className="hdchat-leave" disabled={leaving}>
                    <LogOut size={16} /> Leave group
                  </button>
                </Popconfirm>
              )}
            </div>
          </motion.section>
          </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {container ? createPortal(card, container) : card}

      {c && (
          <Modal
            open={picking}
            title="Add people"
            onCancel={() => {
              setPicking(false);
              setToAdd([]);
            }}
            onOk={submitAdd}
            okText={toAdd.length ? `Add ${toAdd.length}` : "Add"}
            okButtonProps={{ disabled: !toAdd.length, loading: adding }}
            destroyOnClose
            width={480}
            className="hdchat-modal"
          >
            <ContactPicker
              mode="multi"
              selected={toAdd}
              onToggle={(p) => setToAdd((l) => (l.some((x) => x.id === p.id) ? l.filter((x) => x.id !== p.id) : [...l, p]))}
              exclude={c.participants.map((p) => p.id)}
              autoFocus
            />
          </Modal>
      )}
    </>
  );
};

export default ChatInfoPanel;

/** The group's avatar with the camera that changes its photo (group admins). */
const GroupPhoto: React.FC<{
  conversationId: number;
  upload: (jpeg: Blob) => Promise<unknown>;
  remove: () => Promise<unknown>;
  children: React.ReactNode;
}> = ({ conversationId, upload, remove, children }) => {
  const photo = usePhoto({ group: true, conversationId });
  return (
    <PhotoChanger title="Group photo" label="Change group photo" hasPhoto={!!photo} upload={upload} remove={remove} badgeSize={28}>
      {children}
    </PhotoChanger>
  );
};
