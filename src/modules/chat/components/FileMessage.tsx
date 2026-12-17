import React, { useEffect, useMemo, useRef, useState } from "react";
import { Image, Modal, Tooltip, message as toast } from "antd";
import { ArrowDown, Clock3, Download, Images, MessageSquareText, Play, ShieldCheck, X } from "lucide-react";
import { FileCategory, IChatMessage, IFileInfo, IFileMeta } from "../types/chatTypes";
import { clockText, dayLabel, timeOf } from "../utils/format";
import { FileSendError, downloadFile, extOf, fileLink, forgetLink, localFileUrl, openViewOnce, ownBlobUrl, sizeText, typeWord } from "../utils/files";
import { OnceMark } from "./OnceMark";
import { useGetMeQuery } from "../../../app/api/userApi";

/* What a photo, video or file message shows inside its bubble, WhatsApp-like (the user's pick, 2026-12-16):
   photos framed by the bubble, several sent together as one album, files as one clean row with a coloured
   file-type icon. My own file shows from memory while it is sent: a dark disc with the progress ring and
   Cancel in the middle, and a small pill saying what is happening ("Checking for safety…"). */

export const fileOf = (m: IChatMessage) => (m.meta as IFileMeta | null)?.file;

export const dataUrl = (b64?: string) => (b64 ? `data:image/jpeg;base64,${b64}` : undefined);

/** The box a photo or video gets in the chat, from its own shape (so nothing jumps when it loads). */
const boxOf = (f: IFileInfo) => {
  const maxW = 300;
  const maxH = 340;
  if (!f.width || !f.height) return { width: 260, height: 196 };
  const ratio = f.width / f.height;
  let width = Math.min(maxW, Math.max(f.width, 160));
  let height = width / ratio;
  if (height > maxH) {
    height = maxH;
    width = Math.max(150, height * ratio);
  }
  return { width: Math.round(width), height: Math.round(Math.max(120, height)) };
};

/** A link to show this message's file here (my own just-sent one from memory). */
const useInlineUrl = (m: IChatMessage, enabled = true) => {
  const f = fileOf(m);
  const local = ownBlobUrl(f?.local_url) || (f?.id ? localFileUrl(f.id) : undefined);
  const [url, setUrl] = useState<string | undefined>(local);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (local) {
      setUrl(local);
      return;
    }
    if (!enabled || m.id < 0 || !f || f.state) return;
    let live = true;
    fileLink(m.id, true)
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [m.id, local, enabled, f?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  return { url, failed, refresh: () => (forgetLink(m.id), fileLink(m.id, true).then(setUrl)) };
};

/* ── the file-type icon: a small page in the type's colour with its extension (PDF red, Word blue…) ── */
const TONES: Record<string, string> = {
  pdf: "#e5484d",
  doc: "#2f6fe4", docx: "#2f6fe4", odt: "#2f6fe4", rtf: "#2f6fe4",
  xls: "#1f9d55", xlsx: "#1f9d55", ods: "#1f9d55", csv: "#1f9d55",
  ppt: "#e8743b", pptx: "#e8743b", odp: "#e8743b",
  zip: "#7d8590",
  txt: "#5f6b7a", md: "#5f6b7a", log: "#5f6b7a", json: "#5f6b7a", xml: "#5f6b7a",
};
const toneOf = (name: string, category?: FileCategory) =>
  TONES[extOf(name)] || (category === "audio" ? "#7c5ce0" : category === "video" ? "#d0447a" : category === "image" ? "#0e9f9a" : "#64748b");

export const FileTypeIcon: React.FC<{ name: string; category?: FileCategory; size?: number }> = ({ name, category, size = 40 }) => {
  const ext = (extOf(name) || "file").slice(0, 4).toUpperCase();
  const tone = toneOf(name, category);
  const w = Math.round(size * 0.8);
  return (
    <svg className="hdchat-typeicon" width={w} height={size} viewBox="0 0 32 40" aria-hidden="true">
      <path d="M4 0h17l11 11v25a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill={tone} />
      <path d="M21 0l11 11h-7a4 4 0 0 1-4-4z" fill="#fff" fillOpacity="0.38" />
      <text x="16" y="31" textAnchor="middle" fontSize={ext.length > 3 ? 7.4 : 8.6} fontWeight="700" fill="#fff" fontFamily="inherit" letterSpacing="0.2">
        {ext}
      </text>
    </svg>
  );
};

/* ── my file on its way ── */
const pct = (f: IFileInfo) => Math.round(Math.max(0, Math.min(1, f.progress || 0)) * 100);
/** What is happening to my file, in words. */
const phaseText = (f: IFileInfo) =>
  f.phase === "preparing" ? "Preparing…" : f.phase === "waiting" ? "Waiting…" : f.phase === "checking" ? "Checking for safety…" : `Sending · ${pct(f)}%`;

/** The progress ring: fills while uploading; spins while getting ready, waiting its turn or being checked. */
const Ring: React.FC<{ f: IFileInfo; size: number; onCancel?: () => void; light?: boolean }> = ({ f, size, onCancel, light }) => {
  const checking = f.phase === "checking";
  const spinning = checking || f.phase === "preparing" || f.phase === "waiting";
  const r = 19;
  const c = 2 * Math.PI * r;
  const p = Math.max(0.03, Math.min(1, f.progress || 0));
  return (
    <span className={`hdchat-ring${light ? " is-light" : ""}${spinning ? " is-spinning" : ""}`} style={{ width: size, height: size }}>
      <svg className="hdchat-ring-svg" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r={r} className="hdchat-ring-track" />
        <circle cx="22" cy="22" r={r} className="hdchat-ring-bar" strokeDasharray={c} strokeDashoffset={spinning ? c * 0.74 : c * (1 - p)} />
      </svg>
      {onCancel && !checking ? (
        <button type="button" className="hdchat-ring-cancel" onClick={(e) => (e.stopPropagation(), onCancel())} aria-label="Cancel sending">
          <X size={Math.round(size * 0.38)} strokeWidth={2.4} />
        </button>
      ) : (
        checking && <ShieldCheck size={Math.round(size * 0.36)} className="hdchat-ring-icon" aria-hidden="true" />
      )}
    </span>
  );
};

/** On a photo or video: a dark disc with the ring in the middle, and what is happening in a small pill. */
const MediaSending: React.FC<{ f: IFileInfo; onCancel?: () => void; compact?: boolean }> = ({ f, onCancel, compact }) => (
  <div className={`hdchat-sending${compact ? " is-compact" : ""}`} role="status" aria-live="polite" aria-label={phaseText(f)}>
    <span className="hdchat-sending-disc">
      <Ring f={f} size={compact ? 34 : 44} onCancel={onCancel} light />
    </span>
    {!compact && (
      <span className="hdchat-sending-pill">
        {f.phase === "checking" && <ShieldCheck size={12} aria-hidden="true" />}
        {phaseText(f)}
      </span>
    )}
  </div>
);

/* ── a photo ── */
const PhotoView: React.FC<{ m: IChatMessage; f: IFileInfo; onCancel?: () => void }> = ({ m, f, onCancel }) => {
  const box = boxOf(f);
  const { url, failed } = useInlineUrl(m);
  const [loaded, setLoaded] = useState(false);
  const sending = m.pending || !!f.phase;
  return (
    <div className="hdchat-photo" style={{ width: box.width, height: box.height }}>
      {f.preview && !loaded && <img className="hdchat-photo-blur" src={dataUrl(f.preview)} alt="" aria-hidden="true" />}
      {url && !failed && (
        <Image
          src={url}
          width={box.width}
          height={box.height}
          alt={f.name}
          onLoad={() => setLoaded(true)}
          className={`hdchat-photo-img${loaded ? " is-loaded" : ""}`}
          // the dark viewer; given here (not in preview) so Ant Design keeps its own classes beside it
          rootClassName="hdchat-viewer"
          preview={
            sending
              ? false
              : {
                  mask: null,
                  toolbarRender: (original) => (
                    <div className="hdchat-viewer-tools">
                      {original}
                      {m.id > 0 && (
                        <button type="button" className="hdchat-viewer-download" onClick={() => void downloadFile(m).catch(() => toast.error("Couldn't download the photo."))}>
                          <Download size={18} /> Download
                        </button>
                      )}
                    </div>
                  ),
                }
          }
        />
      )}
      {failed && <span className="hdchat-photo-note">Photo unavailable</span>}
      {sending && <MediaSending f={f} onCancel={onCancel} />}
    </div>
  );
};

/* ── a video: its picture and length; played here once clicked ── */
const VideoView: React.FC<{ m: IChatMessage; f: IFileInfo; onCancel?: () => void }> = ({ m, f, onCancel }) => {
  const box = boxOf(f);
  const [playing, setPlaying] = useState(false);
  const sending = m.pending || !!f.phase;
  const { url, refresh } = useInlineUrl(m, playing);
  const video = useRef<HTMLVideoElement | null>(null);
  const resumeAt = useRef(0);
  return (
    <div className="hdchat-photo hdchat-video" style={{ width: box.width, height: box.height }}>
      {playing && url ? (
        <video
          ref={video}
          className="hdchat-video-el"
          src={url}
          controls
          autoPlay
          playsInline
          onError={() => {
            // the 5-minute link ran out while watching: get a new one and carry on from the same place
            resumeAt.current = video.current?.currentTime || 0;
            void refresh();
          }}
          onLoadedMetadata={() => {
            if (video.current && resumeAt.current) video.current.currentTime = resumeAt.current;
          }}
        />
      ) : (
        <>
          {ownBlobUrl(f.local_url) ? (
            <video className="hdchat-video-still" src={ownBlobUrl(f.local_url)} muted playsInline preload="metadata" aria-hidden="true" />
          ) : (
            f.preview && <img className="hdchat-photo-blur is-still" src={dataUrl(f.preview)} alt="" aria-hidden="true" />
          )}
          {!sending && (
            <button type="button" className="hdchat-video-play" onClick={() => setPlaying(true)} aria-label={`Play video${f.duration_ms ? `, ${clockText(f.duration_ms)}` : ""}`}>
              <Play size={24} fill="currentColor" />
            </button>
          )}
          {!!f.duration_ms && !sending && (
            <span className="hdchat-video-time">
              <Play size={10} fill="currentColor" aria-hidden="true" /> {clockText(f.duration_ms)}
            </span>
          )}
        </>
      )}
      {sending && <MediaSending f={f} onCancel={onCancel} />}
    </div>
  );
};

/* ── documents, archives and sound files: one clean row, the size and type under it ── */
const DocCard: React.FC<{ m: IChatMessage; f: IFileInfo; onCancel?: () => void }> = ({ m, f, onCancel }) => {
  const [busy, setBusy] = useState(false);
  const sending = m.pending || !!f.phase;
  // a file that never became a message (refused, or failed) has nothing to download
  const canDownload = !sending && m.id > 0;
  const download = async () => {
    if (!canDownload || busy) return;
    setBusy(true);
    try {
      await downloadFile(m);
    } catch (e) {
      toast.error((e as Error).message || "Couldn't download the file.");
    } finally {
      setBusy(false);
    }
  };
  const details = sending
    ? f.phase === "uploading" || !f.phase
      ? `${pct(f)}% · ${sizeText(Math.round((f.progress || 0) * f.size))} of ${sizeText(f.size)}`
      : phaseText(f)
    : `${typeWord(f.name)} · ${sizeText(f.size)}${f.duration_ms ? ` · ${clockText(f.duration_ms)}` : ""}`;
  return (
    <div className={`hdchat-doc${canDownload ? " is-live" : ""}`}>
      <div className="hdchat-doc-panel" onClick={canDownload ? () => void download() : undefined} title={canDownload ? `Download ${f.name}` : f.name}>
        <FileTypeIcon name={f.name} category={f.category} />
        <span className="hdchat-doc-name">{f.name}</span>
        {sending ? (
          <Ring f={f} size={36} onCancel={onCancel} />
        ) : (
          canDownload && (
            <Tooltip title="Download">
              <button
                type="button"
                className={`hdchat-doc-download${busy ? " is-busy" : ""}`}
                onClick={(e) => (e.stopPropagation(), void download())}
                disabled={busy}
                aria-label={`Download ${f.name}`}
              >
                <ArrowDown size={17} strokeWidth={2.2} />
              </button>
            </Tooltip>
          )
        )}
      </div>
      <div className={`hdchat-doc-meta${sending ? " is-sending" : ""}`} aria-live={sending ? "polite" : undefined}>
        {f.phase === "checking" && <ShieldCheck size={12} aria-hidden="true" />}
        {details}
      </div>
    </div>
  );
};

/* ── an album: four or more photos and videos sent together, as a 2×2 grid ("+N" on the last tile) ── */
const AlbumTile: React.FC<{ m: IChatMessage; more: number; onOpen: () => void; onCancel?: (m: IChatMessage) => void; anchor: boolean }> = ({ m, more, onOpen, onCancel, anchor }) => {
  const f = fileOf(m)!;
  const video = f.category === "video";
  const { url } = useInlineUrl(m, !video);
  const [loaded, setLoaded] = useState(false);
  const sending = m.pending || !!f.phase;
  return (
    <div
      id={!anchor && m.id > 0 ? `hdchat-m-${m.id}` : undefined}
      className={`hdchat-album-tile${sending ? " is-sending" : ""}`}
      role={sending ? undefined : "button"}
      tabIndex={sending ? undefined : 0}
      aria-label={more ? `${more} more` : video ? "Play video" : `Open photo ${f.name}`}
      onClick={sending ? undefined : onOpen}
      onKeyDown={(e) => !sending && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
    >
      {f.preview && !loaded && <img className={`hdchat-photo-blur${video ? " is-still" : ""}`} src={dataUrl(f.preview)} alt="" aria-hidden="true" />}
      {video && ownBlobUrl(f.local_url) && <video className="hdchat-video-still" src={ownBlobUrl(f.local_url)} muted playsInline preload="metadata" aria-hidden="true" />}
      {!video && url && <img className={`hdchat-album-img${loaded ? " is-loaded" : ""}`} src={url} alt="" onLoad={() => setLoaded(true)} draggable={false} />}
      {video && !sending && !more && (
        <span className="hdchat-album-play" aria-hidden="true">
          <Play size={18} fill="currentColor" />
        </span>
      )}
      {more > 0 && <span className="hdchat-album-more">+{more}</span>}
      {sending && !more && <MediaSending f={f} onCancel={onCancel && m.id < 0 ? () => onCancel(m) : undefined} compact />}
    </div>
  );
};

/** A link to show message [m]'s photo or video here: my own just-sent one from memory, else a 5-minute link. */
export const mediaUrlOf = (m: IChatMessage): Promise<string> => {
  const f = fileOf(m);
  const local = ownBlobUrl(f?.local_url) || (f?.id ? localFileUrl(f.id) : undefined);
  if (local) return Promise.resolve(local);
  return m.id > 0 ? fileLink(m.id, true).catch(() => "") : Promise.resolve("");
};

/**
 * The dark photo and video viewer of the chat (albums, and a chat's media page): moves through [items], plays
 * videos, downloads, and — when [onShowInChat] is given — goes to the message in the chat. [urls] may still be
 * empty for items further away (the media page fetches them as they come up).
 */
export const MediaPreview: React.FC<{
  items: IChatMessage[];
  urls: string[];
  current: number;
  onChange: (index: number) => void;
  onClose: () => void;
  onShowInChat?: (m: IChatMessage) => void;
}> = ({ items, urls, current, onChange, onClose, onShowInChat }) => {
  const isVideo = (i: number) => fileOf(items[i])?.category === "video";
  // a picture not fetched yet shows as an empty frame for the moment it takes
  const blank = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
  return (
    <Image.PreviewGroup
      items={items.map((_, i) => ({ src: urls[i] || blank }))}
      preview={{
        visible: true,
        current,
        rootClassName: "hdchat-viewer",
        onVisibleChange: (v) => !v && onClose(),
        onChange: (c) => onChange(c),
        imageRender: (node) =>
          isVideo(current) ? (urls[current] ? <video key={urls[current]} className="hdchat-viewer-video" src={urls[current]} controls autoPlay playsInline /> : null) : node,
        toolbarRender: (original) => (
          <div className="hdchat-viewer-tools">
            {!isVideo(current) && original}
            {onShowInChat && items[current]?.id > 0 && (
              <button type="button" className="hdchat-viewer-download" onClick={() => onShowInChat(items[current])}>
                <MessageSquareText size={18} /> Show in chat
              </button>
            )}
            {items[current]?.id > 0 && (
              <button type="button" className="hdchat-viewer-download" onClick={() => void downloadFile(items[current]).catch(() => toast.error("Couldn't download the file."))}>
                <Download size={18} /> Download
              </button>
            )}
          </div>
        ),
      }}
    />
  );
};

/** "6 photos, 1 video" */
const albumCount = (items: IChatMessage[]) => {
  const photos = items.filter((m) => fileOf(m)?.category !== "video").length;
  const videos = items.length - photos;
  return [photos && `${photos} ${photos === 1 ? "photo" : "photos"}`, videos && `${videos} ${videos === 1 ? "video" : "videos"}`].filter(Boolean).join(", ");
};

/* One photo or video of the album window, at its own shape (blurred stand-in until it loads). */
const AlbumItem: React.FC<{ m: IChatMessage; url?: string; onOpen: () => void }> = ({ m, url, onOpen }) => {
  const f = fileOf(m)!;
  const video = f.category === "video";
  const [loaded, setLoaded] = useState(false);
  const ratio = f.width && f.height ? `${f.width} / ${f.height}` : video ? "16 / 9" : "4 / 3";
  const caption = (m.meta as IFileMeta | null)?.caption;
  return (
    <figure className="hdchat-albumsheet-item">
      <button type="button" className="hdchat-albumsheet-media" style={{ aspectRatio: ratio }} onClick={onOpen} aria-label={video ? "Play video" : `Open photo ${f.name}`}>
        {f.preview && !loaded && <img className="hdchat-photo-blur" src={dataUrl(f.preview)} alt="" aria-hidden="true" />}
        {video ? (
          url && <video className="hdchat-albumsheet-img is-loaded" src={url} muted playsInline preload="metadata" onLoadedData={() => setLoaded(true)} aria-hidden="true" />
        ) : (
          url && <img className={`hdchat-albumsheet-img${loaded ? " is-loaded" : ""}`} src={url} alt="" onLoad={() => setLoaded(true)} draggable={false} />
        )}
        {video && (
          <span className="hdchat-album-play" aria-hidden="true">
            <Play size={20} fill="currentColor" />
          </span>
        )}
      </button>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
};

/**
 * Four or more photos and videos sent together, as a 2×2 grid. A click (the "+N" tile too) opens a window with
 * all of them one under the other, like Messenger, scrolled to the one clicked; one of them opens in the viewer.
 */
export const AlbumGrid: React.FC<{ items: IChatMessage[]; who?: string; onCancel?: (m: IChatMessage) => void }> = ({ items, who, onCancel }) => {
  const [sheet, setSheet] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const [urls, setUrls] = useState<string[]>([]);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const shown = items.slice(0, 4);
  const extra = items.length - 4;

  const showAll = (index: number) => {
    setSheet(index);
    // links for every item (my own just-sent ones come from memory); the window shows stand-ins meanwhile
    void Promise.all(items.map(mediaUrlOf)).then(setUrls);
  };
  const view = (index: number) => {
    setCurrent(index);
    setOpen(true);
  };
  // the album's last one, as the chat shows under it
  const first = items[items.length - 1];

  return (
    <>
      <div className="hdchat-album" role="group" aria-label={`${items.length} photos and videos`}>
        {shown.map((m, i) => (
          <AlbumTile key={m.client_id && m.id < 0 ? m.client_id : m.id} m={m} anchor={i === 0} more={i === 3 && extra > 0 ? extra + 1 : 0} onOpen={() => showAll(i)} onCancel={onCancel} />
        ))}
      </div>
      {/* the ones past the fourth still need an anchor for "jump to message" */}
      {items.slice(4).map((m) => (m.id > 0 ? <span key={m.id} id={`hdchat-m-${m.id}`} className="hdchat-album-anchor" aria-hidden="true" /> : null))}
      <Modal
        open={sheet !== null}
        onCancel={() => setSheet(null)}
        afterOpenChange={(visible) => visible && sheet && itemRefs.current[sheet]?.scrollIntoView({ block: "start" })}
        destroyOnClose
        centered
        width={680}
        footer={null}
        className="hdchat-modal hdchat-albumsheet"
        title={
          <div className="hdchat-modal-head">
            <span className="hdchat-modal-icon" aria-hidden="true">
              <Images size={19} />
            </span>
            <span>
              <strong>{who || "Photos"}</strong>
              <small>
                {albumCount(items)} · {dayLabel(first.created_at)}, {timeOf(first.created_at)}
              </small>
            </span>
          </div>
        }
      >
        <div className="hdchat-albumsheet-list">
          {items.map((m, i) => (
            <div key={m.client_id && m.id < 0 ? m.client_id : m.id} ref={(el) => (itemRefs.current[i] = el)}>
              <AlbumItem m={m} url={urls[i]} onOpen={() => view(i)} />
            </div>
          ))}
        </div>
      </Modal>
      {open && <MediaPreview items={items} urls={urls} current={current} onChange={setCurrent} onClose={() => setOpen(false)} />}
    </>
  );
};

/** A tile of faint diagonal text (the viewer's name, ID and the time) laid over a view-once photo. */
const watermarkUrl = (text: string) => {
  const safe = text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120">` +
    `<text x="10" y="70" transform="rotate(-18 150 60)" font-family="Inter, Arial, sans-serif" font-size="12.5" font-weight="600" ` +
    `fill="rgba(255,255,255,0.34)" stroke="rgba(0,0,0,0.22)" stroke-width="0.6">${safe}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

/* ── a view-once photo (one-to-one chats): a small card; the person it was sent to opens it once ── */
const ViewOnceCard: React.FC<{ m: IChatMessage; f: IFileInfo; mine: boolean; onCancel?: () => void }> = ({ m, f, mine, onCancel }) => {
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [openedHere, setOpenedHere] = useState(false); // the server's "viewed" follows on its own
  const sending = m.pending || !!f.phase;
  const viewed = f.state === "viewed" || openedHere;
  const gone = f.state === "expired" || f.state === "removed";
  const canOpen = !mine && !sending && !viewed && !gone && m.id > 0;
  const open = async () => {
    if (!canOpen || busy) return;
    setBusy(true);
    try {
      const u = await openViewOnce(m.id);
      setOpenedHere(true);
      setUrl(u);
    } catch (e) {
      if (e instanceof FileSendError && e.status === 410) setOpenedHere(true);
      toast.error((e as Error).message || "The photo couldn't be opened.");
    } finally {
      setBusy(false);
    }
  };
  const close = () => setUrl(null);
  // the photo lives only in this blob: gone when the viewer closes (or the chat does)
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  // A website can't block screenshots (user decision 2026-12-17: watermark + hide). The viewer's name, ID and
  // the time are written faintly across the photo, and it hides while the window isn't in front (a snipping
  // tool taking the focus, another window, another tab) and after Print Screen, whose copy is wiped.
  const { data: meRes } = useGetMeQuery();
  const me = meRes?.data;
  const [openedAt, setOpenedAt] = useState("");
  const [covered, setCovered] = useState(false);
  const mark = useMemo(() => watermarkUrl(`${me?.name || "DBL Connect"} · ${me?.employee_id || ""} · ${openedAt}`), [me?.name, me?.employee_id, openedAt]);
  useEffect(() => {
    if (!url) return;
    setOpenedAt(new Date().toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));
    setCovered(!document.hasFocus());
    const hide = () => setCovered(true);
    const show = () => setCovered(false);
    const onVisibility = () => document.hidden && hide();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "PrintScreen") return;
      hide();
      void navigator.clipboard?.writeText("").catch(() => undefined);
    };
    window.addEventListener("blur", hide);
    window.addEventListener("focus", show);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", show);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("keyup", onKey);
    };
  }, [url]);
  const title = gone ? "Expired" : viewed ? "Opened" : "Photo";
  const sub = sending
    ? phaseText(f)
    : gone
      ? "View-once photo"
      : viewed
        ? "View-once photo"
        : mine
          ? "View once · not opened yet"
          : "View once · click to open";
  return (
    <>
      <div
        className={`hdchat-once${canOpen ? " is-live" : ""}${viewed || gone ? " is-done" : ""}`}
        role={canOpen ? "button" : undefined}
        tabIndex={canOpen ? 0 : undefined}
        aria-label={canOpen ? "Open view-once photo (it can be opened one time)" : `View-once photo, ${title.toLowerCase()}`}
        onClick={canOpen ? () => void open() : undefined}
        onKeyDown={(e) => canOpen && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), void open())}
      >
        {sending ? <Ring f={f} size={36} onCancel={onCancel} /> : <span className="hdchat-once-mark">{busy ? <span className="hdchat-media-spinner" /> : <OnceMark on={!viewed && !gone} size={26} />}</span>}
        <span className="hdchat-once-text">
          <strong>{title}</strong>
          <small>{sub}</small>
        </span>
      </div>
      <Modal open={!!url} onCancel={close} footer={null} centered closable={false} width="auto" rootClassName="hdchat-viewonce" destroyOnClose>
        <div className="hdchat-viewonce-top">
          <span>
            <OnceMark on size={18} ink="#0b0d0f" /> View once · it is deleted when you close it
          </span>
          <button type="button" onClick={close} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {url && (
          <div className={`hdchat-viewonce-frame${covered ? " is-covered" : ""}`} onContextMenu={(e) => e.preventDefault()}>
            <img className="hdchat-viewonce-img" src={url} alt="View-once photo" draggable={false} />
            <div className="hdchat-viewonce-mark" style={{ backgroundImage: `url("${mark}")` }} aria-hidden="true" />
            {covered && (
              <button type="button" className="hdchat-viewonce-cover" onClick={() => setCovered(false)}>
                Hidden while this window isn't in front.
                <br />
                Click to show it again.
              </button>
            )}
          </div>
        )}
      </Modal>
    </>
  );
};

/** A file message's content (the caption is drawn by the bubble, under it). */
const FileMessage: React.FC<{ m: IChatMessage; mine?: boolean; onCancel?: () => void }> = ({ m, mine = false, onCancel }) => {
  const f = fileOf(m);
  if (!f) return null;
  if (f.view_once) return <ViewOnceCard m={m} f={f} mine={mine} onCancel={onCancel} />;
  // an expired (or removed) photo or video keeps its shape and its tiny blurred preview, with a pill on it
  if (f.state && (f.category === "image" || f.category === "video") && f.preview) {
    const box = boxOf(f);
    const what = `${f.category === "video" ? "Video" : "Photo"} ${f.state === "expired" ? "expired" : "removed"}`;
    return (
      <div className="hdchat-photo is-gone" style={{ width: box.width, height: box.height }} title={f.name} role="img" aria-label={what}>
        <img className="hdchat-photo-blur" src={dataUrl(f.preview)} alt="" aria-hidden="true" />
        <span className="hdchat-gone-pill">
          <Clock3 size={15} aria-hidden="true" /> {what}
        </span>
      </div>
    );
  }
  if (f.state) {
    return (
      <div className="hdchat-file-gone">
        <Clock3 size={18} aria-hidden="true" />
        <span>
          <strong>{f.state === "expired" ? "File expired" : "File removed"}</strong>
          <small>{f.name}</small>
        </span>
      </div>
    );
  }
  if (f.category === "image") return <PhotoView m={m} f={f} onCancel={onCancel} />;
  if (f.category === "video") return <VideoView m={m} f={f} onCancel={onCancel} />;
  return <DocCard m={m} f={f} onCancel={onCancel} />;
};

export default FileMessage;
