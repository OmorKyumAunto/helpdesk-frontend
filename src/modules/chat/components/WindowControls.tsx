import React from "react";
import { Tooltip } from "antd";
import { Maximize2, Minimize2, Minus, X } from "lucide-react";

/** What the messenger window (ChatPanel) can do: minimise, expand / restore, close. */
export type WindowActions = {
  maximized: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
};

/* Minimise, expand and close for the messenger window. Shown in the open chat's header (or over the
   welcome screen when no chat is open, without Minimize), and in the chat list's header where the
   window fills a small screen (there with close only: the window is already as big as it gets, and
   no chat is open). See chat.css. */
const WindowControls: React.FC<WindowActions & { className?: string; canMinimize?: boolean }> = ({
  maximized,
  onMinimize,
  onToggleMaximize,
  onClose,
  className = "",
  canMinimize = false,
}) => (
  <div className={`hdchat-winctl ${className}`} role="group" aria-label="Messages window">
    {/* only an open chat can be minimised (it becomes a round head above the messenger button) */}
    {canMinimize && (
      <Tooltip title="Minimize">
        <button type="button" className="hdchat-winbtn is-min" onClick={onMinimize} aria-label="Minimize chat">
          <Minus size={18} />
        </button>
      </Tooltip>
    )}
    <Tooltip title={maximized ? "Restore" : "Expand"}>
      <button
        type="button"
        className="hdchat-winbtn is-max"
        onClick={onToggleMaximize}
        aria-label={maximized ? "Restore messages window" : "Expand messages window"}
      >
        {maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </button>
    </Tooltip>
    <Tooltip title="Close">
      <button type="button" className="hdchat-winbtn is-close" onClick={onClose} aria-label="Close messages">
        <X size={18} />
      </button>
    </Tooltip>
  </div>
);

export default WindowControls;
