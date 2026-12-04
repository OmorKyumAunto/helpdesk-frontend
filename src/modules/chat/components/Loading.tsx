import React from "react";

/* The messenger's loading states (styles in chat.css): shimmering placeholders shaped like what's coming,
   and a slim ring spinner for "loading more". */

/** A slim royal-blue ring that turns. */
export const RingSpinner: React.FC<{ size?: number; label?: string }> = ({ size = 22, label = "Loading" }) => (
  <span className="hd-ring" style={{ width: size, height: size }} role="status" aria-label={label} />
);

/** The chat list while it loads: rows of avatar and two lines. */
export const ChatListSkeleton: React.FC<{ rows?: number }> = ({ rows = 7 }) => (
  <ul className="hdchat-list hd-skeleton-list" aria-label="Loading chats" aria-busy="true">
    {Array.from({ length: rows }, (_, i) => (
      <li key={i} className="hd-skel-row">
        <span className="hd-skel hd-skel-avatar" />
        <span className="hd-skel-lines">
          <span className="hd-skel hd-skel-line" style={{ width: `${58 - (i % 3) * 9}%` }} />
          <span className="hd-skel hd-skel-line is-short" style={{ width: `${82 - (i % 4) * 11}%` }} />
        </span>
      </li>
    ))}
  </ul>
);

/** An opening chat: message bubbles from both sides. */
export const MessagesSkeleton: React.FC = () => {
  const bubbles: { mine: boolean; w: number; h?: number }[] = [
    { mine: false, w: 46 },
    { mine: false, w: 62, h: 52 },
    { mine: true, w: 38 },
    { mine: false, w: 30 },
    { mine: true, w: 56, h: 52 },
    { mine: true, w: 26 },
    { mine: false, w: 50 },
  ];
  return (
    <div className="hd-skel-thread" aria-label="Loading messages" aria-busy="true">
      {bubbles.map((b, i) => (
        <div key={i} className={`hd-skel-msg${b.mine ? " is-mine" : ""}`}>
          {!b.mine && <span className="hd-skel hd-skel-dot" />}
          <span className="hd-skel hd-skel-bubble" style={{ width: `${b.w}%`, height: b.h || 38 }} />
        </div>
      ))}
    </div>
  );
};
