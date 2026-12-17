import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tooltip, message as toast } from "antd";
import { FileText, Image as ImageIcon, Link2, MessageSquareText, Play, Video } from "lucide-react";
import { useLazyGetChatMediaQuery } from "../api/chatEndPoints";
import { IChatMessage, IMediaPage, MediaKind } from "../types/chatTypes";
import { clockText } from "../utils/format";
import { downloadFile, sizeText, typeWord } from "../utils/files";
import { FileTypeIcon, MediaPreview, dataUrl, fileOf, mediaUrlOf } from "./FileMessage";

/* A chat's "Media, files and links", like WhatsApp's "Media, links and docs" (user request 2026-12-17):
   Media — every photo and video as a grid by month; Files — documents, sound files and zips as rows;
   Links — the texts with a web address. Newest first, more as you scroll. Nothing here fetches another
   website: links open in a new tab only when clicked. */

export const MEDIA_PAGE = 40;
const OTHER_PAGE = 30;

export const errorText = (e: unknown, fallback: string) => (e as { data?: { message?: string } })?.data?.message || fallback;

/** "This month", "Last month", then "November 2026". */
export const monthLabel = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  const months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  if (months <= 0) return "This month";
  if (months === 1) return "Last month";
  return d.toLocaleDateString([], { month: "long", year: "numeric" });
};
const dateText = (iso: string) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

/** Items in month groups, in the order they came (newest first). */
const byMonth = (items: IChatMessage[]) => {
  const groups: { label: string; items: IChatMessage[] }[] = [];
  for (const m of items) {
    const label = monthLabel(m.created_at);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(m);
    else groups.push({ label, items: [m] });
  }
  return groups;
};

/** The web addresses in a text (http and https only). */
export const linksIn = (text: string | null | undefined) => {
  const out: string[] = [];
  for (const raw of String(text || "").match(/https?:\/\/[^\s<>"']+/gi) || []) {
    const clean = raw.replace(/[.,;:!?)\]}]+$/, "");
    try {
      const u = new URL(clean);
      if ((u.protocol === "http:" || u.protocol === "https:") && !out.includes(u.href)) out.push(u.href);
    } catch {
      // not a real address
    }
  }
  return out;
};

/** Fetches what's on screen only: a tile far down the grid asks for its 5-minute link when it scrolls into view. */
const useSeen = (root: React.RefObject<HTMLElement | null> | undefined) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { root: root?.current || null, rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, root]);
  return { ref, seen };
};

/** One square tile: the blurred preview at once, the photo itself once it is on screen; videos show their length. */
export const MediaThumb: React.FC<{ m: IChatMessage; onOpen: () => void; root?: React.RefObject<HTMLElement | null>; size?: number }> = ({ m, onOpen, root, size }) => {
  const f = fileOf(m);
  const video = f?.category === "video";
  const { ref, seen } = useSeen(root);
  const [url, setUrl] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!seen || video || !f) return;
    let live = true;
    void mediaUrlOf(m).then((u) => live && u && setUrl(u));
    return () => {
      live = false;
    };
  }, [seen, video, m.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return null;
  return (
    <div
      ref={ref}
      className="hdchat-media-thumb"
      style={size ? { width: size, height: size } : undefined}
      role="button"
      tabIndex={0}
      aria-label={`${video ? "Video" : "Photo"} ${f.name}, ${dateText(m.created_at)}`}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
    >
      {f.preview && !loaded ? <img className="hdchat-media-thumb-blur" src={dataUrl(f.preview)} alt="" aria-hidden="true" /> : !url && <span className="hdchat-media-thumb-none" aria-hidden="true">{video ? <Video size={20} /> : <ImageIcon size={20} />}</span>}
      {url && <img className={`hdchat-media-thumb-img${loaded ? " is-loaded" : ""}`} src={url} alt="" draggable={false} onLoad={() => setLoaded(true)} />}
      {video && (
        <span className="hdchat-media-thumb-video">
          <Play size={10} fill="currentColor" aria-hidden="true" />
          {f.duration_ms ? clockText(f.duration_ms) : "Video"}
        </span>
      )}
    </div>
  );
};

/** The viewer over a list of media, fetching each link as it comes up (the one shown and its neighbours). */
export const useMediaViewer = (onShowInChat?: (id: number) => void) => {
  const [state, setState] = useState<{ items: IChatMessage[]; current: number } | null>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const asked = useRef<Set<number>>(new Set());
  const fetchAround = useCallback((items: IChatMessage[], i: number) => {
    for (const k of [i, i + 1, i - 1]) {
      const m = items[k];
      if (!m || asked.current.has(m.id)) continue;
      asked.current.add(m.id);
      void mediaUrlOf(m).then((u) => setUrls((list) => {
        const next = list.slice();
        next[k] = u;
        return next;
      }));
    }
  }, []);
  const open = useCallback(
    (items: IChatMessage[], index: number) => {
      asked.current = new Set();
      setUrls([]);
      setState({ items, current: index });
      fetchAround(items, index);
    },
    [fetchAround]
  );
  const viewer = state ? (
    <MediaPreview
      items={state.items}
      urls={urls}
      current={state.current}
      onChange={(c) => {
        setState((s) => (s ? { ...s, current: c } : s));
        fetchAround(state.items, c);
      }}
      onClose={() => setState(null)}
      onShowInChat={
        onShowInChat
          ? (m) => {
              setState(null);
              onShowInChat(m.id);
            }
          : undefined
      }
    />
  ) : null;
  return { open, viewer };
};

type TabState = { items: IChatMessage[]; hasMore: boolean; loading: boolean; error?: string; started: boolean };
const EMPTY: TabState = { items: [], hasMore: true, loading: false, started: false };

const TABS: { key: MediaKind; label: string }[] = [
  { key: "media", label: "Media" },
  { key: "files", label: "Files" },
  { key: "links", label: "Links" },
];

const EMPTY_TEXT: Record<MediaKind, { title: string; hint: string; icon: React.ReactNode }> = {
  media: { title: "No media yet", hint: "Photos and videos sent in this chat show here.", icon: <ImageIcon size={26} /> },
  files: { title: "No files yet", hint: "Documents and other files sent in this chat show here.", icon: <FileText size={26} /> },
  links: { title: "No links yet", hint: "Web addresses sent in this chat show here.", icon: <Link2 size={26} /> },
};

type Props = {
  conversationId: number;
  myId: number | null;
  /** the scrolling box this view is drawn in (pages load as its end comes up) */
  scrollRoot: React.RefObject<HTMLElement | null>;
  /** what the info card already loaded (first page of media and the counts) */
  firstMedia?: IMediaPage;
  initialTab?: MediaKind;
  onShowInChat?: (messageId: number) => void;
};

/** The three tabs; drawn inside the chat details card. */
const ChatMediaView: React.FC<Props> = ({ conversationId, myId, scrollRoot, firstMedia, initialTab = "media", onShowInChat }) => {
  const [tab, setTab] = useState<MediaKind>(initialTab);
  const [tabs, setTabs] = useState<Record<MediaKind, TabState>>(() => ({
    media: firstMedia ? { items: firstMedia.items, hasMore: firstMedia.has_more, loading: false, started: true } : EMPTY,
    files: EMPTY,
    links: EMPTY,
  }));
  const [counts, setCounts] = useState(firstMedia?.counts);
  const [fetchPage] = useLazyGetChatMediaQuery();
  const busy = useRef<Record<MediaKind, boolean>>({ media: false, files: false, links: false });
  const { open: openViewer, viewer } = useMediaViewer(onShowInChat);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (kind: MediaKind) => {
      if (busy.current[kind]) return;
      const current = tabs[kind];
      if (current.started && !current.hasMore) return;
      busy.current[kind] = true;
      setTabs((t) => ({ ...t, [kind]: { ...t[kind], loading: true, error: undefined } }));
      const last = current.items[current.items.length - 1];
      try {
        const res = await fetchPage({ conversationId, type: kind, beforeId: current.started ? last?.id : undefined, limit: kind === "media" ? MEDIA_PAGE : OTHER_PAGE }).unwrap();
        const page = res.data;
        if (page?.counts) setCounts(page.counts);
        setTabs((t) => ({
          ...t,
          [kind]: { items: [...t[kind].items, ...(page?.items || []).filter((m) => !t[kind].items.some((x) => x.id === m.id))], hasMore: !!page?.has_more, loading: false, started: true },
        }));
      } catch (e) {
        setTabs((t) => ({ ...t, [kind]: { ...t[kind], loading: false, started: true, hasMore: false, error: errorText(e, "Couldn't load this. Try again.") } }));
      } finally {
        busy.current[kind] = false;
      }
    },
    [conversationId, fetchPage, tabs]
  );

  // a tab's first page when it is opened
  useEffect(() => {
    if (!tabs[tab].started) void load(tab);
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // the next page as the end of the list comes into view
  useEffect(() => {
    const el = sentinel.current;
    const state = tabs[tab];
    if (!el || !state.started || !state.hasMore || state.loading || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void load(tab), { root: scrollRoot.current || null, rootMargin: "240px" });
    io.observe(el);
    return () => io.disconnect();
  }, [tab, tabs, load, scrollRoot]);

  const state = tabs[tab];
  const who = (m: IChatMessage) => (m.sender_id === myId ? "You" : m.sender_name || "Someone");
  const mediaItems = tabs.media.items;
  const groups = useMemo(() => byMonth(state.items), [state.items]);

  const showInChat = (m: IChatMessage) =>
    onShowInChat && (
      <Tooltip title="Show in chat">
        <button type="button" className="hdchat-icon-btn is-small hdchat-media-goto" onClick={() => onShowInChat(m.id)} aria-label="Show in chat">
          <MessageSquareText size={15} />
        </button>
      </Tooltip>
    );

  return (
    <div className="hdchat-media">
      <div className="hdchat-media-tabs" role="tablist" aria-label="Media, files and links">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`hdchat-media-tab${tab === t.key ? " is-on" : ""}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {counts && counts[t.key] > 0 && <span className="hdchat-media-tab-count">{counts[t.key]}</span>}
          </button>
        ))}
      </div>

      <div className="hdchat-media-panel" role="tabpanel" aria-label={TABS.find((t) => t.key === tab)?.label}>
        {state.error ? (
          <div className="hdchat-media-empty is-error">
            <p>{state.error}</p>
          </div>
        ) : state.started && !state.items.length && !state.loading ? (
          <div className="hdchat-media-empty">
            <span className="hdchat-media-empty-icon">{EMPTY_TEXT[tab].icon}</span>
            <strong>{EMPTY_TEXT[tab].title}</strong>
            <p>{EMPTY_TEXT[tab].hint}</p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.label} className="hdchat-media-month" aria-label={g.label}>
              <h4>{g.label}</h4>
              {tab === "media" ? (
                <div className="hdchat-media-grid">
                  {g.items.map((m) => (
                    <MediaThumb key={m.id} m={m} root={scrollRoot} onOpen={() => openViewer(mediaItems, mediaItems.findIndex((x) => x.id === m.id))} />
                  ))}
                </div>
              ) : tab === "files" ? (
                g.items.map((m) => {
                  const f = fileOf(m);
                  if (!f) return null;
                  return (
                    <div key={m.id} className="hdchat-media-row">
                      <button
                        type="button"
                        className="hdchat-media-file"
                        title={`Download ${f.name}`}
                        onClick={() => void downloadFile(m).catch((e) => toast.error((e as Error).message || "Couldn't download the file."))}
                      >
                        <FileTypeIcon name={f.name} category={f.category} size={38} />
                        <span className="hdchat-media-file-text">
                          <strong>{f.name}</strong>
                          <small>
                            {sizeText(f.size)} · {typeWord(f.name)}
                            {f.duration_ms ? ` · ${clockText(f.duration_ms)}` : ""}
                          </small>
                          <small>
                            {who(m)} · {dateText(m.created_at)}
                          </small>
                        </span>
                      </button>
                      {showInChat(m)}
                    </div>
                  );
                })
              ) : (
                g.items.flatMap((m) =>
                  linksIn(m.body).map((href) => {
                    const u = new URL(href);
                    return (
                      <div key={`${m.id}-${href}`} className="hdchat-media-row">
                        <a className="hdchat-media-link" href={href} target="_blank" rel="noopener noreferrer">
                          <span className="hdchat-media-link-icon" aria-hidden="true">
                            <Link2 size={18} />
                          </span>
                          <span className="hdchat-media-link-text">
                            <strong>{u.hostname.replace(/^www\./, "")}</strong>
                            <span className="hdchat-media-link-url">{href}</span>
                            {m.body && m.body.trim() !== href && <span className="hdchat-media-link-msg">{m.body}</span>}
                            <small>
                              {who(m)} · {dateText(m.created_at)}
                            </small>
                          </span>
                        </a>
                        {showInChat(m)}
                      </div>
                    );
                  })
                )
              )}
            </section>
          ))
        )}
        {state.loading && (
          <div className="hdchat-media-loading" role="status" aria-label="Loading">
            <span className="hdchat-media-spinner" />
          </div>
        )}
        <div ref={sentinel} className="hdchat-media-sentinel" aria-hidden="true" />
      </div>
      {viewer}
    </div>
  );
};

export default ChatMediaView;
