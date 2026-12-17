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

/* The AI Assistant's chat window (AIChatBox fills it). It opens as a small window in the corner and
   can be expanded to a large centred one. It looks like the messenger (modules/chat/chat.css): white
   header, mint thread, the assistant's answers in white bubbles with formatting, the person's in light
   blue, a white pill composer with a black send button. The AI Assistant capsule's green sparkle marks
   the assistant. With no conversation yet it shows a welcome with suggested questions. The footer says
   how many AI messages are left today (a daily allowance kept by the server). */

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
  subtitle = "Online · IT, assets, SOPs",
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
            <AiMark size={44} />
          </span>
          <span className="aic-who-text">
            <strong>{title}</strong>
            <span className="aic-sub">{typing ? "Writing…" : subtitle}</span>
          </span>
        </div>
        <div className="aic-head-actions">
          {onNewChat && (
            <Tooltip title="New chat">
              <button type="button" className="aic-icon" onClick={onNewChat} aria-label="New chat">
                <NotePencil size={18} />
              </button>
            </Tooltip>
          )}
          {onMaximize && onRestore && (
            <Tooltip title={maximized ? "Make smaller" : "Expand"}>
              <button type="button" className="aic-icon" onClick={maximized ? onRestore : onMaximize} aria-label={maximized ? "Make smaller" : "Expand"}>
                {maximized ? <ArrowsInSimple size={18} /> : <ArrowsOutSimple size={18} />}
              </button>
            </Tooltip>
          )}
          {!maximized && (
            <Tooltip title="Minimize">
              <button type="button" className="aic-icon" onClick={onMinimize} aria-label="Minimize">
                <Minus size={18} />
              </button>
            </Tooltip>
          )}
          <Tooltip title="Close">
            <button type="button" className="aic-icon is-close" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </Tooltip>
        </div>
      </header>

      <div className="aic-body" ref={bodyRef}>
        {empty ? (
          <div className="aic-welcome">
            <span className="aic-welcome-icon">
              <AiMark size={52} />
            </span>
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
                <div key={m.id} className={`aic-row is-${m.role}${starts ? " starts" : ""}${ends ? " ends" : ""}`}>
                  <div className="aic-col">
                    <div className={`aic-bubble is-${m.role}`}>
                      {m.role === "assistant" && starts && (
                        <span className="aic-row-mark">
                          <AiMark size={30} />
                        </span>
                      )}
                      {m.role === "assistant" ? <MarkdownBubble content={m.content} /> : <span className="aic-user-text">{m.content}</span>}
                    </div>
                    {ends && <div className="aic-time">{fmtTime(m.ts)}</div>}
                  </div>
                </div>
              );
            })}
            {typing && shown[shown.length - 1]?.role !== "assistant" && (
              <div className="aic-row is-assistant starts ends">
                <div className="aic-col">
                  <div className="aic-bubble is-assistant aic-typing" aria-label="The assistant is writing">
                    <span className="aic-row-mark">
                      <AiMark size={30} />
                    </span>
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
            <ArrowDown size={16} weight="bold" />
          </button>
        )}
      </div>

      <footer className="aic-foot">
        {outOfMessages ? (
          <div className="aic-limit" role="status">
            You've used all {usage?.limit} AI messages for today. You can ask again tomorrow.
          </div>
        ) : (
          <div className="aic-composer">
            <Tooltip title={!voiceSupported ? "Voice input isn't supported in this browser" : listening ? "Stop voice input" : "Voice input"}>
              <button
                type="button"
                className={`aic-mic${listening ? " is-on" : ""}`}
                onClick={onToggleVoice}
                disabled={!voiceSupported || typing}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
              >
                {listening ? <Stop size={16} weight="fill" /> : <Microphone size={19} />}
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
                {typing ? <Stop size={16} weight="fill" /> : <PaperPlaneTilt size={19} weight="fill" />}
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
        @import url("https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600&display=swap");

        /* The messenger's look (modules/chat/chat.css): white window, mint thread with rounded top
           corners, white bubbles for the assistant, light blue for the person, white pill composer
           with a black round send button. */
        .dbl-chat {
          --aic-ink: #121417; --aic-text: #1d2127; --aic-text-2: #5d636c; --aic-text-3: #9097a1;
          --aic-thread: #eef5f2; --aic-green: #4caf6e;
          position: fixed; right: 18px; bottom: 18px; z-index: 2600;
          width: min(420px, calc(100vw - 24px)); height: min(640px, calc(var(--app-vh, 100vh) - 36px));
          display: flex; flex-direction: column; overflow: hidden;
          border-radius: 20px; background: #fff; border: 1px solid #e6e8ef;
          box-shadow: 0 30px 80px rgba(15, 23, 42, 0.28), 0 4px 14px rgba(15, 23, 42, 0.08);
          color: var(--aic-text); font-family: "Outfit", "Segoe UI", system-ui, -apple-system, sans-serif; font-size: 14.5px;
          transform-origin: bottom right;
        }
        .dbl-chat-overlay {
          position: fixed; inset: 0; z-index: 2599; display: grid; place-items: center;
          background: rgba(15, 23, 42, 0.32); -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px);
        }
        .dbl-chat.dbl-chat--max {
          position: relative; right: auto; bottom: auto; border-radius: 24px;
          width: min(940px, calc(100vw - 48px)); height: min(840px, calc(var(--app-vh, 100vh) - 64px));
        }

        /* header, like the messenger's conversation header */
        .aic-head {
          display: flex; align-items: center; justify-content: space-between; gap: 10px; flex: none;
          min-height: 72px; padding: 12px 12px 12px 14px; background: #fff;
        }
        .dbl-chat--max .aic-head { min-height: 78px; padding: 14px 18px 14px 20px; }
        .aic-who { display: flex; align-items: center; gap: 12px; min-width: 0; }
        .aic-head-mark { position: relative; flex: none; line-height: 0; }
        .aic-who-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; }
        .aic-who-text strong {
          font-size: 17px; font-weight: 500; letter-spacing: -0.015em; color: var(--aic-ink);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .dbl-chat--max .aic-who-text strong { font-size: 19px; }
        .aic-sub { font-size: 12.5px; color: var(--aic-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .aic-sub::before {
          content: ""; display: inline-block; width: 7px; height: 7px; border-radius: 50%;
          background: var(--aic-green); margin-right: 6px; vertical-align: 1px;
        }
        .aic-head-actions { display: flex; align-items: center; gap: 6px; flex: none; }
        .aic-icon {
          width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%;
          display: inline-flex; align-items: center; justify-content: center;
          background: #f1f4f2; color: var(--aic-ink); cursor: pointer;
          transition: background-color 0.15s, color 0.15s, transform 0.15s;
        }
        .aic-icon:hover { background: #e4eae6; transform: translateY(-1px); }
        .aic-icon.is-close:hover { background: #fdeaea; color: #d64545; }
        .aic-icon:focus-visible { outline: 2px solid var(--aic-ink); outline-offset: 2px; }

        /* the green sparkle, like the AI Assistant capsule */
        .aic-mark {
          display: inline-grid; place-items: center; flex: none; border-radius: 50%; color: #fff;
          background: linear-gradient(135deg, #10b981, #059669);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
        }

        /* the thread: light mint, rounded at the top like a sheet under the header */
        .aic-body {
          position: relative; flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden;
          margin: 0 10px; border-radius: 22px 22px 0 0; background: var(--aic-thread);
          display: flex; flex-direction: column;
          scrollbar-width: thin; scrollbar-color: transparent transparent;
        }
        .aic-body:hover { scrollbar-color: rgba(18, 20, 23, 0.22) transparent; }
        .aic-thread {
          display: flex; flex-direction: column; justify-content: flex-end; flex: 1;
          padding: 16px 14px 12px; width: 100%; max-width: 860px; margin: 0 auto;
        }
        .dbl-chat--max .aic-thread { padding: 20px clamp(18px, 3vw, 36px) 14px; }
        .aic-row { display: flex; margin-top: 3px; }
        .aic-row.starts { margin-top: 16px; }
        .aic-row:first-child { margin-top: 0; }
        .aic-row.is-user { justify-content: flex-end; }
        .aic-row.is-assistant { padding-left: 40px; } /* room for the sparkle beside the first answer */
        .aic-col { display: flex; flex-direction: column; min-width: 0; max-width: 86%; }
        .dbl-chat--max .aic-col { max-width: min(640px, 78%); }
        .aic-row.is-user .aic-col { align-items: flex-end; }
        .aic-bubble {
          position: relative; padding: 10px 16px; line-height: 1.5; overflow-wrap: anywhere;
          font-size: 14.5px; font-weight: 300; color: var(--aic-text);
        }
        .aic-bubble.is-assistant {
          background: #fff; border-radius: 6px 20px 20px 6px;
          box-shadow: 0 1px 2px rgba(18, 20, 23, 0.06), 0 0 0 1px rgba(18, 20, 23, 0.03);
        }
        .aic-row.is-assistant.ends .aic-bubble { border-bottom-left-radius: 20px; }
        .aic-row.is-assistant.starts .aic-bubble { border-top-left-radius: 20px; }
        .aic-bubble.is-user { background: #dce8ff; border-radius: 20px 6px 6px 20px; }
        .aic-row.is-user.ends .aic-bubble { border-bottom-right-radius: 20px; }
        .aic-row.is-user.starts .aic-bubble { border-top-right-radius: 20px; }
        .aic-row-mark { position: absolute; top: 2px; left: -40px; line-height: 0; }
        .aic-user-text { white-space: pre-wrap; }
        .aic-time { margin: 5px 4px 0; font-size: 11.5px; font-weight: 300; color: var(--aic-text-3); user-select: none; }

        /* formatted answers */
        .aic-md > :first-child { margin-top: 0; }
        .aic-md > :last-child { margin-bottom: 0; }
        .aic-md p { margin: 0 0 8px; }
        .aic-md ul, .aic-md ol { margin: 4px 0 8px; padding-left: 20px; }
        .aic-md li { margin: 3px 0; }
        .aic-md h1, .aic-md h2, .aic-md h3, .aic-md h4 { margin: 10px 0 6px; font-size: 15px; font-weight: 500; color: var(--aic-ink); }
        .aic-md strong { font-weight: 500; color: var(--aic-ink); }
        .aic-md a { color: #1d4ed8; text-decoration: underline; text-underline-offset: 2px; }
        .aic-md table { border-collapse: collapse; margin: 6px 0 10px; font-size: 13px; display: block; overflow-x: auto; }
        .aic-md th, .aic-md td { border: 1px solid #e3e8e5; padding: 6px 9px; text-align: left; }
        .aic-md th { background: #f3f6f4; font-weight: 500; }
        .aic-md blockquote { margin: 6px 0; padding: 4px 12px; border-left: 3px solid #cfe3d8; color: var(--aic-text-2); }
        .aic-code { padding: 1px 6px; border-radius: 6px; background: #eef3f0; font-size: 12.5px; }
        .aic-codeblock { margin: 6px 0 10px; padding: 10px 12px; border-radius: 12px; background: #0f172a; color: #e2e8f0; font-size: 12.5px; font-weight: 400; overflow-x: auto; }

        /* writing… */
        .aic-typing { display: inline-flex; align-items: center; gap: 4px; padding: 15px 16px; align-self: flex-start; }
        .aic-typing i { width: 7px; height: 7px; border-radius: 50%; background: var(--aic-text-3); opacity: 0.35; animation: aic-dot 1.2s ease-in-out infinite; }
        .aic-typing i:nth-of-type(2) { animation-delay: 0.15s; }
        .aic-typing i:nth-of-type(3) { animation-delay: 0.3s; }
        @keyframes aic-dot { 0%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

        /* welcome */
        .aic-welcome {
          margin: auto; display: flex; flex-direction: column; align-items: center; text-align: center;
          gap: 10px; padding: 28px 22px; max-width: 520px;
        }
        .aic-welcome-icon {
          width: 76px; height: 76px; border-radius: 26px; background: #fff; display: inline-grid; place-items: center;
          box-shadow: 0 1px 2px rgba(18, 20, 23, 0.06); margin-bottom: 4px;
        }
        .aic-welcome h3 { margin: 4px 0 0; font-size: 21px; font-weight: 400; letter-spacing: -0.01em; color: var(--aic-ink); }
        .aic-welcome p { margin: 0; max-width: 340px; color: var(--aic-text-2); font-size: 14px; font-weight: 300; line-height: 1.5; }
        .aic-suggestions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
        .aic-suggestion {
          padding: 9px 16px; border: 1px solid #e2e9e5; border-radius: 999px; background: #fff;
          color: var(--aic-text); font: inherit; font-size: 13.5px; font-weight: 400; line-height: 1.35; cursor: pointer;
          transition: border-color 0.15s, background-color 0.15s, color 0.15s, transform 0.15s;
        }
        .aic-suggestion:hover:not(:disabled) { border-color: var(--aic-ink); color: var(--aic-ink); transform: translateY(-1px); }
        .aic-suggestion:disabled { opacity: 0.5; cursor: default; }

        .aic-jump {
          position: sticky; bottom: 12px; align-self: flex-end; margin: -52px 14px 12px 0; flex: none;
          width: 40px; height: 40px; border: 0; border-radius: 50%; background: #fff; color: var(--aic-ink);
          display: inline-flex; align-items: center; justify-content: center;
          box-shadow: 0 8px 24px rgba(18, 20, 23, 0.14); cursor: pointer;
        }

        /* composer: white pill + black round send, on the mint thread */
        .aic-foot {
          flex: none; margin: 0 10px 10px; padding: 6px 12px 8px;
          background: var(--aic-thread); border-radius: 0 0 22px 22px;
        }
        .dbl-chat--max .aic-foot { padding: 8px clamp(14px, 2.4vw, 22px) 10px; }
        .aic-composer { display: flex; align-items: flex-end; gap: 8px; width: 100%; max-width: 860px; margin: 0 auto; }
        .aic-composer textarea.ant-input.aic-input, .aic-composer .aic-input.ant-input {
          flex: 1; min-width: 0; min-height: 48px !important;
          padding: 12px 18px !important; border-radius: 24px !important;
          background: #fff !important; border: 1px solid #e2e9e5 !important;
          box-shadow: 0 1px 2px rgba(18, 20, 23, 0.04) !important; resize: none;
          font-family: inherit !important; font-size: 14.5px !important; font-weight: 300 !important; line-height: 1.5 !important;
          color: var(--aic-text);
        }
        .aic-composer textarea.ant-input::placeholder { color: var(--aic-text-3); }
        .aic-composer textarea.ant-input:focus { border-color: #cfd6d2 !important; box-shadow: 0 0 0 3px rgba(18, 20, 23, 0.04) !important; }
        .aic-mic, .aic-send {
          width: 48px; height: 48px; flex: none; padding: 0; border: 0; border-radius: 50%;
          display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
          transition: background-color 0.15s, color 0.15s, transform 0.15s, opacity 0.15s;
        }
        .aic-mic { background: #fff; color: var(--aic-ink); box-shadow: 0 1px 2px rgba(18, 20, 23, 0.05); }
        .aic-mic:hover:not(:disabled) { background: #e4eae6; }
        .aic-mic.is-on { background: #fde8e8; color: #e5484d; }
        .aic-send { background: var(--aic-ink); color: #fff; }
        .aic-send:hover:not(:disabled) { background: #000; }
        .aic-send:active:not(:disabled) { transform: scale(0.94); }
        .aic-send:disabled { background: #c9d3ce; cursor: default; }
        .aic-mic:disabled { opacity: 0.45; cursor: default; }
        .aic-foot-line {
          display: flex; justify-content: space-between; gap: 8px; min-height: 16px; margin-top: 6px; padding: 0 8px;
          font-size: 11.5px; font-weight: 300; color: var(--aic-text-3); max-width: 860px; margin-left: auto; margin-right: auto;
        }
        .aic-foot-line .is-low { color: #b45309; font-weight: 500; }
        .aic-limit {
          padding: 12px 14px; border-radius: 18px; background: #fff7ed; border: 1px solid #fed7aa;
          color: #9a3412; font-size: 13.5px; font-weight: 400; line-height: 1.45; text-align: center;
        }

        @media (max-width: 640px) {
          .dbl-chat { right: 8px; left: 8px; bottom: 8px; width: auto; height: min(640px, calc(var(--app-vh, 100vh) - 16px)); }
          .dbl-chat.dbl-chat--max { width: calc(100vw - 16px); height: calc(var(--app-vh, 100vh) - 16px); }
          .aic-col { max-width: 88%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .aic-typing i { animation: none; opacity: 0.7; }
          .aic-suggestion, .aic-send, .aic-icon { transition: none; }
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
