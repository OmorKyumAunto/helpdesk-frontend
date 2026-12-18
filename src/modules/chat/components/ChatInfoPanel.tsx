import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Dropdown, Input, Modal, Popconfirm, Switch, Tooltip, message } from "antd";
import type { MenuProps } from "antd";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Bell, BellOff, Building2, Check, ChevronRight, IdCard, LogOut, Mail, MapPin, MoreHorizontal, Pencil, Phone, PhoneCall, Search, UserPlus, Video, X } from "lucide-react";
import ChatAvatar from "./ChatAvatar";
import ContactPicker from "./ContactPicker";
import ChatMediaView, { MEDIA_PAGE, MediaThumb, useMediaViewer } from "./ChatMediaView";
import {
  useGetChatMediaQuery,
  useAddChatGroupMembersMutation,
  useLeaveChatGroupMutation,
  useMuteChatMutation,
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
import { isMuted, MUTE_CHOICES, MuteFor, muteLabel } from "../utils/mute";
import { useNow } from "../hooks/usePresence";
import { PRESENCE_CLASS, presenceText } from "../utils/presence";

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
  /** goes to a message in the chat (from the media, files and links) */
  onShowInChat?: (messageId: number) => void;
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
const ChatInfoPanel: React.FC<Props> = ({ open, onClose, conversation: c, myId, busy, liveCall, onCall, onSearch, onMessagePerson, onShowInChat, container }) => {
  const [rename, { isLoading: renaming }] = useRenameChatGroupMutation();
  const [setGroupPhoto] = useSetChatGroupPhotoMutation();
  const [removeGroupPhoto] = useRemoveChatGroupPhotoMutation();
  const [addMembers, { isLoading: adding }] = useAddChatGroupMembersMutation();
  const [removeMember] = useRemoveChatGroupMemberMutation();
  const [setAdmin] = useSetChatGroupAdminMutation();
  const [leave, { isLoading: leaving }] = useLeaveChatGroupMutation();
  const [mute, { isLoading: muting }] = useMuteChatMutation();
  const setMute = async (forHow: MuteFor | "off") => {
    if (!c) return;
    try {
      await mute({ id: c.id, for: forHow }).unwrap();
    } catch {
      message.error("That didn't work. Try again.");
    }
  };
  const presenceMap = useAppSelector((s) => s.chat.presenceMap);
  const lastSeenMap = useAppSelector((s) => s.chat.lastSeenMap);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [picking, setPicking] = useState(false);
  const [toAdd, setToAdd] = useState<IChatPerson[]>([]);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false); // a hairline under the header once the details scroll
  // the card shows the chat's details, or its media, files and links
  const [view, setView] = useState<"info" | "media">("info");
  useNow(30000, open);

  // the newest media and how many there are of each, for the "Media, files and links" card
  const { data: mediaRes, error: mediaError } = useGetChatMediaQuery(
    { conversationId: c?.id || 0, type: "media", limit: MEDIA_PAGE },
    { skip: !open || !c, refetchOnMountOrArgChange: true }
  );
  const firstMedia = mediaRes?.data;
  const counts = firstMedia?.counts;
  const total = counts ? counts.media + counts.files + counts.links : undefined;
  const filesClosed = (mediaError as { status?: number } | undefined)?.status === 403;
  const goToMessage = onShowInChat
    ? (id: number) => {
        onClose();
        onShowInChat(id);
      }
    : undefined;
  const { open: openViewer, viewer } = useMediaViewer(goToMessage);

  // Esc closes the pane (the messenger window stays open, see ChatPanel), unless a dialog is up; on the
  // media page it goes back to the details first
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => closeRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || picking || editing) return;
      if (document.querySelector(".ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden), .ant-image-preview-wrap")) return;
      if (view === "media") setView("info");
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, picking, editing, view]);

  useEffect(() => {
    if (!open) setEditing(false);
  }, [open]);

  // back to the details whenever the card opens again or another chat is shown
  useEffect(() => {
    setView("info");
  }, [open, c?.id]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
    setScrolled(false);
  }, [view, open]);

  const isGroup = c?.type === "group";
  const other = c && !isGroup ? c.participants.find((p) => p.id !== myId) : undefined;
  const canAdmin = !!c && isGroup && c.is_admin && c.is_member;
  const canCall = !!c && c.is_member && !busy;

  const status = (id: number) =>
    presenceText(presenceMap[id] || "offline", lastSeenMap[id] ?? c?.participants.find((p) => p.id === id)?.last_seen_at);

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
            // a new card for each view: the details pop open into the larger media window and back
            key={view}
            className={view === "media" ? "hdchat-info is-media" : `hdchat-info${scrolled ? " is-scrolled" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={view === "media" ? "Media, files and links" : isGroup ? "Group info" : "Contact info"}
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <header className="hdchat-info-bar">
              {view === "media" ? (
                <div className="hdchat-info-back">
                  <button type="button" className="hdchat-icon-btn hdchat-round hdchat-soft" onClick={() => setView("info")} aria-label="Back to details">
                    <ArrowLeft size={18} />
                  </button>
                  <span className="hdchat-media-title">
                    <strong>Media, files and links</strong>
                    <small>
                      {c.title}
                      {total !== undefined ? ` · ${total} ${total === 1 ? "item" : "items"}` : ""}
                    </small>
                  </span>
                </div>
              ) : (
                <h2>{isGroup ? "Group info" : "Contact info"}</h2>
              )}
              <button ref={closeRef} type="button" className="hdchat-icon-btn hdchat-round hdchat-soft" onClick={onClose} aria-label="Close details">
                <X size={18} />
              </button>
            </header>

            <div className="hdchat-info-body" ref={bodyRef} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}>
              {view === "media" ? (
                <ChatMediaView key={c.id} conversationId={c.id} myId={myId} scrollRoot={bodyRef} firstMedia={firstMedia} onShowInChat={goToMessage} />
              ) : (
              <>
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
                <p className={!isGroup && other ? PRESENCE_CLASS[presenceMap[other.id] || "offline"] || undefined : undefined}>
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

              {/* like WhatsApp's "Media, links and docs": the newest photos and videos, all of it one click away */}
              <section className="hdchat-info-card hdchat-media-card" aria-label="Media, files and links">
                <button type="button" className="hdchat-media-head" onClick={() => setView("media")}>
                  <span>Media, files and links</span>
                  <span className="hdchat-media-head-count">
                    {total !== undefined ? total : filesClosed ? "" : "…"}
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                </button>
                {filesClosed ? (
                  <p className="hdchat-media-note">You're no longer in this chat, so its files can't be opened.</p>
                ) : (
                  firstMedia &&
                  firstMedia.items.length > 0 && (
                    <div className="hdchat-media-strip">
                      {firstMedia.items.slice(0, 4).map((m, i) => (
                        <MediaThumb key={m.id} m={m} root={bodyRef} onOpen={() => openViewer(firstMedia.items, i)} />
                      ))}
                    </div>
                  )
                )}
              </section>

              {/* like WhatsApp: no notifications or sound from this chat for a while (calls still ring) */}
              {c.is_member && (
                <section className="hdchat-info-card hdchat-mute-card" aria-label="Notifications">
                  <span className="hdchat-mute-icon" aria-hidden="true">
                    {isMuted(c) ? <BellOff size={16} /> : <Bell size={16} />}
                  </span>
                  <span className="hdchat-mute-text">
                    <strong>Mute notifications</strong>
                    <span>{isMuted(c) ? muteLabel(c.muted_until) : "Calls still ring when muted"}</span>
                  </span>
                  {isMuted(c) ? (
                    <Switch checked loading={muting} onChange={() => setMute("off")} aria-label="Mute notifications" />
                  ) : (
                    <Dropdown
                      trigger={["click"]}
                      placement="bottomRight"
                      menu={{ items: MUTE_CHOICES.map((m) => ({ key: m.key, label: m.label })), onClick: ({ key }) => setMute(key as MuteFor) }}
                    >
                      <Switch checked={false} loading={muting} aria-label="Mute notifications" />
                    </Dropdown>
                  )}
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
              </>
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
      {viewer}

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
