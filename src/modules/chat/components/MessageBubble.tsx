import React from "react";
import { Dropdown, Tooltip, message as toast } from "antd";
import type { MenuProps } from "antd";
import { Check, CheckCheck, Clock3, MoreVertical, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, RotateCcw, Users, Video } from "lucide-react";
import { ICallMeta, IChatMessage } from "../types/chatTypes";
import { callLabel, durationText, timeOf } from "../utils/format";
import ChatAvatar from "./ChatAvatar";

export type Tick = "pending" | "sent" | "delivered" | "read" | "failed";

type Props = {
  m: IChatMessage;
  mine: boolean;
  isGroup: boolean;
  first: boolean; // starts a run of messages from the same person
  last: boolean; // ends that run (the time goes under it)
  tick: Tick;
  onDelete: (m: IChatMessage) => void;
  onRetry: (m: IChatMessage) => void;
  onCallBack?: () => void;
};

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

const TickIcon: React.FC<{ tick: Tick }> = ({ tick }) => {
  if (tick === "pending") return <Clock3 size={12} aria-label="Sending" />;
  if (tick === "sent") return <Check size={14} aria-label="Sent" />;
  if (tick === "delivered") return <CheckCheck size={14} aria-label="Delivered" />;
  if (tick === "read") return <CheckCheck size={14} className="is-read" aria-label="Read" />;
  return null;
};

const MessageBubble: React.FC<Props> = ({ m, mine, isGroup, first, last, tick, onDelete, onRetry, onCallBack }) => {
  if (m.kind === "system") {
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

  const menu: MenuProps = {
    items: [
      ...(m.body ? [{ key: "copy", label: "Copy text" }] : []),
      ...(mine && m.id > 0 && !m.deleted ? [{ key: "delete", label: "Delete for everyone", danger: true }] : []),
    ],
    onClick: ({ key }) => {
      if (key === "copy" && m.body) {
        navigator.clipboard?.writeText(m.body).then(() => toast.success("Copied"), () => {});
      }
      if (key === "delete") onDelete(m);
    },
  };

  return (
    <div className={`hdchat-row ${mine ? "is-mine" : "is-theirs"}${first ? " is-first" : ""}${last ? " is-last" : ""}`}>
      <div className="hdchat-stack">
        <div className={`hdchat-bubble${m.deleted ? " is-deleted" : ""}${m.failed ? " is-failed" : ""}`}>
          {!mine && first && (
            <span className="hdchat-bubble-avatar">
              <ChatAvatar name={m.sender_name} userId={m.sender_id} size={30} />
            </span>
          )}
          {isGroup && !mine && first && <div className="hdchat-sender">{m.sender_name}</div>}
          <div className="hdchat-text">
            {m.deleted ? <em>{mine ? "You deleted this message" : "This message was deleted"}</em> : <Linkified text={m.body || ""} />}
          </div>
          {!m.deleted && !m.pending && !m.failed && (
            <Dropdown menu={menu} trigger={["click"]} placement={mine ? "bottomRight" : "bottomLeft"}>
              <button type="button" className="hdchat-bubble-menu" aria-label="Message options">
                <MoreVertical size={14} />
              </button>
            </Dropdown>
          )}
        </div>
        {m.failed ? (
          <Tooltip title="Send again">
            <button type="button" className="hdchat-retry" onClick={() => onRetry(m)}>
              <RotateCcw size={13} /> Not sent · tap to retry
            </button>
          </Tooltip>
        ) : (
          (last || m.pending) && (
            <span className="hdchat-meta">
              {timeOf(m.created_at)}
              {mine && !m.deleted && <TickIcon tick={tick} />}
            </span>
          )
        )}
      </div>
    </div>
  );
};

export default React.memo(MessageBubble);
