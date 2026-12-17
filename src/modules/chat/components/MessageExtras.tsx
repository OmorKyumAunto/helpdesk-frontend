import React, { useEffect, useRef } from "react";
import { Popover, message as toast } from "antd";
import { Camera, FileText, Film, Mic, Pause, Play, Reply, Send, Trash2, X } from "lucide-react";
import { FileCategory, IChatMessage, IFileMeta, IReaction, IReplyRef, ITextMeta, IVoiceMeta } from "../types/chatTypes";
import { fileLabel } from "../utils/files";
import { clockText } from "../utils/format";
import { cycleSpeed, progressOf, seekVoice, toggleVoice, useVoicePlayback, voiceDurationMs } from "../utils/voice";

/** The six quick reactions (one per person per message). */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export const replyOf = (m: IChatMessage) => (m.deleted ? undefined : (m.meta as ITextMeta | null)?.reply_to);

/** What a reply shows of [m] (the server makes its own copy; this one is for the moment before it answers). */
export const replyRefOf = (m: IChatMessage): IReplyRef => {
  const fm = m.kind === "file" ? (m.meta as IFileMeta | null) : null;
  return {
    id: m.id,
    sender_id: m.sender_id,
    sender_name: m.sender_name,
    kind: m.kind === "voice" ? "voice" : m.kind === "file" ? "file" : "text",
    text: m.kind === "voice" ? `Voice message (${clockText(voiceDurationMs(m))})` : fm ? fileLabel(fm) : (m.body || "").slice(0, 160),
    ...(fm?.file ? { file: { category: fm.file.category, preview: fm.file.preview } } : {}),
  };
};

/** The server's label starts with its own emoji ("📷 Photo", for older apps); the quote draws an icon instead. */
const withoutIcon = (text: string) => text.replace(/^(\u{1F4F7}|\u{1F3AC}|\u{1F3B5}|\u{1F4C4}|\u{1F5DC}\u{FE0F}?|\u{1F4CE})\s*/u, "");

/** The small icon before a quoted photo, video or file. */
const FileKindIcon: React.FC<{ category?: FileCategory }> = ({ category }) =>
  category === "image" ? <Camera size={12} aria-hidden="true" /> : category === "video" ? <Film size={12} aria-hidden="true" /> : <FileText size={12} aria-hidden="true" />;

/** A quoted photo or video's tiny picture. */
const QuoteThumb: React.FC<{ reply: IReplyRef }> = ({ reply }) =>
  reply.kind === "file" && reply.file?.preview && !reply.deleted ? (
    <img className="hdchat-quote-thumb" src={`data:image/jpeg;base64,${reply.file.preview}`} alt="" aria-hidden="true" />
  ) : null;

/** My reactions with mine set to [emoji] (or taken away when null). */
export const withMine = (reactions: IReaction[] | undefined, myId: number, emoji: string | null): IReaction[] => {
  const out = (reactions || [])
    .map((r) => ({ ...r, user_ids: r.user_ids.filter((id) => id !== myId) }))
    .map((r) => ({ ...r, count: r.user_ids.length }));
  if (emoji) {
    const hit = out.find((r) => r.emoji === emoji);
    if (hit) {
      hit.user_ids = [...hit.user_ids, myId];
      hit.count = hit.user_ids.length;
    } else out.push({ emoji, count: 1, user_ids: [myId] });
  }
  return out.filter((r) => r.count > 0);
};

export const myReaction = (m: IChatMessage, myId: number | null) =>
  myId ? (m.reactions || []).find((r) => r.user_ids.includes(myId))?.emoji ?? null : null;

/* ── the quoted message at the top of a reply ── */
export const ReplyQuote: React.FC<{ reply: IReplyRef; myId: number | null; onJump?: (id: number) => void }> = ({ reply, myId, onJump }) => (
  <button
    type="button"
    className="hdchat-quote"
    onClick={() => onJump?.(reply.id)}
    aria-label={`Replying to ${reply.sender_id === myId ? "you" : reply.sender_name || "a message"}: show that message`}
  >
    <span className="hdchat-quote-name">{reply.sender_id === myId ? "You" : reply.sender_name || "Message"}</span>
    <span className={`hdchat-quote-text${reply.deleted ? " is-deleted" : ""}`}>
      {reply.deleted ? (
        "This message was deleted"
      ) : reply.kind === "voice" ? (
        <>
          <Mic size={12} aria-hidden="true" /> {reply.text}
        </>
      ) : reply.kind === "file" ? (
        <>
          <FileKindIcon category={reply.file?.category} /> {withoutIcon(reply.text)}
        </>
      ) : (
        reply.text
      )}
    </span>
    <QuoteThumb reply={reply} />
  </button>
);

/* ── loudness bars, the played part drawn solid ── */
const FALLBACK = Array.from({ length: 40 }, (_, i) => 22 + Math.round(30 * Math.abs(Math.sin(i * 0.9)) + 18 * Math.abs(Math.sin(i * 0.37))));

export const Waveform: React.FC<{ bars?: number[]; progress?: number; onSeek?: (fraction: number) => void; live?: boolean }> = ({ bars, progress = 0, onSeek, live }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const list = bars && bars.length ? bars : FALLBACK;
  const seek = (clientX: number) => {
    const el = ref.current;
    if (!el || !onSeek) return;
    const r = el.getBoundingClientRect();
    onSeek((clientX - r.left) / r.width);
  };
  return (
    <div
      ref={ref}
      className={`hdchat-wave${onSeek ? " is-seekable" : ""}${live ? " is-live" : ""}`}
      onClick={(e) => seek(e.clientX)}
      role={onSeek ? "slider" : undefined}
      aria-label={onSeek ? "Position" : undefined}
      aria-valuemin={onSeek ? 0 : undefined}
      aria-valuemax={onSeek ? 100 : undefined}
      aria-valuenow={onSeek ? Math.round(progress * 100) : undefined}
      tabIndex={onSeek ? 0 : undefined}
      onKeyDown={(e) => {
        if (!onSeek) return;
        if (e.key === "ArrowRight") onSeek(Math.min(1, progress + 0.05));
        if (e.key === "ArrowLeft") onSeek(Math.max(0, progress - 0.05));
      }}
    >
      {list.map((v, i) => (
        <span key={i} className={i / list.length < progress ? "is-played" : undefined} style={{ height: `${Math.max(12, Math.min(100, v))}%` }} />
      ))}
    </div>
  );
};

/* ── a voice message: play / pause, the waveform (click to jump), the time and the speed ── */
export const VoicePlayer: React.FC<{ m: IChatMessage }> = ({ m }) => {
  const playback = useVoicePlayback();
  const current = playback.id === m.id;
  const total = voiceDurationMs(m);
  const progress = progressOf(playback, m);
  const meta = m.meta as IVoiceMeta | null;
  const play = async () => {
    const ok = await toggleVoice(m);
    if (!ok) toast.error("Couldn't play this voice message.");
  };
  return (
    <div className="hdchat-voice">
      <button
        type="button"
        className={`hdchat-voice-play${current && playback.loading ? " is-loading" : ""}`}
        onClick={play}
        aria-label={current && playback.playing ? "Pause voice message" : "Play voice message"}
      >
        {current && playback.loading ? <span className="hdchat-voice-spin" aria-hidden="true" /> : current && playback.playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>
      <div className="hdchat-voice-body">
        <Waveform bars={meta?.voice?.waveform} progress={progress} onSeek={current ? (f) => seekVoice(m, f) : undefined} />
        <div className="hdchat-voice-foot">
          <span>{current && (playback.playing || playback.position > 0) ? clockText(playback.position) : clockText(total)}</span>
          {current && (
            <button type="button" className="hdchat-voice-speed" onClick={cycleSpeed} aria-label={`Playback speed ${playback.speed}×`}>
              {playback.speed}×
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ── the reactions under a message, and who chose each ── */
export const ReactionPill: React.FC<{
  m: IChatMessage;
  myId: number | null;
  nameOf: (id: number) => string;
  onReact: (m: IChatMessage, emoji: string) => void;
}> = ({ m, myId, nameOf, onReact }) => {
  const list = m.reactions || [];
  // a soft pop when the reactions change while the chat is open (not for ones already there on opening)
  const pill = useRef<HTMLButtonElement>(null);
  const sig = m.deleted ? "" : list.map((r) => `${r.emoji}${r.count}`).join("|");
  const seen = useRef(sig);
  useEffect(() => {
    if (seen.current === sig) return;
    seen.current = sig;
    if (!sig || !pill.current?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    pill.current.animate(
      [
        { transform: "scale(0.4)", opacity: 0 },
        { transform: "scale(1.12)", opacity: 1, offset: 0.55 },
        { transform: "scale(0.97)", offset: 0.8 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 420, easing: "cubic-bezier(0.22, 0.8, 0.3, 1)" }
    );
  }, [sig]);
  if (!list.length || m.deleted) return null;
  const total = list.reduce((n, r) => n + r.count, 0);
  const mine = myReaction(m, myId);
  const content = (
    <ul className="hdchat-react-who">
      {list.flatMap((r) =>
        r.user_ids.map((id) => {
          const me = id === myId;
          return (
            <li key={`${r.emoji}-${id}`}>
              {me ? (
                <button type="button" onClick={() => onReact(m, r.emoji)} title="Remove my reaction">
                  <span className="hdchat-emoji">{r.emoji}</span>
                  <span className="hdchat-react-name">
                    You<small>Click to remove</small>
                  </span>
                </button>
              ) : (
                <div>
                  <span className="hdchat-emoji">{r.emoji}</span>
                  <span className="hdchat-react-name">{nameOf(id)}</span>
                </div>
              )}
            </li>
          );
        })
      )}
    </ul>
  );
  return (
    <Popover content={content} trigger="click" placement="top" overlayClassName="hdchat-react-pop" destroyTooltipOnHide>
      <button
        ref={pill}
        type="button"
        className={`hdchat-reactions${mine ? " is-mine" : ""}`}
        aria-label={`Reactions: ${list.map((r) => `${r.emoji} ${r.count}`).join(", ")}. Show who reacted`}
      >
        {list.slice(0, 3).map((r) => (
          <span key={r.emoji} className="hdchat-emoji">
            {r.emoji}
          </span>
        ))}
        {total > 1 && <span className="hdchat-reactions-count">{total}</span>}
      </button>
    </Popover>
  );
};

/** The row of quick reactions (mine is marked; choosing it again takes it away). */
export const QuickReactions: React.FC<{ mine: string | null; onPick: (emoji: string) => void }> = ({ mine, onPick }) => (
  <div className="hdchat-quick" role="group" aria-label="React">
    {QUICK_REACTIONS.map((e) => (
      <button key={e} type="button" className={`hdchat-quick-btn${mine === e ? " is-on" : ""}`} onClick={() => onPick(e)} aria-label={`React ${e}`} aria-pressed={mine === e}>
        <span className="hdchat-emoji">{e}</span>
      </button>
    ))}
  </div>
);

/* ── above the composer: the message I'm replying to ── */
export const ReplyBar: React.FC<{ m: IChatMessage; myId: number | null; onCancel: () => void }> = ({ m, myId, onCancel }) => {
  const ref = replyRefOf(m);
  return (
    <div className="hdchat-replybar" role="status">
      <Reply size={16} className="hdchat-replybar-icon" aria-hidden="true" />
      <div className="hdchat-replybar-text">
        <strong>Replying to {m.sender_id === myId ? "yourself" : m.sender_name || "this message"}</strong>
        <span>
          {ref.kind === "voice" && <Mic size={12} aria-hidden="true" />}
          {ref.kind === "file" && <FileKindIcon category={ref.file?.category} />} {ref.text}
        </span>
      </div>
      <QuoteThumb reply={ref} />
      <button type="button" className="hdchat-replybar-close" onClick={onCancel} aria-label="Cancel reply">
        <X size={16} />
      </button>
    </div>
  );
};

/* ── the composer while recording: throw away, the time and live bars, send ── */
export const RecordingBar: React.FC<{ elapsed: number; live: number[]; onCancel: () => void; onSend: () => void }> = ({ elapsed, live, onCancel, onSend }) => {
  const bars = Array.from({ length: 48 }, (_, i) => {
    const v = live[live.length - 48 + i];
    return v === undefined ? 0 : Math.round(v * 100);
  });
  return (
    <>
      <div className="hdchat-recbar" role="status" aria-label="Recording a voice message">
        <button type="button" className="hdchat-rec-cancel" onClick={onCancel} aria-label="Delete recording">
          <Trash2 size={18} />
        </button>
        <span className="hdchat-rec-dot" aria-hidden="true" />
        <span className="hdchat-rec-time">{clockText(elapsed)}</span>
        <Waveform bars={bars} progress={1} live />
      </div>
      <button type="button" className="hdchat-send" onClick={onSend} aria-label="Send voice message">
        <Send size={20} strokeWidth={1.8} />
      </button>
    </>
  );
};
