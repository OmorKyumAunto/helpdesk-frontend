import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Modal, Spin, message } from "antd";
import { ArrowDownToLine, ArrowUpFromLine, CircleCheck, ClipboardCopy, ClipboardPaste, Download, Hand, Monitor, MonitorUp, MousePointer2, Paperclip, PhoneOff, RefreshCw, ShieldCheck, Store, X } from "lucide-react";
import { socket } from "../../hooks/socket";
import { apiBaseUrl } from "../../app/slice/baseQuery";

/* Remote control in calls, like Teams' Request control. In a one-to-one call either person can ask to
   control the other's screen while it's shared; in a group call anyone can ask the person who is sharing
   (one person controls at a time, and everyone in the call sees who controls whose PC). The person asked
   allows it each time (and can decline, then be asked again). A web page can't move the mouse, so the controlled PC runs DBL Remote Help, a small
   Windows program (Backend/remote-helper) opened with a one-time token: through the dblhelp:// link
   once it has run on that PC, or as a download the first time. The server relays input only while the
   session is live (Backend/api/v1/socket/remote.js). */

export type RcState = "idle" | "asking" | "starting" | "live";
/** watcher: in a group call where someone else controls another person's PC */
type Role = "controller" | "target" | "watcher" | null;
type RcInput =
  | { k: "move"; x: number; y: number }
  | { k: "down" | "up"; b: "left" | "right" | "middle"; x: number; y: number }
  | { k: "wheel"; dx: number; dy: number }
  | { k: "key"; code: string; down: boolean }
  | { k: "release" };

type Status = {
  call_id: string;
  state: RcState;
  controller: { id: number; name: string };
  target: { id: number; name: string };
  /** DBL Remote Help runs as administrator (installers and admin windows can be used) */
  admin?: boolean;
  /** Windows shows its secure desktop on that PC (a "Do you want to allow…" prompt): it must be answered there */
  secure?: boolean;
  /** the helper on that PC is out of date (its version): it must be updated before it can connect */
  update?: string | null;
  /** DBL Remote Help on that PC can send and receive files and copied text (1.0.6 and later) */
  files?: boolean;
  /** files sent to that PC go where the person works: pasted, or dropped on a folder (1.0.7 and later) */
  paste?: boolean;
  /** that PC's helper can copy and paste with the controller's PC (1.0.8 and later) */
  clip?: boolean;
  /** copy and paste is on: DBL Remote Help runs on the controller's PC too */
  bridge?: boolean;
};

/** A file on the way between the two PCs (Backend/api/v1/socket/remoteFiles.js). */
export type RcFile = {
  id: string;
  /** to_pc: from the controller to the controlled PC; to_controller: the other way */
  dir: "to_pc" | "to_controller";
  name: string;
  size: number;
  /** bytes that have reached the other side */
  done: number;
  state: "waiting" | "sending" | "checking" | "done" | "blocked" | "failed" | "cancelled";
  note?: string | null;
  from: string;
  to: string;
  /** the controller's download address (files from the PC) */
  url?: string;
  /** files to the PC (1.0.7 and later): where the helper put it ("Desktop", "Documents › Reports") */
  where?: string | null;
  /** it was pasted with Ctrl+V (into whatever was in front on that PC) */
  pasted?: boolean;
  /** copy and paste: copied on one PC, pasted on the other with the normal Paste */
  clip?: boolean;
};
/** Where files sent to the PC go (1.0.7 and later; older helpers save in Downloads › DBL Remote Help):
    paste: Ctrl+V on the screen, pasted on that PC like a local paste; drop: into the folder or desktop under
    the drop point (x, y: 0..1 of their screen); here: the folder open in front there. */
export type SendHow = { mode: "paste" } | { mode: "drop"; x: number; y: number } | { mode: "here" };
const FILE_ACTIVE = new Set(["waiting", "sending", "checking"]);
export type ScreenInfo = { surface?: string; width?: number; height?: number } | null;
/** The controller's small card about copy and paste: it just went on; it needs DBL Remote Help on their PC;
    the copy on their PC is too old (from the Store: update there; from the website: it updates itself). */
export type BridgeCard = null | "on" | "install" | "old-store" | "old-web";

export type RemoteControl = {
  state: RcState;
  role: Role;
  controller: string;
  target: string;
  /** the controlled person's user id */
  targetId: number | null;
  /** the controlled person: the launch token while the helper starts */
  token: string | null;
  admin: boolean;
  secure: boolean;
  update: string | null;
  /** the controller's user id (group calls: whose connection gets the smooth picture) */
  controllerId: number | null;
  /** files and copied text work in this session */
  files: boolean;
  /** files go where the person works on that PC (pasted, dropped on a folder), not only to Downloads */
  paste: boolean;
  /** files on the way, and the ones that just finished */
  transfers: RcFile[];
  /** the controller sends files to the controlled PC */
  sendFiles: (list: File[], how?: SendHow) => void;
  cancelFile: (id: string) => void;
  /** the controller's copied text, sent just before a paste on the other PC */
  sendClip: (text: string) => void;
  /** that PC's helper can copy and paste with the controller's PC (1.0.8 and later) */
  clip: boolean;
  /** copy and paste is on (DBL Remote Help runs on the controller's PC too): what's copied on either PC is
      pasted on the other with the normal Paste, files, folders and text */
  bridge: boolean;
  /** the controller is turning copy and paste on (DBL Remote Help is opening on their PC) */
  bridgeBusy: boolean;
  bridgeCard: BridgeCard;
  /** the controller's one-time token for DBL Remote Help on their own PC (the card's install links) */
  bridgeToken: string | null;
  bridgeOn: () => void;
  bridgeOff: () => void;
  /** the controller's first click on the other PC's screen: copy and paste starts if they use it (a click
      lets the browser open DBL Remote Help, which it may not do by itself) */
  wakeBridge: () => void;
  closeBridgeCard: () => void;
  /** copy and paste on: are the files copied on the controller's PC (their names) on the other PC's clipboard? */
  clipReady: (names: string[]) => Promise<boolean>;
  /** asks for control; in a group call, of this person's screen */
  request: (targetId?: number) => void;
  answer: (allow: boolean, screen: ScreenInfo) => Promise<void>;
  stop: () => void;
  send: (e: RcInput) => void;
};

const READY_KEY = "dblhelp_ready"; // this browser has seen the helper connect (the dialog then says so)
const BRIDGE_KEY = "dblhelp_bridge"; // this browser's person uses copy and paste: it starts by itself next time
const BRIDGE_HINT_MS = 7000; // after turning copy and paste on, how long DBL Remote Help gets before install options show
const BRIDGE_ON_MS = 4500; // "Copy and paste is on" shows this long
const INSTALL_HINT_MS = 3500; // after Allow, how long DBL Remote Help gets to connect before install options show
const ENDED_TEXT: Record<string, string> = {
  no_answer: "didn't answer the remote-control request",
  helper_not_started: "DBL Remote Help didn't start in time",
  time_limit: "Remote control ended after 2 hours",
};

// DBL Remote Help's Microsoft Store ID (Partner Center > Product identity > Store ID). First-time users can
// install the helper from the Store, which Windows trusts (no "Windows protected your PC" warning); the
// installer stays as the other option. Live on the Store since 2026-12-05:
// https://apps.microsoft.com/detail/9P4JTNQH94QJ. Set it to "" to offer only the installer again.
const STORE_ID = "9P4JTNQH94QJ";
const storeLink = STORE_ID ? `ms-windows-store://pdp/?ProductId=${STORE_ID}` : null;

const helperLinks = (token: string) => {
  const server = new URL(apiBaseUrl).origin;
  return {
    open: `dblhelp://connect?t=${token}&server=${encodeURIComponent(server)}`,
    // the installer (Next > Install > Finish); Finish connects with this token
    setup: `${apiBaseUrl}/remote/helper/DBL-Remote-Help-Setup_${token}.exe`,
  };
};

// Opens the helper through its dblhelp:// link from a hidden frame, so the helpdesk page itself never
// navigates away (some browsers replace the page when a link has no program behind it).
const launchHelper = (url: string) => {
  const frame = document.createElement("iframe");
  frame.style.display = "none";
  frame.src = url;
  document.body.appendChild(frame);
  window.setTimeout(() => frame.remove(), 3000);
};

const IDLE = {
  state: "idle" as RcState,
  role: null as Role,
  controller: "",
  target: "",
  targetId: null as number | null,
  controllerId: null as number | null,
  token: null as string | null,
  admin: false,
  secure: false,
  update: null as string | null,
  files: false,
  paste: false,
  clip: false,
  bridge: false,
};
const NO_BRIDGE = { busy: false, card: null as BridgeCard, token: null as string | null };

const apiOrigin = () => new URL(apiBaseUrl).origin;
/** A download from the API without leaving the call page (a hidden frame; the server says "attachment"). */
const downloadInFrame = (path: string) => {
  const frame = document.createElement("iframe");
  frame.style.display = "none";
  frame.src = apiOrigin() + path;
  document.body.appendChild(frame);
  window.setTimeout(() => frame.remove(), 10 * 60 * 1000);
};
/** Writes text to this PC's clipboard; when the page isn't focused (the browser refuses), on the next focus. */
let pendingClip: string | null = null;
const writeClip = (text: string) => {
  pendingClip = text;
  const go = () =>
    navigator.clipboard
      ?.writeText(pendingClip || "")
      .then(() => (pendingClip = null))
      .catch(() => window.addEventListener("focus", go, { once: true }));
  if (document.hasFocus()) void go();
  else window.addEventListener("focus", go, { once: true });
};

/** `meId` (group calls): my user id, to tell whether I control, am controlled, or only watch. */
export function useRemoteControl(callId: string | null, active: boolean, meId?: number | null): RemoteControl {
  const [s, setS] = useState(IDLE);
  const [transfers, setTransfers] = useState<RcFile[]>([]);
  const downloads = useRef(new Set<string>()); // files from the PC whose download has started here
  const stopped = useRef(new Set<string>()); // files that ended: their upload loop stops
  const callRef = useRef(callId);
  callRef.current = callId;
  const meRef = useRef(meId);
  meRef.current = meId;
  const roleRef = useRef<Role>(null);
  roleRef.current = s.role;
  // copy and paste, on the controller's side
  const [bridgeUi, setBridgeUi] = useState(NO_BRIDGE);
  const bridgeTimer = useRef(0);
  const bridgeOnTimer = useRef(0);
  const bridgeClicked = useRef(false); // turned on with the button: say when it's on
  const bridgeTried = useRef(false); // started by itself in this session
  const bridgeWoke = useRef(false); // started again on the first click on their screen
  const resetBridge = () => {
    window.clearTimeout(bridgeTimer.current);
    window.clearTimeout(bridgeOnTimer.current);
    bridgeClicked.current = false;
    setBridgeUi(NO_BRIDGE);
  };

  useEffect(() => {
    const mine = (p?: { call_id?: string }) => !!p && !!callRef.current && p.call_id === callRef.current;
    const onRequest = (p: Status) => {
      if (!mine(p)) return;
      setS({ ...IDLE, state: "asking", role: "target", controller: p.controller.name, target: p.target.name, targetId: p.target.id, controllerId: p.controller.id });
    };
    const onStatus = (p: Status) => {
      if (!mine(p)) return;
      // a group call tells everyone in it: someone else's session makes me a watcher
      const me = meRef.current;
      const watching = !!me && p.controller.id !== me && p.target.id !== me;
      setS((prev) => ({
        ...prev,
        role: watching ? "watcher" : prev.role,
        state: p.state,
        controller: p.controller.name,
        target: p.target.name,
        targetId: p.target.id,
        controllerId: p.controller.id,
        files: !!p.files,
        paste: !!p.paste,
        clip: !!p.clip,
        bridge: !!p.bridge,
        admin: !!p.admin,
        secure: !!p.secure,
        update: p.update || null,
      }));
      if (p.state === "live" && roleRef.current === "target") localStorage.setItem(READY_KEY, "1");
      // copy and paste went on: remembered, so it starts by itself next time
      if (p.bridge && roleRef.current === "controller") {
        localStorage.setItem(BRIDGE_KEY, "1");
        window.clearTimeout(bridgeTimer.current);
        const said = bridgeClicked.current;
        bridgeClicked.current = false;
        setBridgeUi((b) => ({ busy: false, token: null, card: said ? "on" : b.card === "on" ? "on" : null }));
        if (said) {
          window.clearTimeout(bridgeOnTimer.current);
          bridgeOnTimer.current = window.setTimeout(() => setBridgeUi((b) => (b.card === "on" ? { ...b, card: null } : b)), BRIDGE_ON_MS);
        }
      }
    };
    const onEnded = (p: Status & { reason: string }) => {
      if (!mine(p)) return;
      const role = roleRef.current;
      setS(IDLE);
      resetBridge();
      if (p.reason === "call_ended" || role === "watcher") return;
      if (role === "controller" && p.reason === "declined") message.info(`${p.target.name} declined remote control.`);
      else if (role === "controller" && p.reason === "no_answer") message.info(`${p.target.name} ${ENDED_TEXT.no_answer}.`);
      else if (ENDED_TEXT[p.reason] && p.reason !== "no_answer") message.info(ENDED_TEXT[p.reason] + ".");
      else if (p.reason !== "declined" && p.reason !== "no_answer") message.info("Remote control ended.");
    };
    // files on the way: shown to both people; a file from the PC downloads on the controller's side
    const onFile = (p: RcFile & { call_id: string }) => {
      if (!mine(p)) return;
      setTransfers((list) => {
        const i = list.findIndex((x) => x.id === p.id);
        const next = i < 0 ? [...list, p] : list.map((x) => (x.id === p.id ? { ...x, ...p, url: p.url || x.url } : x));
        return next.slice(-8);
      });
      if (p.dir === "to_controller" && p.url && roleRef.current === "controller" && !downloads.current.has(p.id)) {
        downloads.current.add(p.id);
        downloadInFrame(p.url);
      }
      if (!FILE_ACTIVE.has(p.state)) {
        stopped.current.add(p.id);
        window.setTimeout(() => setTransfers((list) => list.filter((x) => x.id !== p.id)), p.state === "done" ? 6000 : 12000);
      }
    };
    // text copied on the controlled PC: on the controller's clipboard too
    const onClip = (p: { call_id: string; text: string }) => {
      if (mine(p) && roleRef.current === "controller" && typeof p.text === "string") writeClip(p.text);
    };
    // DBL Remote Help on the controller's PC is too old for copy and paste
    const onBridgeOld = (p: { call_id: string; store?: boolean }) => {
      if (!mine(p) || roleRef.current !== "controller") return;
      window.clearTimeout(bridgeTimer.current);
      setBridgeUi((b) => ({ ...b, busy: false, card: p.store ? "old-store" : "old-web" }));
    };
    socket.on("rc:request", onRequest);
    socket.on("rc:status", onStatus);
    socket.on("rc:ended", onEnded);
    socket.on("rc:file", onFile);
    socket.on("rc:clip", onClip);
    socket.on("rc:bridge-old", onBridgeOld);
    return () => {
      socket.off("rc:request", onRequest);
      socket.off("rc:status", onStatus);
      socket.off("rc:ended", onEnded);
      socket.off("rc:file", onFile);
      socket.off("rc:clip", onClip);
      socket.off("rc:bridge-old", onBridgeOld);
    };
  }, []);

  // the call ended or changed: nothing is going on any more
  useEffect(() => {
    if (!active) {
      setS(IDLE);
      setTransfers([]);
      resetBridge();
    }
  }, [active, callId]);

  // a group call joined while someone controls a PC in it: show that here too
  useEffect(() => {
    if (!active || !callId || !meId) return;
    socket.timeout(8000).emit("rc:state", { call_id: callId }, (err: unknown, res?: { session?: Status | null }) => {
      const p = res?.session;
      if (err || !p || p.call_id !== callRef.current || p.controller.id === meId || p.target.id === meId) return;
      setS((prev) => (prev.state === "idle" ? { ...IDLE, state: p.state, role: "watcher", controller: p.controller.name, target: p.target.name, targetId: p.target.id } : prev));
    });
  }, [active, callId, meId]);

  const request = (targetId?: number) => {
    if (!callRef.current) return;
    const ask = { call_id: callRef.current, ...(targetId ? { user_id: targetId } : {}) };
    socket.timeout(8000).emit("rc:request", ask, (err: unknown, res?: Status & { ok: boolean; message?: string }) => {
      if (err || !res?.ok) return void message.error(res?.message || "Couldn't ask for remote control.");
      setS({ ...IDLE, state: "asking", role: "controller", controller: res.controller.name, target: res.target.name, targetId: res.target.id });
    });
  };

  const answer = (allow: boolean, screen: ScreenInfo) =>
    new Promise<void>((resolve) => {
      if (!callRef.current) return resolve();
      const payload = { call_id: callRef.current, allow, surface: screen?.surface, width: screen?.width, height: screen?.height };
      socket.timeout(8000).emit("rc:answer", payload, (err: unknown, res?: { ok: boolean; token?: string; message?: string }) => {
        if (!allow) {
          setS(IDLE);
          return resolve();
        }
        if (err || !res?.ok || !res.token) {
          message.error(res?.message || "Couldn't start remote control.");
          return resolve();
        }
        const token = res.token;
        setS((prev) => ({ ...prev, state: "starting", token }));
        // open it straight away: if DBL Remote Help is installed (Store, installer or download, in any
        // browser), it starts and connects; if not, nothing happens and the dialog offers to install it
        launchHelper(helperLinks(token).open);
        resolve();
      });
    });

  const stop = () => {
    if (callRef.current) socket.emit("rc:stop", { call_id: callRef.current });
    setS(IDLE);
  };

  const send = (e: RcInput) => {
    if (!callRef.current) return;
    // a mouse move that can't go out at once is dropped (volatile): the next one is newer anyway, so the
    // pointer never trails behind a queue of old positions on a slow line
    if (e.k === "move") socket.volatile.emit("rc:input", { call_id: callRef.current, e });
    else socket.emit("rc:input", { call_id: callRef.current, e });
  };

  const sendClip = (text: string) => {
    if (callRef.current && text) socket.emit("rc:clip", { call_id: callRef.current, text: text.slice(0, 100000) });
  };

  /* Copy and paste (1.0.8): DBL Remote Help also runs on the controller's PC, with a token of its own, and the
     two PCs pass what's copied to each other. `quiet`: started by itself (no install card if it doesn't come). */
  const bridgeOn = (quiet = false) => {
    const call = callRef.current;
    if (!call) return;
    if (!quiet) bridgeClicked.current = true;
    socket.timeout(8000).emit("rc:bridge", { call_id: call }, (err: unknown, res?: { ok: boolean; token?: string; on?: boolean; message?: string }) => {
      if (err || !res?.ok || !res.token) {
        if (!quiet) message.error(res?.message || "Couldn't turn copy and paste on.");
        return;
      }
      if (res.on) return; // it's on already
      const token = res.token;
      // opened while the click still counts, so the browser lets it start (the same as for the other PC)
      launchHelper(helperLinks(token).open);
      window.clearTimeout(bridgeTimer.current);
      setBridgeUi((b) => ({ busy: true, token, card: b.card === "on" ? null : b.card }));
      bridgeTimer.current = window.setTimeout(
        () => setBridgeUi((b) => ({ ...b, busy: false, card: quiet ? b.card : b.card ?? "install" })),
        BRIDGE_HINT_MS,
      );
    });
  };
  const bridgeOff = () => {
    localStorage.removeItem(BRIDGE_KEY);
    resetBridge();
    if (callRef.current) socket.emit("rc:bridge-off", { call_id: callRef.current });
  };
  const wakeBridge = () => {
    if (roleRef.current !== "controller" || s.state !== "live" || !s.clip || s.bridge || bridgeUi.busy || bridgeWoke.current) return;
    if (localStorage.getItem(BRIDGE_KEY) !== "1") return;
    bridgeWoke.current = true;
    bridgeOn(true);
  };
  const closeBridgeCard = () => setBridgeUi((b) => ({ ...b, card: null }));
  const clipReady = (names: string[]) =>
    new Promise<boolean>((resolve) => {
      if (!callRef.current || !names.length) return resolve(false);
      socket.timeout(4000).emit("rc:clip-ready", { call_id: callRef.current, names }, (err: unknown, res?: { ok: boolean }) => resolve(!err && !!res?.ok));
    });
  // a person who uses copy and paste gets it by itself in the next session (the button turns it off again)
  useEffect(() => {
    if (s.role !== "controller" || s.state !== "live") {
      bridgeTried.current = false;
      bridgeWoke.current = false;
      return;
    }
    if (!s.clip || s.bridge || bridgeTried.current || localStorage.getItem(BRIDGE_KEY) !== "1") return;
    bridgeTried.current = true;
    bridgeOn(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.role, s.state, s.clip, s.bridge]);

  /** One file to the controlled PC: announced, then sent in pieces straight to it (nothing is stored on the server).
      `where`: how it is put on that PC (mode, drop point, and for a paste the batch it is pasted with). */
  const sendOne = (file: File, where: Record<string, unknown>) =>
    new Promise<void>((resolve) => {
      const call = callRef.current;
      if (!call) return resolve();
      socket
        .timeout(10000)
        .emit("rc:file-send", { call_id: call, name: file.name, size: file.size, ...where }, async (err: unknown, res?: { ok: boolean; id?: string; url?: string; part?: number; message?: string }) => {
          if (err || !res?.ok || !res.id || !res.url) {
            message.error(res?.message || `Couldn't send ${file.name}.`);
            return resolve();
          }
          const part = res.part || 8 * 1024 * 1024;
          let offset = 0;
          try {
            while (offset < file.size && !stopped.current.has(res.id)) {
              const piece = file.slice(offset, Math.min(offset + part, file.size));
              const r = await fetch(`${apiOrigin()}${res.url}?offset=${offset}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: piece });
              if (!r.ok) break; // the server says why (rc:file), shown in the list
              offset += piece.size;
            }
          } catch {
            // the network dropped: the server stops the file after a minute and says so
          }
          resolve();
        });
    });
  // one file after another: each gets the whole line
  const queue = useRef(Promise.resolve());
  const sendFiles = (list: File[], how?: SendHow) => {
    // a folder comes as an empty entry (the browser can't read inside it)
    const files = list.filter((f) => f.size > 0);
    if (files.length < list.length) message.info(files.length ? "Folders and empty files were left out. Zip a folder to send it." : "Folders can't be sent. Zip the folder first, then send the zip.");
    if (!files.length) return;
    // files sent together go together on that PC (a paste of several files is one paste, when the last is in)
    const where: Record<string, unknown> = how ? { ...how, batch: (Math.random().toString(36).slice(2) + "0000000000").slice(0, 10), count: files.length } : {};
    files.forEach((f) => (queue.current = queue.current.then(() => sendOne(f, where))));
  };
  const cancelFile = (id: string) => {
    stopped.current.add(id);
    if (callRef.current) socket.emit("rc:file-cancel", { call_id: callRef.current, id });
  };

  return {
    ...s,
    transfers,
    request,
    answer,
    stop,
    send,
    sendClip,
    sendFiles,
    cancelFile,
    bridgeBusy: bridgeUi.busy,
    bridgeCard: bridgeUi.card,
    bridgeToken: bridgeUi.token,
    bridgeOn: () => bridgeOn(false),
    bridgeOff,
    wakeBridge,
    closeBridgeCard,
    clipReady,
  };
}

/* ── The controlled person: allow / deny, then open the helper ── */

// "Md. Salim Reza Jim" -> "SR": the first letters of the first two words, skipping honorifics
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => w && !/^(md|mohammad|mohammed|muhammad|mst|mrs|mr|dr)\.?$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

export const RemoteConsent: React.FC<{
  rc: RemoteControl;
  screen: () => ScreenInfo;
  sharing: boolean;
  shareEntireScreen: () => void;
}> = ({ rc, screen, sharing, shareEntireScreen }) => {
  const [busy, setBusy] = useState(false);
  // a few seconds after Allow without DBL Remote Help connecting: it may not be installed on this PC
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    setWaited(false);
    if (rc.state !== "starting") return;
    const t = window.setTimeout(() => setWaited(true), INSTALL_HINT_MS);
    return () => window.clearTimeout(t);
  }, [rc.state, rc.token]);
  const open = rc.role === "target" && (rc.state === "asking" || rc.state === "starting");
  const info = sharing ? screen() : null;
  const entireScreen = !!info && info.surface === "monitor";
  const links = rc.token ? helperLinks(rc.token) : null;

  if (!open) return null;
  const asking = rc.state === "asking";
  const allow = async () => {
    setBusy(true);
    await rc.answer(true, screen());
    setBusy(false);
  };
  return (
    <Modal
      open
      centered
      zIndex={2800}
      width={460}
      closable={false}
      maskClosable={false}
      footer={null}
      className="rc-consent rc-theme-dark"
      styles={{ mask: { backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" } }}
    >
      <div className="rcm">
        {asking ? (
          <>
            <div className="rcm-hero" aria-hidden="true">
              <span className="rcm-av">{initials(rc.controller)}</span>
              <span className="rcm-link">
                <i />
                <MousePointer2 size={16} />
                <i />
              </span>
              <span className="rcm-av is-pc">
                <Monitor size={24} />
              </span>
            </div>
            <h3 className="rcm-title rc-consent-title">Allow {rc.controller} to control your screen?</h3>
            <p className="rcm-text">They'll be able to use your mouse and keyboard on this PC while you watch.</p>
            <ul className="rcm-points">
              <li>
                <ShieldCheck size={16} /> You decide every time
              </li>
              <li>
                <Hand size={16} /> A Stop button stays on top of your screen
              </li>
              <li>
                <PhoneOff size={16} /> It ends when the call ends
              </li>
            </ul>
            {entireScreen ? (
              <div className="rcm-status is-ok rc-note">
                <CircleCheck size={16} /> You're sharing your entire screen
              </div>
            ) : (
              <div className="rcm-status rc-note">
                <MonitorUp size={16} />
                <span>{sharing ? "You're sharing a window or tab. Share your entire screen instead." : "Share your entire screen first."}</span>
                <button type="button" className="rcm-mini" onClick={shareEntireScreen}>
                  Share entire screen
                </button>
              </div>
            )}
            <div className="rcm-actions">
              <button type="button" className="rcm-btn is-ghost" onClick={() => void rc.answer(false, null)} disabled={busy}>
                Deny
              </button>
              <button type="button" className="rcm-btn is-primary rc-allow" onClick={() => void allow()} disabled={!entireScreen || busy}>
                {busy && <Spin size="small" />}
                Allow
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="rcm-hero" aria-hidden="true">
              <span className="rcm-app">
                <MousePointer2 size={28} />
                <span className="rcm-ring" />
              </span>
            </div>
            {rc.update ? (
              <>
                <h3 className="rcm-title rc-consent-title">Update DBL Remote Help</h3>
                <p className="rcm-text rc-update-text">
                  The DBL Remote Help on this PC (version {rc.update}) is out of date. Install the new version once: it replaces the old one and
                  connects by itself.
                </p>
              </>
            ) : (
              <>
                <h3 className="rcm-title rc-consent-title">Opening DBL Remote Help…</h3>
                <p className="rcm-text">
                  If your browser asks, click <strong>Open</strong> and tick <strong>Always allow</strong>. Then Windows asks to allow DBL Remote Help:
                  click <strong>Yes</strong>, so {rc.controller} can use installers and admin apps too.
                </p>
              </>
            )}
            {links && !rc.update && (
              <div className="rcm-actions is-single">
                <a
                  className="rcm-btn is-primary rc-download"
                  href={links.open}
                  onClick={(e) => {
                    // through the hidden frame: the call page must never navigate away
                    e.preventDefault();
                    launchHelper(links.open);
                  }}
                >
                  <MousePointer2 size={17} /> Open DBL Remote Help
                </a>
              </div>
            )}
            {links && (waited || rc.update) && (
              <div className="rcm-install rc-install">
                <p className="rcm-install-title">
                  {rc.update ? "Install the update:" : "Not installed on this PC, or it didn't open? Install the latest version:"}
                </p>
                <div className="rcm-cards">
                  {storeLink && (
                    <a
                      className="rcm-card rc-download"
                      href={storeLink}
                      onClick={(e) => {
                        e.preventDefault();
                        launchHelper(storeLink);
                      }}
                    >
                      <span className="rcm-card-icon is-store">
                        <Store size={20} />
                      </span>
                      <span className="rcm-card-text">
                        <b>Get it from Microsoft Store</b>
                        <small>Recommended · no Windows warning</small>
                      </span>
                    </a>
                  )}
                  {/* a new tab: the file downloads and the tab closes; if the link has expired, the message shows
                      there and the call keeps going (in this tab it replaced the page and dropped the call) */}
                  <a className="rcm-card rc-download" href={links.setup} target="_blank" rel="noopener noreferrer">
                    <span className="rcm-card-icon">
                      <Download size={20} />
                    </span>
                    <span className="rcm-card-text">
                      <b>{rc.update ? "Download update" : "Download installer"}</b>
                      <small>Next, Install, Finish · connects by itself</small>
                    </span>
                  </a>
                </div>
                <p className="rcm-note rc-alt">
                  {storeLink ? `From the Store: once it's ${rc.update ? "updated" : "installed"}, click Open DBL Remote Help ${rc.update ? "below" : "above"}. ` : ""}
                  The installer doesn't come from the Store, so the first time Windows may say "Windows protected your PC": click More info, then
                  Run anyway.
                </p>
              </div>
            )}
            {/* updated from the Store: it doesn't connect by itself, so it's opened again (the link is still good) */}
            {links && rc.update && storeLink && (
              <div className="rcm-actions is-single">
                <a
                  className="rcm-btn rc-download"
                  href={links.open}
                  onClick={(e) => {
                    e.preventDefault();
                    launchHelper(links.open);
                  }}
                >
                  <MousePointer2 size={17} /> Open DBL Remote Help
                </a>
              </div>
            )}
            <button type="button" className="rcm-cancel" onClick={rc.stop}>
              Cancel
            </button>
          </>
        )}
      </div>
    </Modal>
  );
};

/* ── A small chip at the bottom right: what is going on, and Stop (2026-12-21: it was at the top; the user
   wants every control notice small and at the bottom right, like DBL Remote Help's own bar) ── */

/** What the chip says (empty: no chip). The screen-sharing chip uses the same spot and stays hidden while
 *  this has text. */
export const remoteChipNote = (rc: RemoteControl) => {
  let text = "";
  let action = "Stop";
  // while controlling, keep it to a few words: the person's screen is what matters
  let limited = false;
  if (rc.role === "controller") {
    if (rc.state === "asking") (text = `Asking ${rc.target} to allow control…`), (action = "Cancel");
    else if (rc.state === "starting") (text = `${rc.target} is opening DBL Remote Help…`), (action = "Cancel");
    else if (rc.state === "live" && rc.secure) text = `Waiting for ${rc.target} to click Yes on their PC`; // the screen itself shows the longer explanation
    else if (rc.state === "live") (text = `Controlling ${rc.target}`), (limited = !rc.admin);
  } else if (rc.role === "target" && rc.state === "live") {
    text = `${rc.controller} is controlling your PC`;
  } else if (rc.role === "watcher" && rc.state === "live") {
    (text = `${rc.controller} is controlling ${rc.target}'s PC`), (action = "");
  }
  return { text, action, limited };
};

export const RemoteChip: React.FC<{ rc: RemoteControl }> = ({ rc }) => {
  const { text, action, limited } = remoteChipNote(rc);
  const picker = useRef<HTMLInputElement | null>(null);
  const canSend = rc.role === "controller" && rc.state === "live" && rc.files && !rc.secure;
  const canClip = rc.role === "controller" && rc.state === "live" && rc.clip && !rc.secure;
  // the controlled person knows: what they copy can be pasted on the controller's PC, and the other way round
  const clipShared = rc.role === "target" && rc.state === "live" && rc.bridge;
  return createPortal(
    <AnimatePresence>
      {text && (
        <motion.div
          key="rc-chip"
          className={`rc-chip${rc.state === "live" ? " is-live" : ""}${rc.state === "live" && rc.secure ? " is-wait" : ""}${action ? "" : " is-plain"}`}
          role="status"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
        >
          <i className="rc-chip-dot" />
          <span>{text}</span>
          {limited && (
            <span
              className="rc-chip-tag"
              title="DBL Remote Help is running without admin rights on their PC: installers and admin windows won't respond to you."
            >
              No admin rights
            </span>
          )}
          {clipShared && (
            <span
              className="rc-chip-tag is-clip"
              title={`Copy and paste is on: what you copy on this PC can be pasted on ${rc.controller}'s PC, and what they copy can be pasted here.`}
            >
              Copy &amp; paste
            </span>
          )}
          {canClip && (
            <button
              type="button"
              className={`rc-chip-icon rc-clip-switch${rc.bridge ? " is-on" : rc.bridgeBusy ? " is-busy" : ""}`}
              onClick={rc.bridge ? rc.bridgeOff : rc.bridgeOn}
              aria-pressed={rc.bridge}
              aria-label={rc.bridge ? "Turn copy and paste off" : "Turn copy and paste on"}
              title={
                rc.bridge
                  ? `Copy and paste is on: copy on your PC or ${rc.target}'s, paste on the other (files, folders and text). Click to turn it off.`
                  : rc.bridgeBusy
                    ? "Opening DBL Remote Help on your PC…"
                    : `Copy and paste between your PC and ${rc.target}'s PC, like on one PC`
              }
            >
              <ClipboardCopy size={15} />
            </button>
          )}
          {canSend && (
            <>
              <button
                type="button"
                className="rc-chip-icon"
                onClick={() => picker.current?.click()}
                aria-label={`Send files to ${rc.target}'s PC`}
                title={
                  rc.paste
                    ? `Send files into the folder open on ${rc.target}'s PC (or copy files here and press Ctrl+V on their screen)`
                    : `Send files to ${rc.target}'s PC (or drop them on their screen)`
                }
              >
                <Paperclip size={15} />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  rc.sendFiles(Array.from(e.target.files || []), { mode: "here" });
                  e.target.value = "";
                }}
              />
            </>
          )}
          {action && (
            <button type="button" onClick={rc.stop}>
              {action}
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
};

/* ── Files on the way: a small stack just above the chip, for both people ── */

const fmtSize = (n: number) =>
  n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(n >= 104857600 ? 0 : 1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;

/** Where a file sent to the PC ended up: "Pasted", "Saved on the Desktop", "Saved in Documents › Reports". */
const placed = (f: RcFile, role: Role) => {
  const at = f.where ? (f.where === "Desktop" ? "on the Desktop" : `in ${f.where}`) : "";
  if (f.pasted) return at ? `Pasted ${at}` : role === "controller" ? "Pasted on their PC" : "Pasted";
  if (at) return `Saved ${at}`;
  return role === "controller" ? "Saved on their PC" : "Saved in Downloads";
};

const placedLong = (f: RcFile) =>
  [f.pasted ? "pasted" : "saved", f.where ? (f.where === "Desktop" ? "on the Desktop" : `in ${f.where}`) : f.pasted ? "" : "in Downloads › DBL Remote Help"].filter(Boolean).join(" ");

const fileLine = (f: RcFile, role: Role) => {
  const toPc = f.dir === "to_pc";
  const iSend = (role === "controller") === toPc;
  const where = toPc ? (role === "controller" ? `to ${f.to}'s PC` : `from ${f.from}`) : role === "controller" ? `from ${f.from}'s PC` : `to ${f.to}`;
  const pct = f.size ? Math.min(100, Math.floor((f.done / f.size) * 100)) : 0;
  switch (f.state) {
    case "waiting":
      return { where, status: iSend ? "Starting…" : "Waiting…", pct: 0, tone: "" };
    case "sending":
      return { where, status: `${pct}% · ${fmtSize(f.done)} of ${fmtSize(f.size)}`, pct, tone: "" };
    case "checking":
      return { where, status: "Checking for viruses…", pct: 100, tone: "" };
    case "done":
      return {
        where,
        status: toPc ? placed(f, role) : f.clip ? "Pasted" : role === "controller" ? "Downloaded" : "Sent",
        pct: 100,
        tone: f.note ? "is-note" : "is-done",
      };
    case "blocked":
      return { where, status: f.note || "Blocked: a virus was found", pct: 100, tone: "is-bad" };
    default:
      return { where, status: f.note || (f.state === "cancelled" ? "Stopped" : "Didn't arrive"), pct, tone: "is-bad" };
  }
};

/* The controller's card about copy and paste: just above the chip, with the files */
const BridgeCardView: React.FC<{ rc: RemoteControl }> = ({ rc }) => {
  const kind = rc.bridgeCard;
  if (!kind) return null;
  const links = rc.bridgeToken ? helperLinks(rc.bridgeToken) : null;
  const open = (
    <button type="button" className="rc-bridge-btn is-primary" onClick={rc.bridgeOn} disabled={rc.bridgeBusy}>
      {rc.bridgeBusy ? <span className="rc-bridge-spin" aria-hidden="true" /> : <MousePointer2 size={14} />}
      {rc.bridgeBusy ? "Opening…" : "Open DBL Remote Help"}
    </button>
  );
  const store = storeLink && (
    <a
      className="rc-bridge-btn"
      href={storeLink}
      onClick={(e) => {
        e.preventDefault();
        launchHelper(storeLink);
      }}
    >
      <Store size={14} /> Microsoft Store
    </a>
  );
  const text: Record<Exclude<BridgeCard, null>, { title: string; body: string }> = {
    on: { title: "Copy and paste is on", body: `Copy on your PC or ${rc.target}'s and paste on the other: files, folders and text.` },
    install: {
      title: "Copy and paste needs DBL Remote Help on your PC too",
      body: "Install it once; after that it opens by itself. If your browser asks, click Open.",
    },
    "old-store": { title: "Update DBL Remote Help on your PC", body: "Copy and paste needs the newest version. Update it in Microsoft Store, then click Open." },
    "old-web": { title: "DBL Remote Help on your PC is updating", body: "It updates itself now. Turn copy and paste on again in a minute." },
  };
  return (
    <motion.div
      key="rc-bridge"
      layout
      className={`rc-bridge${kind === "on" ? " is-on" : ""}`}
      role="status"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <span className="rc-file-icon" aria-hidden="true">
        {kind === "on" ? <CircleCheck size={15} /> : <ClipboardCopy size={14} />}
      </span>
      <span className="rc-bridge-text">
        <b>{text[kind].title}</b>
        <small>{text[kind].body}</small>
        {kind !== "on" && (
          <span className="rc-bridge-actions">
            {kind === "install" && (
              <>
                {open}
                {store}
                {links && (
                  <a className="rc-bridge-btn" href={links.setup} target="_blank" rel="noopener noreferrer">
                    <Download size={14} /> Installer
                  </a>
                )}
              </>
            )}
            {kind === "old-store" && (
              <>
                {store}
                {open}
              </>
            )}
            {kind === "old-web" && (
              <button type="button" className="rc-bridge-btn is-primary" onClick={rc.bridgeOn} disabled={rc.bridgeBusy}>
                <RefreshCw size={14} /> Try again
              </button>
            )}
          </span>
        )}
      </span>
      <button type="button" className="rc-file-btn" onClick={rc.closeBridgeCard} aria-label="Close">
        <X size={14} />
      </button>
    </motion.div>
  );
};

export const RemoteFiles: React.FC<{ rc: RemoteControl }> = ({ rc }) => {
  const card = rc.role === "controller" && rc.state === "live" && !!rc.bridgeCard;
  const show = (rc.transfers.length > 0 && (rc.role === "controller" || rc.role === "target")) || card;
  return createPortal(
    <AnimatePresence>
      {show && (
        <motion.div key="rc-files" className="rc-files" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} aria-live="polite">
          {rc.transfers.map((f) => {
            const line = fileLine(f, rc.role);
            const active = FILE_ACTIVE.has(f.state);
            return (
              <div
                key={f.id}
                className={`rc-file ${line.tone}`}
                title={f.state === "done" && f.dir === "to_pc" ? `${f.name}: ${placedLong(f)} on ${rc.role === "controller" ? `${f.to}'s PC` : "this PC"}` : f.name}
              >
                <span className="rc-file-icon" aria-hidden="true">
                  {f.clip ? <ClipboardPaste size={14} /> : f.dir === "to_pc" ? <ArrowUpFromLine size={14} /> : <ArrowDownToLine size={14} />}
                </span>
                <span className="rc-file-text">
                  <b title={f.name}>{f.name}</b>
                  <small>
                    {line.where} · {line.status}
                  </small>
                  {f.note && f.state === "done" && <small className="rc-file-note">{f.note}</small>}
                  {active && (
                    <i className="rc-file-bar">
                      <i style={{ width: `${line.pct}%` }} />
                    </i>
                  )}
                </span>
                {active && f.dir === "to_controller" && rc.role === "controller" && f.url && f.state === "waiting" && (
                  <button type="button" className="rc-file-btn" onClick={() => downloadInFrame(f.url as string)} aria-label={`Download ${f.name}`} title="Download">
                    <Download size={14} />
                  </button>
                )}
                {active && (
                  <button type="button" className="rc-file-btn" onClick={() => rc.cancelFile(f.id)} aria-label={`Stop ${f.name}`} title="Stop">
                    <X size={14} />
                  </button>
                )}
              </div>
            );
          })}
          <AnimatePresence>{card && <BridgeCardView key="rc-bridge" rc={rc} />}</AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
};

/* ── The controller's button, in the call window's controls ── */

/* `target` (group calls): the person whose shared screen the request is for. */
export const RequestControlButton: React.FC<{ rc: RemoteControl; available: boolean; target?: { id: number; name: string } }> = ({
  rc,
  available,
  target,
}) => {
  const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  // not for the person being controlled, and not while someone else in the call is controlling
  if (rc.role === "target" || rc.role === "watcher" || coarse) return null;
  const on = rc.role === "controller" && rc.state !== "idle";
  // only while the other person shares their screen (there is nothing to control otherwise)
  if (!on && !available) return null;
  const label = on ? "Stop remote control" : target ? `Request control of ${target.name}'s screen` : "Request control";
  return (
    <button
      type="button"
      className={`vstage-btn${on ? " is-sharing" : ""}`}
      onClick={on ? rc.stop : () => rc.request(target?.id)}
      aria-label={label}
      aria-pressed={on}
      data-tip={on ? "Stop control" : "Request control"}
    >
      <MousePointer2 size={20} />
    </button>
  );
};

/* ── The controller's surface over the shared screen: mouse and keyboard go to the other PC ── */

const BUTTON: Record<number, "left" | "middle" | "right"> = { 0: "left", 1: "middle", 2: "right" };

/* `video`: where the shared screen's <video> is, looked up inside the surface's parent (a group call: its tile). */
export const RemoteSurface: React.FC<{ rc: RemoteControl; video?: string }> = ({ rc, video: videoSelector = "video.vstage-remote" }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const pending = useRef<{ x: number; y: number } | null>(null);
  const [focused, setFocused] = useState(false);
  const [dropping, setDropping] = useState(false);
  const live = rc.role === "controller" && rc.state === "live";
  const send = rc.send;
  // Keys go out in order. Ctrl+V is a paste, like on one PC: the browser hands this PC's clipboard to the
  // page (the paste event just after the key). Copied text goes over first, then the Ctrl+V itself; copied
  // files go to that PC and DBL Remote Help pastes them there once they're in (the V stays here).
  const keys = useRef(Promise.resolve());
  const pasteWait = useRef<((how: "files" | "keys" | "late") => void) | null>(null);
  const pasteLate = useRef(0);
  const keepV = useRef(false); // this V was a file paste: its key isn't sent
  const readClip = () =>
    Promise.race([navigator.clipboard?.readText?.() ?? Promise.resolve(""), new Promise<string>((r) => window.setTimeout(() => r(""), 600))]).catch(() => "");
  const sendKey = (code: string, down: boolean, paste = false) => {
    if (paste) {
      const decided = new Promise<"files" | "keys" | "late">((resolve) => {
        pasteWait.current = resolve;
        pasteLate.current = window.setTimeout(() => resolve("late"), 400); // no paste event came (another browser): as before
      });
      keys.current = keys.current.then(async () => {
        const how = await decided;
        if (how === "files") {
          keepV.current = true;
          return;
        }
        if (how === "late" && rc.files) {
          const text = await readClip();
          if (text) rc.sendClip(text);
        }
        send({ k: "key", code, down });
      });
      return;
    }
    keys.current = keys.current.then(() => {
      if (code === "KeyV" && keepV.current) {
        if (!down) keepV.current = false; // held down (repeats) until it's let go
        return;
      }
      send({ k: "key", code, down });
    });
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const decide = pasteWait.current;
    if (!decide) return;
    pasteWait.current = null;
    window.clearTimeout(pasteLate.current); // the paste came: what it holds decides, however long that takes
    e.preventDefault();
    e.stopPropagation();
    // copied text wins (Excel and Word also put a picture of the copied part on the clipboard)
    const text = e.clipboardData?.getData("text/plain") || "";
    const list = Array.from(e.clipboardData?.files || []);
    if (!text && list.length && rc.files) {
      if (rc.bridge) {
        // copy and paste is on: the copied files (and folders) are on that PC's clipboard already, or are a
        // moment away; then only the keys go, and its own paste takes them. Copied before it was on: sent.
        void rc.clipReady(list.map((f) => f.name)).then((ready) => {
          if (ready) return decide("keys");
          rc.sendFiles(list, { mode: "paste" });
          decide("files");
        });
        return;
      }
      rc.sendFiles(list, { mode: "paste" });
      return decide("files");
    }
    if (text && rc.files) rc.sendClip(text);
    decide("keys");
  };

  // where the picture sits inside the video element (letterboxed: object-fit contain)
  const toScreen = (clientX: number, clientY: number) => {
    const video = ref.current?.parentElement?.querySelector<HTMLVideoElement>(videoSelector);
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const r = video.getBoundingClientRect();
    const scale = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
    const w = video.videoWidth * scale;
    const h = video.videoHeight * scale;
    const x = (clientX - (r.left + (r.width - w) / 2)) / w;
    const y = (clientY - (r.top + (r.height - h) / 2)) / h;
    return { x, y, inside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
  };

  // mouse moves go out at most once a frame
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const tick = () => {
      if (pending.current) {
        send({ k: "move", ...pending.current });
        pending.current = null;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, send]);

  // the wheel needs a non-passive listener to keep the page from scrolling
  useEffect(() => {
    const el = ref.current;
    if (!el || !live) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
      send({ k: "wheel", dx: e.deltaX * unit, dy: e.deltaY * unit });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [live, send]);

  if (!live) return null;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return (
    <div
      ref={ref}
      className={`rc-surface${focused ? " is-focused" : ""}`}
      tabIndex={0}
      aria-label="The other PC's screen: your mouse and keyboard control it while this is focused"
      onPointerDown={(e) => {
        e.stopPropagation(); // not a drag of the call window
        e.preventDefault();
        ref.current?.focus();
        rc.wakeBridge();
        const p = toScreen(e.clientX, e.clientY);
        const b = BUTTON[e.button];
        if (!p || !p.inside || !b) return;
        ref.current?.setPointerCapture(e.pointerId);
        send({ k: "down", b, x: p.x, y: p.y });
      }}
      onPointerUp={(e) => {
        const p = toScreen(e.clientX, e.clientY);
        const b = BUTTON[e.button];
        if (!p || !b) return;
        send({ k: "up", b, x: clamp(p.x), y: clamp(p.y) });
      }}
      onPointerMove={(e) => {
        const p = toScreen(e.clientX, e.clientY);
        if (p && (p.inside || e.buttons)) pending.current = { x: clamp(p.x), y: clamp(p.y) };
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Process" || !e.code) return; // typing through an input method
        e.stopPropagation();
        const paste = e.code === "KeyV" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !e.repeat;
        // a paste keeps its default: the browser then hands over what's copied (onPaste)
        if (!paste || !rc.files) e.preventDefault();
        sendKey(e.code, true, paste && rc.files);
      }}
      onPaste={onPaste}
      onKeyUp={(e) => {
        if (!e.code) return;
        e.preventDefault();
        e.stopPropagation();
        sendKey(e.code, false);
      }}
      onDragOver={(e) => {
        if (!rc.files || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!dropping) setDropping(true);
        // their pointer follows, so it's clear which folder the files go into
        const p = rc.paste ? toScreen(e.clientX, e.clientY) : null;
        if (p?.inside) pending.current = { x: p.x, y: p.y };
      }}
      onDragLeave={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!rc.files) return;
        e.preventDefault();
        setDropping(false);
        const p = toScreen(e.clientX, e.clientY);
        rc.sendFiles(Array.from(e.dataTransfer.files || []), p ? { mode: "drop", x: clamp(p.x), y: clamp(p.y) } : { mode: "here" });
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        send({ k: "release" }); // nothing stays pressed on the other PC
      }}
    >
      {dropping &&
        (rc.paste ? (
          // their screen stays in view: the files go into the folder (or desktop) under the pointer
          <div className="rc-surface-drop is-place" aria-hidden="true">
            <span>
              <ArrowUpFromLine size={15} />
              Drop on a folder or the desktop on {rc.target}'s PC
            </span>
          </div>
        ) : (
          <div className="rc-surface-drop" aria-hidden="true">
            <ArrowUpFromLine size={26} />
            <b>Drop to send to {rc.target}'s PC</b>
            <small>It's saved in Downloads › DBL Remote Help</small>
          </div>
        ))}
      {rc.secure ? (
        // Windows' secure desktop: the share shows nothing new and no input gets through until it's answered
        <div className="rc-surface-wait" role="status">
          <span className="rc-surface-wait-ring" aria-hidden="true" />
          <b>Waiting for {rc.target} to click Yes</b>
          <small>Windows is showing a permission prompt on their PC. Only they can see and answer it.</small>
        </div>
      ) : (
        !focused && !dropping && <span className="rc-surface-hint">Click to control {rc.target}'s PC</span>
      )}
    </div>
  );
};

