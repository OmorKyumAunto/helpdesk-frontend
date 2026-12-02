import React from "react";

/** End call / decline: a handset lying flat with both ends down (the familiar "hang up" sign). */
const HangUpIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 8.25c-3.4 0-6.5 1.05-8.85 2.8a2.05 2.05 0 0 0-.8 1.95l.38 2.2a1.6 1.6 0 0 0 1.84 1.3l2.95-.5a1.6 1.6 0 0 0 1.32-1.4l.17-1.55c.95-.33 1.95-.48 2.99-.48s2.04.15 2.99.48l.17 1.55a1.6 1.6 0 0 0 1.32 1.4l2.95.5a1.6 1.6 0 0 0 1.84-1.3l.38-2.2a2.05 2.05 0 0 0-.8-1.95C18.5 9.3 15.4 8.25 12 8.25Z" />
  </svg>
);

export default HangUpIcon;
