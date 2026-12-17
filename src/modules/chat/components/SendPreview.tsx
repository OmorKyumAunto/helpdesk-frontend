import React, { useEffect, useRef, useState } from "react";
import { Input, Tooltip, message as toast } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { Plus, Send, X } from "lucide-react";
import { categoryOf, sizeText, typeWord } from "../utils/files";
import { FileTypeIcon } from "./FileMessage";
import { OnceMark } from "./OnceMark";

/* Picking before sending, WhatsApp-like (the user's pick, 2026-12-16): once files are picked, dropped or
   pasted, this covers the chat. A big preview of one file, a caption for that file, and underneath every
   picked file as a thumbnail (click to show it, × to take it out, + to add more) with the Send button.
   "HD" sends photos as they are instead of made smaller. */

export type Picked = { key: string; file: File; thumb?: string; caption?: string; /** view once (a photo, 1-to-1 chats) */ once?: boolean };

type Props = {
  items: Picked[];
  hd: boolean;
  onHd: (v: boolean) => void;
  onCaption: (key: string, caption: string) => void;
  onRemove: (key: string) => void;
  onClose: () => void;
  onAddMore: () => void;
  /** files pasted into the caption box */
  onAddFiles: (files: File[]) => void;
  onSend: () => void;
  canAddMore: boolean;
  /** one-to-one chat: a photo can be sent as view once */
  canViewOnce?: boolean;
  onOnce?: (key: string, on: boolean) => void;
  /** the message being replied to, if any (it goes with the first file) */
  reply?: React.ReactNode;
};

const MAX_CAPTION = 1000;

const Stage: React.FC<{ p: Picked }> = ({ p }) => {
  const cat = categoryOf(p.file.name);
  if (cat === "image" && p.thumb) return <img className="hdchat-pv-img" src={p.thumb} alt={p.file.name} draggable={false} />;
  if (cat === "video" && p.thumb) return <video className="hdchat-pv-video" src={p.thumb} controls playsInline preload="metadata" />;
  return (
    <div className="hdchat-pv-doc">
      <FileTypeIcon name={p.file.name} category={cat} size={96} />
      <strong>{p.file.name}</strong>
      <span>
        {typeWord(p.file.name)} · {sizeText(p.file.size)}
      </span>
      <small>No preview available</small>
    </div>
  );
};

const Thumb: React.FC<{ p: Picked }> = ({ p }) => {
  const cat = categoryOf(p.file.name);
  if (cat === "image" && p.thumb) return <img src={p.thumb} alt="" draggable={false} />;
  if (cat === "video" && p.thumb) return <video src={p.thumb} muted playsInline preload="metadata" />;
  return <FileTypeIcon name={p.file.name} category={cat} size={30} />;
};

const SendPreview: React.FC<Props> = ({ items, hd, onHd, onCaption, onRemove, onClose, onAddMore, onAddFiles, onSend, canAddMore, canViewOnce = false, onOnce, reply }) => {
  const [selKey, setSelKey] = useState(items[0]?.key);
  const known = useRef<string[]>(items.map((p) => p.key));
  const caption = useRef<TextAreaRef | null>(null);

  // added more: show the first new one; the shown one taken out: show its neighbour
  useEffect(() => {
    const added = items.find((p) => !known.current.includes(p.key));
    if (added) setSelKey(added.key);
    else if (!items.some((p) => p.key === selKey)) {
      const was = known.current.indexOf(selKey || "");
      setSelKey(items[Math.min(Math.max(0, was), items.length - 1)]?.key);
    }
    known.current = items.map((p) => p.key);
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    window.setTimeout(() => caption.current?.focus({ cursor: "end" }), 0);
  }, [selKey]);

  const sel = items.find((p) => p.key === selKey) || items[0];
  if (!sel) return null;
  const onceAllowed = canViewOnce && !!onOnce && categoryOf(sel.file.name) === "image";
  const toggleOnce = () => {
    if (!onOnce) return;
    const on = !sel.once;
    onOnce(sel.key, on);
    toast.info({ content: on ? "Photo set to view once" : "View once off", duration: 1.6, key: "pv-once" });
  };
  const photos = items.some((p) => categoryOf(p.file.name) === "image" && !/\.gif$/i.test(p.file.name));
  // HEIC and TIFF open in Safari only: elsewhere they can't be made lighter, so they go as they are
  // (hidden details, like where the photo was taken, included)
  const asTheyAre = items.some((p) => /\.(heic|heif|tiff?)$/i.test(p.file.name));
  const hdTip = hd
    ? "HD on: photos are sent as they are (bigger files)"
    : `HD off: photos are made lighter (up to 1920 px), still sharp${
        asTheyAre ? ". HEIC and TIFF photos this browser can't open are sent as they are, with their hidden details (like location)." : ""
      }`;
  const total = items.reduce((n, p) => n + p.file.size, 0);

  return (
    <div
      className="hdchat-pv"
      role="dialog"
      aria-label="Send photos and files"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="hdchat-pv-top">
        <Tooltip title="Close">
          <button type="button" className="hdchat-pv-close" onClick={onClose} aria-label="Close without sending">
            <X size={20} />
          </button>
        </Tooltip>
        <div className="hdchat-pv-title">
          <strong title={sel.file.name}>{sel.file.name}</strong>
          <span>
            {typeWord(sel.file.name)} · {sizeText(sel.file.size)}
            {items.length > 1 && ` · ${items.length} files, ${sizeText(total)}`}
          </span>
        </div>
        {photos && (
          <Tooltip title={hdTip}>
            <button type="button" className={`hdchat-pv-hd${hd ? " is-on" : ""}`} aria-pressed={hd} onClick={() => onHd(!hd)}>
              HD
            </button>
          </Tooltip>
        )}
      </div>

      <div className="hdchat-pv-stage" key={sel.key}>
        <Stage p={sel} />
      </div>

      <div className="hdchat-pv-bottom">
        {reply}
        <div className="hdchat-pv-caprow">
        <Input.TextArea
          ref={caption}
          className="hdchat-pv-caption"
          value={sel.caption || ""}
          onChange={(e) => onCaption(sel.key, e.target.value)}
          onPressEnter={(e) => {
            if (e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onSend();
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData?.files || []);
            if (!files.length) return;
            e.preventDefault();
            onAddFiles(files);
          }}
          placeholder="Add a caption"
          autoSize={{ minRows: 1, maxRows: 4 }}
          maxLength={MAX_CAPTION}
          aria-label={`Caption for ${sel.file.name}`}
        />
        {onceAllowed && (
          <Tooltip title={sel.once ? "View once is on: they can open it one time, then it's deleted" : "View once: they can open it one time, then it's deleted"}>
            <button type="button" className={`hdchat-pv-once${sel.once ? " is-on" : ""}`} aria-pressed={!!sel.once} aria-label="View once" onClick={toggleOnce}>
              <OnceMark on={!!sel.once} size={24} ink="#121417" />
            </button>
          </Tooltip>
        )}
        </div>
        <div className="hdchat-pv-strip">
          <ul className="hdchat-pv-thumbs" aria-label="Picked files">
            {items.map((p) => {
              const on = p.key === sel.key;
              return (
                <li key={p.key} className={`hdchat-pv-thumb${on ? " is-on" : ""}${p.caption?.trim() ? " has-caption" : ""}${p.once ? " is-once" : ""}`}>
                  <button type="button" className="hdchat-pv-thumb-btn" onClick={() => setSelKey(p.key)} aria-label={`Show ${p.file.name}`} aria-pressed={on} title={p.file.name}>
                    <Thumb p={p} />
                  </button>
                  <button type="button" className="hdchat-pv-thumb-x" onClick={() => onRemove(p.key)} aria-label={`Remove ${p.file.name}`}>
                    <X size={11} strokeWidth={2.8} />
                  </button>
                </li>
              );
            })}
            {canAddMore && (
              <li className="hdchat-pv-thumb is-add">
                <Tooltip title="Add more">
                  <button type="button" className="hdchat-pv-add" onClick={onAddMore} aria-label="Add more files">
                    <Plus size={20} strokeWidth={2} />
                  </button>
                </Tooltip>
              </li>
            )}
          </ul>
          <button type="button" className="hdchat-send hdchat-pv-send" onClick={onSend} aria-label={`Send ${items.length} ${items.length === 1 ? "file" : "files"}`}>
            <Send size={20} strokeWidth={1.8} />
            {items.length > 1 && <span className="hdchat-pv-count">{items.length}</span>}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SendPreview;
