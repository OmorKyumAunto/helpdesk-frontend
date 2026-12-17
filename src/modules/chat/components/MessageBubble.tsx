import React, { useState } from "react";
import { Dropdown, Modal, Popover, Tooltip, message as toast } from "antd";
import type { MenuProps } from "antd";
import { Ban, Check, CheckCheck, Clock3, Forward, MoreVertical, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Pin, Reply, RotateCcw, SmilePlus, Users, Video } from "lucide-react";
import { ICallMeta, IChatMessage, IFileMeta, ISystemMeta } from "../types/chatTypes";
import { downloadFile } from "../utils/files";
import FileMessage, { AlbumGrid } from "./FileMessage";
import { callLabel, durationText, timeOf } from "../utils/format";
import ChatAvatar from "./ChatAvatar";
import { QuickReactions, ReactionPill, ReplyQuote, VoicePlayer, myReaction, replyOf } from "./MessageExtras";

export type Tick = "pending" | "sent" | "delivered" | "read" | "failed";

type Props = {
  /** the message (for an album: its first photo, which carries the caption and the reply) */
  m: IChatMessage;
  /** photos and videos sent together, drawn as one album (m is the first of them) */
  album?: IChatMessage[];
  mine: boolean;
  isGroup: boolean;
  first: boolean; // starts a run of messages from the same person
  last: boolean; // ends that run (the time goes under it)
  tick: Tick;
  onDelete: (m: IChatMessage) => void;
  onForward: (m: IChatMessage | IChatMessage[]) => void;
  onRetry: (m: IChatMessage) => void;
  onCallBack?: () => void;
  myId: number | null;
  onReply: (m: IChatMessage) => void;
  /** sets my reaction; the same emoji again takes it away */
  onReact: (m: IChatMessage, emoji: string) => void;
  /** scrolls to the message a reply quotes */
  onJump: (id: number) => void;
  nameOf: (id: number) => string;
  /** change my text (offered for a day after sending) */
  onEdit?: (m: IChatMessage) => void;
  /** pin or unpin (not for someone who has left the group) */
  onPin?: (m: IChatMessage, pinned: boolean) => void;
  pinned?: boolean;
  /** who has seen my message (groups) */
  onInfo?: (m: IChatMessage) => void;
  /** stop one of my files on its way, or take away one the server refused */
  onCancelFile?: (m: IChatMessage) => void;
};

/** How long after sending a text can still be edited (the server checks too). */
export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const canEditMessage = (m: IChatMessage, myId: number | null) =>
  m.kind === "text" &&
  m.sender_id === myId &&
  m.id > 0 &&
  !m.deleted &&
  !m.pending &&
  !m.failed &&
  !(m.meta as { forwarded?: boolean } | null)?.forwarded &&
  Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS;

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g;

const Linkified: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(URL_RE).map((part, i) =>
      i % 2 === 1 ? (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer">
          {part}
        </a>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    )}
  </>
);

/** My message's state under the bubble: a bolder tick plus a small word, blue once it's been seen. */
const TICK_LABEL: Record<Tick, string> = { pending: "Sending", sent: "Sent", delivered: "Delivered", read: "Seen", failed: "" };
const TickIcon: React.FC<{ tick: Tick }> = ({ tick }) => {
  if (tick === "failed") return null;
  const icon =
    tick === "pending" ? (
      <Clock3 size={12} strokeWidth={2.4} />
    ) : tick === "sent" ? (
      <Check size={15} strokeWidth={2.6} />
    ) : (
      <CheckCheck size={15} strokeWidth={2.6} />
    );
  return (
    <span className={`hdchat-tick hdchat-tick--${tick}`}>
      {icon}
      <span className="hdchat-tick-label">{TICK_LABEL[tick]}</span>
    </span>
  );
};

const MessageBubble: React.FC<Props> = ({ m, album, mine, isGroup, first, last, tick, onDelete, onForward, onRetry, onCallBack, myId, onReply, onReact, onJump, nameOf, onEdit, onPin, pinned = false, onInfo, onCancelFile }) => {
  const [picking, setPicking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  if (m.kind === "system") {
    const sys = m.meta as ISystemMeta | null;
    // "… pinned a message": a click shows that message
    if (sys?.event === "pinned" && sys.message_id) {
      const target = sys.message_id;
      return (
        <div className="hdchat-system" role="note">
          <button type="button" className="hdchat-system-link" onClick={() => onJump(target)}>
            <Pin size={12} aria-hidden="true" /> {m.body}
          </button>
        </div>
      );
    }
    return (
      <div className="hdchat-system" role="note">
        <span>{m.body}</span>
      </div>
    );
  }

  if (m.kind === "call" && m.meta) {
    const meta = m.meta as ICallMeta;
    const missed = meta.outcome !== "completed";
    const Icon = meta.call_type === "group" ? Users : meta.media === "video" ? Video : missed && !mine ? PhoneMissed : mine ? PhoneOutgoing : PhoneIncoming;
    return (
      <div className={`hdchat-row ${mine ? "is-mine" : "is-theirs"}`}>
        <div className={`hdchat-call ${missed ? "is-missed" : ""}`}>
          <span className="hdchat-call-icon">
            <Icon size={17} />
          </span>
          <span className="hdchat-call-text">
            <strong>{callLabel(meta, mine)}</strong>
            <span>
              {timeOf(m.created_at)}
              {meta.outcome === "completed" && meta.duration_sec ? ` · ${durationText(meta.duration_sec)}` : ""}
              {meta.call_type === "group" && meta.people ? ` · ${meta.people} people` : ""}
            </span>
          </span>
          {onCallBack && (
            <Tooltip title={meta.call_type === "group" ? "Call the group" : "Call back"}>
              <button
                type="button"
                className="hdchat-call-back"
                onClick={onCallBack}
                aria-label={meta.call_type === "group" ? "Call the group" : meta.media === "video" ? "Video call back" : "Call back"}
              >
                {meta.media === "video" ? <Video size={16} /> : <Phone size={15} />}
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    );
  }

  const forwarded = !m.deleted && !!(m.meta as { forwarded?: boolean } | null)?.forwarded;
  const isText = m.kind === "text";
  const fileMeta = m.kind === "file" && !m.deleted ? (m.meta as IFileMeta | null) : null;
  const file = fileMeta?.file;
  // an expired photo still shows as a (blurred) photo when its tiny preview is there
  const media = !!album || (!!file && !file.view_once && (!file.state || !!file.preview) && (file.category === "image" || file.category === "video"));
  const doc = !!file && !media;
  const refused = file?.refused;
  const isLive = (x: IChatMessage) => x.id > 0 && !x.deleted && !x.pending && !x.failed;
  const live = album ? album.every(isLive) : isLive(m); // can be replied to, reacted to…
  const pendingNow = album ? album.some((x) => x.pending) : m.pending;
  const lastOne = album ? album[album.length - 1] : m;
  const reply = replyOf(m);
  const mineReaction = myReaction(m, myId);
  const albumMenu: MenuProps = {
    items: [
      ...(live ? [{ key: "reply", label: "Reply" }] : []),
      ...(live ? [{ key: "download-all", label: `Download all (${album?.length || 0})` }] : []),
      ...(fileMeta?.caption ? [{ key: "copy-caption", label: "Copy caption" }] : []),
      ...(live ? [{ key: "forward", label: "Forward all" }] : []),
      ...(onPin && live ? [{ key: "pin", label: pinned ? "Unpin" : "Pin" }] : []),
      ...(onInfo && mine && isGroup && live ? [{ key: "info", label: "Seen by" }] : []),
      ...(mine && live ? [{ key: "delete", label: "Delete all for everyone", danger: true }] : []),
    ],
    onClick: ({ key }) => {
      const items = album || [];
      if (key === "reply") onReply(m);
      if (key === "copy-caption" && fileMeta?.caption) {
        navigator.clipboard?.writeText(fileMeta.caption).then(() => toast.success("Copied"), () => {});
      }
      if (key === "download-all") {
        // one after another (the browser may ask once to allow several downloads)
        void (async () => {
          for (const x of items) {
            await downloadFile(x).catch(() => toast.error("Couldn't download one of the files."));
            await new Promise((r) => window.setTimeout(r, 400));
          }
        })();
      }
      if (key === "forward") onForward(items);
      if (key === "pin") onPin?.(m, !pinned);
      if (key === "info") onInfo?.(lastOne);
      if (key === "delete") {
        Modal.confirm({
          title: `Delete ${items.length} photos and videos for everyone?`,
          content: "They will be removed from this chat for everyone in it.",
          okText: "Delete",
          okButtonProps: { danger: true },
          cancelText: "Cancel",
          centered: true,
          onOk: () => items.forEach((x) => onDelete(x)),
        });
      }
    },
  };
  const singleMenu: MenuProps = {
    items: [
      ...(live ? [{ key: "reply", label: "Reply" }] : []),
      ...(onEdit && canEditMessage(m, myId) ? [{ key: "edit", label: "Edit" }] : []),
      ...(isText && m.body ? [{ key: "copy", label: "Copy text" }] : []),
      ...(file && !file.state && !file.view_once && live ? [{ key: "download", label: "Download" }] : []),
      ...(fileMeta?.caption ? [{ key: "copy-caption", label: "Copy caption" }] : []),
      ...(((isText && m.body) || (file && !file.state && !file.view_once)) && live ? [{ key: "forward", label: "Forward" }] : []),
      ...(onPin && live ? [{ key: "pin", label: pinned ? "Unpin" : "Pin" }] : []),
      ...(onInfo && mine && isGroup && live ? [{ key: "info", label: "Seen by" }] : []),
      ...(mine && live ? [{ key: "delete", label: "Delete for everyone", danger: true }] : []),
    ],
    onClick: ({ key }) => {
      if (key === "reply") onReply(m);
      if (key === "edit") onEdit?.(m);
      if (key === "copy" && m.body) {
        navigator.clipboard?.writeText(m.body).then(() => toast.success("Copied"), () => {});
      }
      if (key === "copy-caption" && fileMeta?.caption) {
        navigator.clipboard?.writeText(fileMeta.caption).then(() => toast.success("Copied"), () => {});
      }
      if (key === "download") void downloadFile(m).catch((e: Error) => toast.error(e.message || "Couldn't download the file."));
      if (key === "forward") onForward(m);
      if (key === "pin") onPin?.(m, !pinned);
      if (key === "info") onInfo?.(m);
      if (key === "delete") onDelete(m);
    },
  };
  const menu = album ? albumMenu : singleMenu;

  return (
    <div
      id={m.id > 0 ? `hdchat-m-${m.id}` : undefined}
      className={`hdchat-row ${mine ? "is-mine" : "is-theirs"}${first ? " is-first" : ""}${last ? " is-last" : ""}${m.reactions?.length && !m.deleted ? " has-reactions" : ""}${picking || menuOpen ? " is-picking" : ""}`}
    >
      <div className="hdchat-stack">
        <div
          className={`hdchat-bubble${m.deleted ? " is-deleted" : ""}${m.failed ? " is-failed" : ""}${m.kind === "voice" && !m.deleted ? " is-voice" : ""}${file ? " is-file" : ""}${media ? " is-media" : ""}${doc ? " is-doc" : ""}${album ? " is-album" : ""}${media && !fileMeta?.caption ? " is-bare" : ""}`}
          onDoubleClick={live ? () => onReact(m, "❤️") : undefined}
        >
          {!mine && first && (
            <span className="hdchat-bubble-avatar">
              <ChatAvatar name={m.sender_name} userId={m.sender_id} size={30} />
            </span>
          )}
          {isGroup && !mine && first && <div className="hdchat-sender">{m.sender_name}</div>}
          {forwarded && (
            <div className="hdchat-forwarded">
              <Forward size={12} aria-hidden="true" /> Forwarded
            </div>
          )}
          {reply && <ReplyQuote reply={reply} myId={myId} onJump={onJump} />}
          {m.deleted ? (
            <div className="hdchat-text">
              <em>{mine ? "You deleted this message" : "This message was deleted"}</em>
            </div>
          ) : m.kind === "voice" ? (
            <VoicePlayer m={m} />
          ) : m.kind === "file" ? (
            <>
              {album ? (
                <AlbumGrid items={album} who={mine ? "You" : m.sender_name || undefined} onCancel={mine ? onCancelFile : undefined} />
              ) : (
                <FileMessage m={m} mine={mine} onCancel={mine && m.id < 0 && onCancelFile ? () => onCancelFile(m) : undefined} />
              )}
              {fileMeta?.caption && (
                <div className="hdchat-text hdchat-caption">
                  <Linkified text={fileMeta.caption} />
                </div>
              )}
            </>
          ) : (
            <div className="hdchat-text">
              <Linkified text={m.body || ""} />
            </div>
          )}
          {!m.deleted && (pinned || m.edited_at) && (
            <div className="hdchat-flags">
              {pinned && (
                <span className="hdchat-flag" title="Pinned">
                  <Pin size={11} aria-hidden="true" /> Pinned
                </span>
              )}
              {m.edited_at && <span className="hdchat-flag">Edited</span>}
            </div>
          )}
          {live && (
            <div className="hdchat-actions">
              <Popover
                open={picking}
                onOpenChange={setPicking}
                trigger="click"
                placement="top"
                arrow={false}
                overlayClassName="hdchat-quick-pop"
                content={
                  <QuickReactions
                    mine={mineReaction}
                    onPick={(e) => {
                      setPicking(false);
                      onReact(m, e);
                    }}
                  />
                }
              >
                <button type="button" className="hdchat-act" aria-label="React" title="React">
                  <SmilePlus size={16} />
                </button>
              </Popover>
              <button type="button" className="hdchat-act" onClick={() => onReply(m)} aria-label="Reply" title="Reply">
                <Reply size={16} />
              </button>
              <Dropdown
                menu={{ ...menu, onClick: (info) => (setMenuOpen(false), menu.onClick?.(info)) }}
                open={menuOpen}
                onOpenChange={setMenuOpen}
                trigger={["click"]}
                placement="bottom"
                dropdownRender={(node) => (
                  <div className="hdchat-menu-pop">
                    <QuickReactions
                      mine={mineReaction}
                      onPick={(e) => {
                        setMenuOpen(false);
                        onReact(m, e);
                      }}
                    />
                    {node}
                  </div>
                )}
              >
                <button type="button" className="hdchat-act is-more" aria-label="Message options" title="More">
                  <MoreVertical size={15} />
                </button>
              </Dropdown>
            </div>
          )}
        </div>
        <ReactionPill m={m} myId={myId} nameOf={nameOf} onReact={onReact} />
        {refused ? (
          <span className="hdchat-refused" role="alert">
            <Ban size={13} aria-hidden="true" />
            <span>Not sent: {refused}</span>
            {onCancelFile && (
              <button type="button" onClick={() => onCancelFile(m)}>
                Remove
              </button>
            )}
          </span>
        ) : m.failed ? (
          <Tooltip title="Send again">
            <button type="button" className="hdchat-retry" onClick={() => onRetry(m)}>
              <RotateCcw size={13} /> Not sent · tap to retry
            </button>
          </Tooltip>
        ) : (
          (last || pendingNow) && (
            <span className="hdchat-meta">
              {timeOf(lastOne.created_at)}
              {mine && !m.deleted && <TickIcon tick={tick} />}
            </span>
          )
        )}
      </div>
    </div>
  );
};

export default React.memo(MessageBubble);
