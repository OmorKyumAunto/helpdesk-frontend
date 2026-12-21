import React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { MonitorUp } from "lucide-react";

/* "You're sharing your screen · Stop" or "<name> is sharing their screen": a small note at the bottom right
   of the page, in the remote-control chip's spot (callers hide it while that chip shows). Rendered into
   <body>: the call window is moved with a transform, which would pin a fixed child to the window. */
/* `others` (group calls): everyone else who shares, so two shares read "A and B are sharing their screens". */
const othersLine = (names: string[]) =>
  names.length === 1
    ? `${names[0]} is sharing their screen`
    : names.length === 2
      ? `${names[0]} and ${names[1]} are sharing their screens`
      : `${names[0]}, ${names[1]} and ${names.length - 2} more are sharing their screens`;
const ShareChip: React.FC<{ show: boolean; mine: boolean; name?: string; others?: string[]; onStop: () => void }> = ({ show, mine, name, others, onStop }) =>
  createPortal(
    <AnimatePresence>
      {show && (
        <motion.div
          key="share-chip"
          className={`share-chip${mine ? "" : " is-plain"}`}
          role="status"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
        >
          <MonitorUp size={14} />
          <span>{mine ? (others && others.length ? `You and ${others.length === 1 ? others[0] : `${others.length} others`} are sharing` : "You're sharing your screen") : others && others.length ? othersLine(others) : `${name || "They"} is sharing their screen`}</span>
          {mine && (
            <button type="button" onClick={onStop}>
              Stop
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );

export default ShareChip;
