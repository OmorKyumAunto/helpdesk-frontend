import React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { MonitorUp } from "lucide-react";

/* "You're sharing your screen · Stop" or "<name> is sharing their screen": a small note at the bottom right
   of the page, in the remote-control chip's spot (callers hide it while that chip shows). Rendered into
   <body>: the call window is moved with a transform, which would pin a fixed child to the window. */
const ShareChip: React.FC<{ show: boolean; mine: boolean; name?: string; onStop: () => void }> = ({ show, mine, name, onStop }) =>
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
          <span>{mine ? "You're sharing your screen" : `${name || "They"} is sharing their screen`}</span>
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
