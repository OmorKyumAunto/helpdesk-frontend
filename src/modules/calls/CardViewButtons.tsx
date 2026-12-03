import React from "react";
import { Maximize2, Minus } from "lucide-react";

/** Minimise and expand, on the pill of a live call (one-to-one and group). */
const CardViewButtons: React.FC<{ onMinimize: () => void; onExpand: () => void }> = ({ onMinimize, onExpand }) => (
  <span className="callcard-win">
    <button type="button" className="callcard-winbtn" onClick={onMinimize} aria-label="Minimize call" title="Minimize">
      <Minus size={17} />
    </button>
    <button type="button" className="callcard-winbtn" onClick={onExpand} aria-label="Expand call" title="Expand">
      <Maximize2 size={15} />
    </button>
  </span>
);

export default CardViewButtons;
