import React, { useEffect, useRef, useState } from "react";
import { Input, Tooltip } from "antd";
import { motion, useReducedMotion } from "framer-motion";
import type { Transition } from "framer-motion";
import {
  ArrowDown,
  ArrowsInSimple,
  ArrowsOutSimple,
  Microphone,
  Minus,
  NotePencil,
  PaperPlaneTilt,
  Sparkle,
  Stop,
  X,
} from "@phosphor-icons/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/* The AI Assistant's chat window (AIChatBox fills it). A floating card in the corner, or a large
   centred window when expanded. Light, in the app's style: the AI Assistant capsule's green sparkle,
   the person's messages in dark bubbles like the messenger, answers on white cards with formatting.
   With no conversation yet it shows a welcome with suggested questions. The footer says how many AI
   messages are left today (a daily allowance kept by the server). */

const { TextArea } = Input;

export type ChatRole = "user" | "assistant";
export type ChatMessage = { id: string; role: ChatRole; content: string; ts: number };
export type AiUsage = { used: number; limit: number; remaining: number };

export const fmtTime = (ts: number) => {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(ts));
  } catch {
    const d = new Date(ts);
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
};

function MarkdownBubble({ content }: { content: string }) {
  return (
    <div className="aic-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
          code: ({ children, className, ...props }) =>
            /language-/.test(className || "") ? (
              <pre className="aic-codeblock">
                <code className={className} {...props}>
                  {children}
                </code>
              </pre>
            ) : (
              <code className="aic-code" {...props}>
                {children}
              </code>
            ),
        }}
      >
        {content || ""}
      </ReactMarkdown>
    </div>
  );
}

const AiMark: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <span className="aic-mark" style={{ width: size, height: size }} aria-hidden="true">
    <Sparkle size={Math.round(size * 0.52)} weight="fill" />
  </span>
);

// the "…" placeholder the box adds while the answer starts
const isPlaceholder = (m: ChatMessage) => m.role === "assistant" && ["…", "...", "."].includes((m.content || "").trim());

export default function ChatShell({
  open,
  title,
  subtitle = "Ask about IT problems, your assets and SOPs",
  messages,
  typing,
  inputValue,
  inputPlaceholder,
  onInputChange,
  onSend,
  onStop,
  onMinimize,
  maximized,
  onMaximize,
  onRestore,
  onClose,
  onNewChat,
  suggestions = [],
  onSuggestion,
  usage,
  voiceSupported,
  listening,
  onToggleVoice,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  messages: ChatMessage[];
  typing: boolean;
  inputValue: string;
  inputPlaceholder: string;
  onInputChange: (v: string) => void;
  onSend: () => void;
  onStop?: () => void;
  onMinimize: () => void;
  onClose: () => void;
  maximized?: boolean;
  onMaximize?: () => void;
  onRestore?: () => void;
  /** clears the conversation */
  onNewChat?: () => void;
  /** questions offered on the welcome screen */
  suggestions?: string[];
  onSuggestion?: (text: string) => void;
  /** today's allowance; null while unknown */
  usage?: AiUsage | null;
  voiceSupported: boolean;
  listening: boolean;
  onToggleVoice: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const spring: Transition = reduceMotion ? { type: "tween", duration: 0 } : { type: "spring", stiffness: 480, damping: 36 };
  const bodyRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true); // keep to the bottom only while the person is near it
  const [showJump, setShowJump] = useState(false);
  const [focused, setFocused] = useState(false);

  const scrollToBottom = () => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const onScroll = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
      stickRef.current = near;
      setShowJump(!near);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener("scroll", onScroll);
  }, [open, maximized]);

  const lastText = messages[messages.length - 1]?.content;
  useEffect(() => {
    if (stickRef.current) scrollToBottom();
  }, [messages.length, lastText, typing]);

  useEffect(() => {
    scrollToBottom();
    stickRef.current = true;
    setShowJump(false);
  }, [maximized]);

  // Esc restores the expanded window
  useEffect(() => {
    if (!maximized || !onRestore) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onRestore();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maximized, onRestore]);

  if (!open) return null;

  const outOfMessages = !!usage && usage.remaining <= 0;
  const shown = messages.filter((m) => !(typing && isPlaceholder(m)));
  const empty = shown.length === 0 && !typing;

  // Enter sends, Shift+Enter is a new line
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    if (typing) onStop?.();
    else if (!outOfMessages) onSend();
  };

  const usageText = usage
    ? usage.remaining <= 0
      ? "No AI messages left today · more tomorrow"
      : `${usage.remaining} of ${usage.limit} messages left today`
    : "";

  const card = (
    <>
      <header className="aic-head">
        <div className="aic-who">
          <span className="aic-head-mark">
            <AiMark size={40} />
            <i className="aic-online" aria-hidden="true" />
          </span>
          <span className="aic-who-text">
            <strong>{title}</strong>
            <span>{subtitle}</span>
          </span>
        </div>
        <div className="aic-head-actions">
          {onNewChat && (
            <Tooltip title="New chat">
              <button type="button" className="aic-icon" onClick={onNewChat} aria-label="New chat">
                <NotePencil size={17} />
              </button>
            </Tooltip>
          )}
          {onMaximize && onRestore && (
            <Tooltip title={maximized ? "Restore" : "Expand"}>
              <button type="button" className="aic-icon" onClick={maximized ? onRestore : onMaximize} aria-label={maximized ? "Restore" : "Expand"}>
                {maximized ? <ArrowsInSimple size={17} /> : <ArrowsOutSimple size={17} />}
              </button>
            </Tooltip>
          )}
          {!maximized && (
            <Tooltip title="Minimize">
              <button type="button" className="aic-icon" onClick={onMinimize} aria-label="Minimize">
                <Minus size={17} />
              </button>
            </Tooltip>
          )}
          <Tooltip title="Close">
            <button type="button" className="aic-icon is-close" onClick={onClose} aria-label="Close">
              <X size={17} />
            </button>
          </Tooltip>
        </div>
      </header>

      <div className="aic-body" ref={bodyRef}>
        {empty ? (
          <div className="aic-welcome">
            <AiMark size={64} />
            <h3>How can I help today?</h3>
            <p>Ask about an IT problem, your assets or a company SOP. English, Bangla or Banglish all work.</p>
            {suggestions.length > 0 && (
              <div className="aic-suggestions">
                {suggestions.map((s) => (
                  <button type="button" key={s} className="aic-suggestion" onClick={() => onSuggestion?.(s)} disabled={outOfMessages}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="aic-thread">
            {shown.map((m, i) => {
              const prev = shown[i - 1];
              const next = shown[i + 1];
              const starts = !prev || prev.role !== m.role;
              const ends = !next || next.role !== m.role;
              return (
                <div key={m.id} className={`aic-row is-${m.role}${starts ? " starts" : ""}`}>
                  {m.role === "assistant" && <span className="aic-row-mark">{starts && <AiMark size={26} />}</span>}
                  <div className="aic-col">
                    <div className={`aic-bubble is-${m.role}${starts ? " starts" : ""}${ends ? " ends" : ""}`}>
                      {m.role === "assistant" ? <MarkdownBubble content={m.content} /> : <span className="aic-user-text">{m.content}</span>}
                    </div>
                    {ends && <div className="aic-time">{fmtTime(m.ts)}</div>}
                  </div>
                </div>
              );
            })}
            {typing && shown[shown.length - 1]?.role !== "assistant" && (
              <div className="aic-row is-assistant starts">
                <span className="aic-row-mark">
                  <AiMark size={26} />
                </span>
                <div className="aic-col">
                  <div className="aic-bubble is-assistant starts ends aic-typing" aria-label="The assistant is writing">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {showJump && (
          <button type="button" className="aic-jump" onClick={scrollToBottom} aria-label="Jump to the latest message">
            <ArrowDown size={14} weight="bold" /> Latest
          </button>
        )}
      </div>

      <footer className="aic-foot">
        {outOfMessages ? (
          <div className="aic-limit" role="status">
            You've used all {usage?.limit} AI messages for today. You can ask again tomorrow.
          </div>
        ) : (
          <div className={`aic-composer${focused ? " is-focus" : ""}`}>
            <Tooltip title={!voiceSupported ? "Voice input isn't supported in this browser" : listening ? "Stop voice input" : "Voice input"}>
              <button
                type="button"
                className={`aic-mic${listening ? " is-on" : ""}`}
                onClick={onToggleVoice}
                disabled={!voiceSupported || typing}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
              >
                {listening ? <Stop size={16} weight="fill" /> : <Microphone size={18} />}
              </button>
            </Tooltip>
            <TextArea
              className="aic-input"
              value={inputValue}
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={onKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={inputPlaceholder}
              autoSize={{ minRows: 1, maxRows: maximized ? 6 : 4 }}
              maxLength={2000}
            />
            <Tooltip title={typing ? "Stop" : "Send"}>
              <button
                type="button"
                className={`aic-send${typing ? " is-stop" : ""}`}
                onClick={typing ? onStop : onSend}
                disabled={typing ? !onStop : !inputValue.trim()}
                aria-label={typing ? "Stop" : "Send"}
              >
                {typing ? <Stop size={16} weight="fill" /> : <PaperPlaneTilt size={18} weight="fill" />}
              </button>
            </Tooltip>
          </div>
        )}
        <div className="aic-foot-line">
          <span className={usage && usage.remaining > 0 && usage.remaining <= 5 ? "is-low" : undefined}>{usageText}</span>
          {focused && !outOfMessages && <span className="aic-keys">Enter to send · Shift+Enter for a new line</span>}
        </div>
      </footer>
    </>
  );

  return (
    <>
      <style>{`
        .dbl-chat {
          position: fixed; right: 18px; bottom: 18px; z-index: 2600;
          width: min(440px, calc(100vw - 24px)); height: min(680px, calc(var(--app-vh, 100vh) - 36px));
          display: flex; flex-direction: column; overflow: hidden;
          border-radius: 26px; background: #fff; border: 1px solid #e6ebe8;
          box-shadow: 0 30px 80px rgba(15, 23, 42, 0.24), 0 4px 14px rgba(15, 23, 42, 0.08);
          color: #121826; font-size: 14px;
        }
        .dbl-chat-overlay {
          position: fixed; inset: 0; z-index: 2599; display: grid; place-items: center;
          background: rgba(15, 23, 42, 0.32); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
        }
        .dbl-chat.dbl-chat--max {
          position: relative; right: auto; bottom: auto;
          width: min(920px, calc(100vw - 48px)); height: min(840px, calc(var(--app-vh, 100vh) - 64px));
        }

        /* header */
        .aic-head {
          display: flex; align-items: center; justify-content: space-between; gap: 10px; flex: none;
          padding: 14px 14px 14px 16px;
          background: linear-gradient(180deg, #eef8f3 0%, #ffffff 100%);
          border-bottom: 1px solid #edf1ef;
        }
        .aic-who { display: flex; align-items: center; gap: 12px; min-width: 0; }
        .aic-head-mark { position: relative; flex: none; }
        .aic-online { position: absolute; right: -1px; bottom: -1px; width: 12px; height: 12px; border-radius: 50%; background: #22c55e; border: 2px solid #fff; }
        .aic-who-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
        .aic-who-text strong { font-size: 15.5px; font-weight: 650; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .aic-who-text span { font-size: 12px; color: #6b7480; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .aic-head-actions { display: flex; align-items: center; gap: 2px; flex: none; }
        .aic-icon {
          width: 34px; height: 34px; padding: 0; border: 0; border-radius: 50%;
          display: inline-flex; align-items: center; justify-content: center;
          background: transparent; color: #4b5563; cursor: pointer; transition: background-color 0.15s, color 0.15s;
        }
        .aic-icon:hover { background: rgba(15, 23, 42, 0.06); color: #111827; }
        .aic-icon.is-close:hover { background: #fdeaea; color: #d64545; }
        .aic-icon:focus-visible { outline: 2px solid #10b981; outline-offset: 1px; }

        /* the green sparkle, like the AI Assistant capsule */
        .aic-mark {
          display: inline-grid; place-items: center; flex: none; border-radius: 50%; color: #fff;
          background: linear-gradient(135deg, #10b981, #059669);
          box-shadow: 0 8px 20px rgba(16, 185, 129, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.4);
        }

        /* body */
        .aic-body { position: relative; flex: 1; min-height: 0; overflow-y: auto; background: #f6f8f7; scrollbar-width: thin; scrollbar-color: transparent transparent; }
        .aic-body:hover { scrollbar-color: #cdd5d1 transparent; }
        .aic-thread { display: flex; flex-direction: column; gap: 3px; padding: 18px 16px 12px; max-width: 860px; margin: 0 auto; }
        .aic-row { display: flex; align-items: flex-start; gap: 8px; }
        .aic-row.starts { margin-top: 10px; }
        .aic-row.is-user { justify-content: flex-end; }
        .aic-row-mark { width: 26px; flex: none; }
        .aic-col { display: flex; flex-direction: column; min-width: 0; max-width: 84%; }
        .aic-row.is-user .aic-col { align-items: flex-end; }
        .aic-bubble { padding: 10px 14px; border-radius: 18px; line-height: 1.55; overflow-wrap: anywhere; }
        .aic-bubble.is-user { background: #14161f; color: #fff; }
        .aic-bubble.is-user.starts { border-top-right-radius: 6px; }
        .aic-bubble.is-assistant { background: #fff; border: 1px solid #e7ece9; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
        .aic-bubble.is-assistant.starts { border-top-left-radius: 6px; }
        .aic-user-text { white-space: pre-wrap; }
        .aic-time { margin: 4px 4px 0; font-size: 11px; color: #9aa3ae; }

        /* formatted answers */
        .aic-md > :first-child { margin-top: 0; }
        .aic-md > :last-child { margin-bottom: 0; }
        .aic-md p { margin: 0 0 8px; }
        .aic-md ul, .aic-md ol { margin: 4px 0 8px; padding-left: 20px; }
        .aic-md li { margin: 3px 0; }
        .aic-md h1, .aic-md h2, .aic-md h3, .aic-md h4 { margin: 10px 0 6px; font-size: 14.5px; font-weight: 650; }
        .aic-md strong { font-weight: 650; }
        .aic-md a { color: #047857; text-decoration: underline; text-underline-offset: 2px; }
        .aic-md table { border-collapse: collapse; margin: 6px 0 10px; font-size: 13px; display: block; overflow-x: auto; }
        .aic-md th, .aic-md td { border: 1px solid #e3e8e5; padding: 6px 9px; text-align: left; }
        .aic-md th { background: #f3f6f4; font-weight: 600; }
        .aic-md blockquote { margin: 6px 0; padding: 4px 12px; border-left: 3px solid #a7f3d0; color: #4b5563; }
        .aic-code { padding: 1px 6px; border-radius: 6px; background: #f1f5f3; font-size: 12.5px; }
        .aic-codeblock { margin: 6px 0 10px; padding: 10px 12px; border-radius: 12px; background: #0f172a; color: #e2e8f0; font-size: 12.5px; overflow-x: auto; }

        /* writing… */
        .aic-typing { display: inline-flex; align-items: center; gap: 4px; padding: 14px 16px; }
        .aic-typing i { width: 7px; height: 7px; border-radius: 50%; background: #10b981; opacity: 0.35; animation: aic-dot 1.2s ease-in-out infinite; }
        .aic-typing i:nth-child(2) { animation-delay: 0.15s; }
        .aic-typing i:nth-child(3) { animation-delay: 0.3s; }
        @keyframes aic-dot { 0%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

        /* welcome */
        .aic-welcome { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding: 36px 22px 24px; }
        .aic-welcome h3 { margin: 8px 0 0; font-size: 19px; font-weight: 650; letter-spacing: -0.01em; color: #111827; }
        .aic-welcome p { margin: 0; max-width: 340px; color: #6b7480; font-size: 13.5px; line-height: 1.5; }
        .aic-suggestions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; max-width: 520px; margin-top: 12px; }
        .aic-suggestion {
          padding: 11px 13px; border: 1px solid #e3e9e6; border-radius: 14px; background: #fff;
          color: #1f2937; font: inherit; font-size: 13px; line-height: 1.35; text-align: left; cursor: pointer;
          transition: border-color 0.15s, background-color 0.15s, transform 0.15s;
        }
        .aic-suggestion:hover:not(:disabled) { border-color: #a7f3d0; background: #f0fdf7; transform: translateY(-1px); }
        .aic-suggestion:disabled { opacity: 0.5; cursor: default; }

        .aic-jump {
          position: sticky; bottom: 10px; left: 50%; transform: translateX(-50%);
          display: inline-flex; align-items: center; gap: 5px; margin: 0 auto 6px; padding: 6px 12px;
          border: 1px solid #e3e9e6; border-radius: 999px; background: #fff; color: #047857;
          font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; box-shadow: 0 6px 16px rgba(15, 23, 42, 0.12);
        }

        /* composer */
        .aic-foot { flex: none; padding: 10px 14px 10px; background: #fff; border-top: 1px solid #edf1ef; }
        .aic-composer {
          display: flex; align-items: flex-end; gap: 8px; padding: 6px; border-radius: 22px;
          background: #f6f8f7; border: 1px solid #e5eae7; transition: border-color 0.15s, box-shadow 0.15s, background-color 0.15s;
        }
        .aic-composer.is-focus { background: #fff; border-color: #a7f3d0; box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.12); }
        .aic-input.ant-input, .aic-composer textarea.ant-input {
          flex: 1; min-width: 0; padding: 8px 4px; border: 0 !important; background: transparent !important;
          box-shadow: none !important; resize: none; font-size: 14px; line-height: 1.45;
        }
        .aic-mic, .aic-send {
          width: 38px; height: 38px; flex: none; padding: 0; border: 0; border-radius: 50%;
          display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
          transition: background-color 0.15s, transform 0.15s, opacity 0.15s;
        }
        .aic-mic { background: transparent; color: #4b5563; }
        .aic-mic:hover:not(:disabled) { background: rgba(15, 23, 42, 0.06); }
        .aic-mic.is-on { background: #fee2e2; color: #dc2626; }
        .aic-send { color: #fff; background: linear-gradient(135deg, #10b981, #059669); box-shadow: 0 6px 16px rgba(16, 185, 129, 0.35); }
        .aic-send:hover:not(:disabled) { transform: translateY(-1px); }
        .aic-send.is-stop { background: #14161f; box-shadow: none; }
        .aic-mic:disabled, .aic-send:disabled { opacity: 0.4; cursor: default; transform: none; box-shadow: none; }
        .aic-foot-line { display: flex; justify-content: space-between; gap: 8px; min-height: 18px; margin-top: 6px; padding: 0 6px; font-size: 11.5px; color: #9aa3ae; }
        .aic-foot-line .is-low { color: #b45309; font-weight: 600; }
        .aic-limit {
          padding: 12px 14px; border-radius: 16px; background: #fff7ed; border: 1px solid #fed7aa;
          color: #9a3412; font-size: 13px; line-height: 1.45; text-align: center;
        }

        @media (max-width: 640px) {
          .dbl-chat { right: 8px; left: 8px; bottom: 8px; width: auto; height: min(640px, calc(var(--app-vh, 100vh) - 16px)); border-radius: 22px; }
          .dbl-chat.dbl-chat--max { width: calc(100vw - 16px); height: calc(var(--app-vh, 100vh) - 16px); }
          .aic-suggestions { grid-template-columns: 1fr; }
          .aic-col { max-width: 88%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .aic-typing i { animation: none; opacity: 0.7; }
          .aic-suggestion, .aic-send { transition: none; }
        }
      `}</style>

      {maximized ? (
        <div className="dbl-chat-overlay" onClick={onRestore}>
          <motion.div
            className="dbl-chat dbl-chat--max"
            role="dialog"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.985, y: 10 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            transition={spring}
          >
            {card}
          </motion.div>
        </div>
      ) : (
        <motion.div
          className="dbl-chat"
          role="dialog"
          aria-label={title}
          initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.985 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          transition={spring}
        >
          {card}
        </motion.div>
      )}
    </>
  );
}
