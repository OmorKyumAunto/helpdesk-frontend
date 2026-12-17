import React from "react";
import { Users } from "lucide-react";
import { useAppSelector } from "../../../app/store/store";
import { PhotoImg, usePhoto } from "../utils/photos";
import { PRESENCE_DOT } from "../utils/presence";

/* Round avatar: the person's (or group's) photo when they have one, otherwise initials in a soft colour
   picked from the name. People show a dot for their presence (green active, amber away, red in a call); groups without a photo show a
   small group badge. The `cv-avatar` class is shared with the call cards (modules/calls/CallOverlay.css). */

const PALETTE: Array<[string, string]> = [
  ["#e7eefc", "#2f4f9e"],
  ["#e8f1ea", "#3f6b4b"],
  ["#f6ecf8", "#7a3b8f"],
  ["#fdf0e6", "#9a5420"],
  ["#e6f4f4", "#22706f"],
  ["#f3efe6", "#6b5a2e"],
  ["#fbe9ee", "#9b2f4f"],
  ["#eceafd", "#4b3fb0"],
];

const hash = (text: string) => {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
};

export const initialsOf = (name?: string | null) => {
  const words = (name || "?").replace(/[_.-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
};

type Props = {
  name?: string | null;
  size?: number;
  group?: boolean;
  /** a person: shows the online dot from live presence, and their photo */
  userId?: number | null;
  /** a group: its photo */
  conversationId?: number | null;
  /** a person known only by their employee code */
  employeeId?: string | null;
  /** a photo address given directly (the live photo maps win when they know the person) */
  photo?: string | null;
  /** the signed-in person */
  me?: boolean;
  className?: string;
};

const ChatAvatar: React.FC<Props> = ({ name, size = 44, group = false, userId, conversationId, employeeId, photo, me, className }) => {
  const [bg, ink] = PALETTE[hash(name || "?") % PALETTE.length];
  // the presence dot: green active, amber away, red in a call (none while offline)
  const presence = useAppSelector((s) => (!group && userId ? s.chat.presenceMap[userId] : undefined));
  const dotColor = presence ? PRESENCE_DOT[presence] : null;
  const path = usePhoto({ userId, employeeId, conversationId, group, me, photo });
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [path]);
  const showPhoto = !!path && !failed;
  const dot = Math.round(Math.min(14, Math.max(9, size * 0.26)));
  return (
    <span
      className={`cv-avatar${className ? ` ${className}` : ""}`}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: "50%",
        background: bg,
        color: ink,
        fontWeight: 700,
        fontSize: Math.round(size * 0.36),
        letterSpacing: "-0.02em",
        userSelect: "none",
      }}
      aria-hidden="true"
    >
      {showPhoto ? (
        <PhotoImg
          path={path}
          size={size}
          fallback={null}
          onFail={() => setFailed(true)}
          style={{ position: "absolute", inset: 0 }}
        />
      ) : (
        initialsOf(name)
      )}
      {group && !showPhoto && (
        <i
          style={{
            position: "absolute",
            right: -2,
            bottom: -2,
            width: Math.max(16, size * 0.4),
            height: Math.max(16, size * 0.4),
            borderRadius: "50%",
            background: "#fff",
            color: ink,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 0 0 2px #fff",
          }}
        >
          <Users size={Math.max(9, Math.round(size * 0.22))} strokeWidth={2.4} />
        </i>
      )}
      {dotColor && (
        <i
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            width: dot,
            height: dot,
            borderRadius: "50%",
            background: dotColor,
            boxShadow: "0 0 0 2px #fff",
            transition: "background-color 240ms ease",
          }}
        />
      )}
    </span>
  );
};

export default ChatAvatar;
