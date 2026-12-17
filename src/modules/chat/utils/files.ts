import { apiBaseUrl } from "../../../app/slice/baseQuery";
import { store } from "../../../app/store/store";
import { FileCategory, IChatMessage, IChatMessage as Msg, IFileMeta } from "../types/chatTypes";
import { stripVideoLocation } from "./videoLocation";

/*
 * Photos, videos and files in chat (the server side is Backend/api/v1/chat/files.js).
 *
 * Sending: the browser redraws a photo at up to 1920 px, which also drops its hidden details, like where it
 * was taken. A photo this browser can't open (HEIC or TIFF outside Safari), a GIF, a video, or a photo sent
 * in HD goes as it is, details included. Then it makes a tiny blurred preview and the file's fingerprint,
 * asks the server for an upload link, uploads straight to storage with progress, and tells the server it's
 * done. The server checks the file (type, contents, virus scan) and only then sends it as a message
 * (chat:message), or says why it refused it (chat:file-status).
 *
 * Opening: every file is reached through a link the server gives for 5 minutes, to people in that chat.
 *
 * Signing out stops every file still on its way and forgets the links and my local copies (resetFileState),
 * so nothing carries over to the next person who signs in on this computer.
 */

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
// photos are made smaller before they are sent, so a bigger one may still fit; the server checks what is sent
const MAX_PICKED_PHOTO_BYTES = 100 * 1024 * 1024;
export const MAX_FILES_PER_SEND = 10;
const PHOTO_SIDE = 1920; // "HD": the longest side of a shrunk photo
const PREVIEW_SIDE = 40; // the blurred stand-in

const API_ORIGIN = new URL(apiBaseUrl).origin;
/** A link from the server: "/api/v1/…" is on the API server; R2 links are full addresses. Only http(s)
 *  links are used: anything else (javascript:, data:…) is refused, whatever the server sent. */
export const absoluteUrl = (url: string) => {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url, API_ORIGIN);
  } catch {
    parsed = null;
  }
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) throw new FileSendError("This link isn't valid.", 0);
  return parsed.href;
};
const signIn = () => store.getState().userSlice.token || "";
/** Who is signed in now: a file job remembers it, and its requests stop if someone else signs in. */
export const signedInAs = () => signIn();

/** My own copy of a file in this browser (a blob: link I made), never a link from a message. */
export const ownBlobUrl = (url: string | undefined) => (url && url.startsWith("blob:") ? url : undefined);

/* ── what may be sent (the same lists as the server, so a wrong pick is caught at once) ── */
const ALLOWED: Record<string, FileCategory> = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", heic: "image", heif: "image", avif: "image", bmp: "image", tif: "image", tiff: "image",
  mp4: "video", m4v: "video", mov: "video", "3gp": "video", webm: "video", mkv: "video", avi: "video",
  mp3: "audio", m4a: "audio", aac: "audio", ogg: "audio", opus: "audio", wav: "audio", amr: "audio",
  pdf: "document", docx: "document", xlsx: "document", pptx: "document", odt: "document", ods: "document", odp: "document",
  doc: "document", xls: "document", ppt: "document", rtf: "document", txt: "document", csv: "document", md: "document", log: "document", json: "document", xml: "document",
  zip: "archive",
};
const PROGRAMS = new Set(
  "exe dll com scr pif cpl msi msp bat cmd ps1 vbs vbe js jse mjs wsf wsh hta lnk url reg inf jar apk aab ipa sh py pl rb php asp aspx jsp app dmg pkg deb rpm iso img vhd vhdx docm dotm xlsm xltm xlam xlsb pptm potm ppam ppsm one chm html htm xhtml mht mhtml svg svgz swf".split(" ")
);

export const extOf = (name: string) => (/\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1] || "").toLowerCase();
export const categoryOf = (name: string): FileCategory => ALLOWED[extOf(name)] || "document";

/** Why this file can't be sent, or null. */
export const checkPick = (file: File): string | null => {
  if (!file.size) return `"${file.name}" is empty.`;
  if (file.size > (categoryOf(file.name) === "image" ? MAX_PICKED_PHOTO_BYTES : MAX_FILE_BYTES)) return `"${file.name}" is over 25 MB.`;
  const ext = extOf(file.name);
  if (!ext) return `"${file.name}" has no ending (like .pdf), so it can't be checked.`;
  if (PROGRAMS.has(ext)) return "Programs, scripts and web pages can't be sent in chat.";
  if (ext !== "zip" && /^(rar|7z|tar|gz|tgz|bz2|xz|cab)$/.test(ext)) return "Only .zip archives can be sent.";
  if (!ALLOWED[ext]) return `.${ext} files can't be sent in chat.`;
  return null;
};

/* ── preparing ── */
export type PreparedFile = {
  blob: Blob;
  name: string;
  category: FileCategory;
  mime: string;
  width?: number;
  height?: number;
  duration_ms?: number;
  preview?: string;
  sha256: string;
};

const renameTo = (name: string, ext: string) => (extOf(name) ? name.replace(/\.[A-Za-z0-9]{1,10}$/, `.${ext}`) : `${name}.${ext}`);

const canvasOf = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** A tiny JPEG (base64, no data: prefix) of a picture or video frame. */
const tinyPreview = (source: CanvasImageSource, w: number, h: number) => {
  const scale = Math.min(1, PREVIEW_SIDE / Math.max(w, h));
  const c = canvasOf(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  const ctx = c.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.55).replace(/^data:image\/jpeg;base64,/, "");
};

const videoDetails = (file: Blob) =>
  new Promise<{ width?: number; height?: number; duration_ms?: number; preview?: string }>((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    let done = false;
    const finish = (out: { width?: number; height?: number; duration_ms?: number; preview?: string }) => {
      if (done) return;
      done = true;
      // stop the player before its address goes away (else Chrome logs "file not found" for its last reads)
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = window.setTimeout(() => finish({}), 6000);
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.2, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      window.clearTimeout(timer);
      const w = v.videoWidth;
      const h = v.videoHeight;
      finish({
        width: w || undefined,
        height: h || undefined,
        duration_ms: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : undefined,
        preview: w && h ? tinyPreview(v, w, h) : undefined,
      });
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      finish({});
    };
    v.src = url;
  });

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Gets a file ready to send. A photo is redrawn at up to 1920 px as a JPEG (a PNG stays a PNG, so
 * screenshots stay sharp): this also drops the hidden details in it, like where it was taken. With
 * [original] the photo is sent exactly as it is.
 */
export const prepareFile = async (file: File, { original = false } = {}): Promise<PreparedFile> => {
  const category = categoryOf(file.name);
  let blob: Blob = file;
  let name = file.name;
  let mime = file.type || "application/octet-stream";
  let width: number | undefined;
  let height: number | undefined;
  let duration_ms: number | undefined;
  let preview: string | undefined;

  if (category === "image" && !/gif$/i.test(extOf(file.name))) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      width = bmp.width;
      height = bmp.height;
      preview = tinyPreview(bmp, bmp.width, bmp.height);
      if (!original) {
        const png = extOf(file.name) === "png";
        const scale = Math.min(1, PHOTO_SIDE / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * scale));
        const h = Math.max(1, Math.round(bmp.height * scale));
        const c = canvasOf(w, h);
        const ctx = c.getContext("2d");
        if (ctx) {
          if (!png) {
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, w, h);
          }
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(bmp, 0, 0, w, h);
          const out = await toBlob(c, png ? "image/png" : "image/jpeg", 0.85);
          // a PNG is only redrawn when that makes it smaller or it had to shrink
          if (out && (!png || scale < 1 || out.size < file.size)) {
            blob = out;
            name = renameTo(file.name, png ? "png" : "jpg");
            mime = png ? "image/png" : "image/jpeg";
            width = w;
            height = h;
          }
        }
      }
      bmp.close();
    } catch {
      // a picture this browser can't open (e.g. HEIC outside Safari) is sent as it is
    }
  } else if (category === "video") {
    ({ width, height, duration_ms, preview } = await videoDetails(file));
    // where it was filmed is taken out, as for photos (the picture and sound stay exactly as they are)
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (stripVideoLocation(bytes) > 0) blob = new Blob([bytes], { type: file.type || mime });
  }

  const sha256 = hex(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
  return { blob, name, category, mime, width, height, duration_ms, preview, sha256 };
};

/* ── talking to the server ── */
export class FileSendError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
/** status of a request dropped because the person who started the job is no longer signed in */
export const SIGNED_OUT = -1;

/** [owner]: the sign-in a file job started with; the request is dropped if it isn't the current one. */
const api = async <T>(method: string, path: string, body?: unknown, owner?: string): Promise<T> => {
  const token = signIn();
  if (!token || (owner !== undefined && token !== owner)) throw new FileSendError("signed out", SIGNED_OUT);
  const res = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", authorization: token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new FileSendError(json.message || "The file couldn't be sent.", res.status);
  return json.data as T;
};

type UploadTarget = { method: string; url: string; headers: Record<string, string>; resumable: boolean };
/** "duplicate": a file I sent before, held back (hold) until it's this file's turn */
type Started = { file_id: string; status: "uploading" | "clean" | "duplicate"; upload?: UploadTarget; message?: IChatMessage };

/**
 * Opens a view-once photo sent to me: the server gives its bytes this one time and deletes it. Returns a
 * blob: address for the viewer (revoke it when the viewer closes); nothing is saved anywhere.
 */
export const openViewOnce = async (messageId: number): Promise<string> => {
  const token = signIn();
  if (!token) throw new FileSendError("signed out", SIGNED_OUT);
  const res = await fetch(`${apiBaseUrl}/chat/messages/${messageId}/view-once`, { method: "POST", headers: { authorization: token }, cache: "no-store" });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new FileSendError(json.message || "The photo couldn't be opened.", res.status);
  }
  return URL.createObjectURL(await res.blob());
};

export const startUpload = (conversationId: number, body: Record<string, unknown>, owner?: string) =>
  api<Started>("POST", `/chat/conversations/${conversationId}/files`, body, owner);
export const completeUpload = (fileId: string, owner?: string) =>
  api<{ status: string; reason?: string }>("POST", `/chat/files/${fileId}/complete`, undefined, owner);
export const cancelUpload = (fileId: string, owner?: string) => api("DELETE", `/chat/files/${fileId}`, undefined, owner).catch(() => undefined);

/* every file job still on its way, so signing out can stop them all */
const liveJobs = new Set<AbortController>();
/** A stop switch for one file job, stopped too when the person signs out. */
export const jobSwitch = () => {
  const c = new AbortController();
  liveJobs.add(c);
  c.signal.addEventListener("abort", () => liveJobs.delete(c));
  return c;
};
export const jobDone = (c: AbortController | undefined) => {
  if (c) liveJobs.delete(c);
};

/** One PUT with progress; resolves with the response status (0 when the connection dropped). */
const put = (target: UploadTarget, body: Blob, headers: Record<string, string>, onProgress: (sent: number) => void, signal?: AbortSignal) =>
  new Promise<{ status: number; range: string | null }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, absoluteUrl(target.url));
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    // Range only means something on Drive's "partly received" answer (308); elsewhere the browser hides it
    xhr.onload = () => resolve({ status: xhr.status, range: target.resumable && xhr.status === 308 ? xhr.getResponseHeader("Range") : null });
    xhr.onerror = () => resolve({ status: 0, range: null });
    xhr.onabort = () => reject(new FileSendError("cancelled", 0));
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(body);
  });

/**
 * Uploads to the link the server gave. A Drive upload that drops part-way asks Drive how much arrived and
 * carries on from there (up to 3 times).
 */
export const uploadTo = async (target: UploadTarget, blob: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal) => {
  const total = blob.size;
  let from = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (signal?.aborted) throw new FileSendError("cancelled", 0);
    const part = from ? blob.slice(from) : blob;
    const headers = { ...target.headers, ...(from ? { "Content-Range": `bytes ${from}-${total - 1}/${total}` } : {}) };
    const res = await put(target, part, headers, (sent) => onProgress(Math.min(1, (from + sent) / total)), signal);
    if (res.status >= 200 && res.status < 300) return;
    if (!target.resumable || (res.status && res.status < 500 && res.status !== 308)) {
      throw new FileSendError(res.status === 413 ? "The file is bigger than it should be." : "The upload failed. Please try again.", res.status);
    }
    // how much did Drive keep?
    const probe = await put(target, new Blob([]), { "Content-Range": `bytes */${total}` }, () => {}, signal).catch(() => ({ status: 0, range: null }));
    if (probe.status >= 200 && probe.status < 300) return;
    const m = probe.range ? /bytes=0-(\d+)/.exec(probe.range) : null;
    from = m ? Number(m[1]) + 1 : 0;
    await new Promise((r) => window.setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new FileSendError("The connection kept dropping. Please try again.", 0);
};

/* ── opening ── */
const links = new Map<string, { url: string; at: number }>();
const LINK_TTL = 4 * 60 * 1000; // the server's links last 5 minutes

/** A link to the file of message [id] (inline: to show a photo or video here, not download it). */
export const fileLink = async (messageId: number, inline: boolean) => {
  const key = `${messageId}:${inline ? 1 : 0}`;
  const hit = links.get(key);
  if (hit && Date.now() - hit.at < LINK_TTL) return hit.url;
  const data = await api<{ url: string }>("GET", `/chat/messages/${messageId}/file${inline ? "?inline=1" : ""}`);
  const url = absoluteUrl(data.url);
  links.set(key, { url, at: Date.now() });
  return url;
};
export const forgetLink = (messageId: number) => {
  links.delete(`${messageId}:1`);
  links.delete(`${messageId}:0`);
};

/* my own just-sent files: shown from memory, not downloaded again */
const localUrls = new Map<string, string>();
export const rememberLocalFile = (fileId: string, url: string) => {
  const own = ownBlobUrl(url);
  if (fileId && own) localUrls.set(fileId, own);
};
export const localFileUrl = (fileId: string) => localUrls.get(fileId);

/** Sign-out: stops my files on their way and forgets the 5-minute links and my local copies. */
export const resetFileState = () => {
  Array.from(liveJobs).forEach((c) => c.abort());
  liveJobs.clear();
  links.clear();
  localUrls.forEach((url) => URL.revokeObjectURL(url));
  localUrls.clear();
};

/** Downloads the file of message [m] (the server's link says "attachment", so the page stays). */
export const downloadFile = async (m: Msg) => {
  const url = await fileLink(m.id, false);
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.download = (m.meta as IFileMeta | null)?.file?.name || "";
  document.body.appendChild(a);
  a.click();
  a.remove();
};

/* ── words ── */
export const sizeText = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
};

const TYPE_WORDS: Record<string, string> = {
  pdf: "PDF", doc: "Word", docx: "Word", odt: "Document", rtf: "Document", txt: "Text", md: "Text", log: "Text",
  xls: "Excel", xlsx: "Excel", ods: "Spreadsheet", csv: "CSV", ppt: "PowerPoint", pptx: "PowerPoint", odp: "Slides",
  zip: "ZIP", json: "JSON", xml: "XML",
};
/** "PDF", "Word", "MP3"… */
export const typeWord = (name: string) => TYPE_WORDS[extOf(name)] || extOf(name).toUpperCase() || "File";

/** "📷 Photo" / "📄 report.pdf" (what a reply or the chat list shows). */
export const fileLabel = (meta: IFileMeta | null | undefined) => {
  const f = meta?.file;
  if (!f) return "File";
  if (meta?.caption) return meta.caption;
  return f.category === "image" ? "Photo" : f.category === "video" ? "Video" : f.category === "audio" ? "Audio" : f.name;
};
