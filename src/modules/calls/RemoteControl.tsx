import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Modal, Spin, message } from "antd";
import { CircleCheck, Download, Hand, Monitor, MonitorUp, MousePointer2, PhoneOff, ShieldCheck, Store } from "lucide-react";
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
};
export type ScreenInfo = { surface?: string; width?: number; height?: number } | null;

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
  /** asks for control; in a group call, of this person's screen */
  request: (targetId?: number) => void;
  answer: (allow: boolean, screen: ScreenInfo) => Promise<void>;
  stop: () => void;
  send: (e: RcInput) => void;
};

const READY_KEY = "dblhelp_ready"; // this browser has seen the helper connect (the dialog then says so)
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

const IDLE = { state: "idle" as RcState, role: null as Role, controller: "", target: "", targetId: null as number | null, token: null as string | null, admin: false, secure: false, update: null as string | null };

/** `meId` (group calls): my user id, to tell whether I control, am controlled, or only watch. */
export function useRemoteControl(callId: string | null, active: boolean, meId?: number | null): RemoteControl {
  const [s, setS] = useState(IDLE);
  const callRef = useRef(callId);
  callRef.current = callId;
  const meRef = useRef(meId);
  meRef.current = meId;
  const roleRef = useRef<Role>(null);
  roleRef.current = s.role;

  useEffect(() => {
    const mine = (p?: { call_id?: string }) => !!p && !!callRef.current && p.call_id === callRef.current;
    const onRequest = (p: Status) => {
      if (!mine(p)) return;
      setS({ ...IDLE, state: "asking", role: "target", controller: p.controller.name, target: p.target.name, targetId: p.target.id });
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
        admin: !!p.admin,
        secure: !!p.secure,
        update: p.update || null,
      }));
      if (p.state === "live" && roleRef.current === "target") localStorage.setItem(READY_KEY, "1");
    };
    const onEnded = (p: Status & { reason: string }) => {
      if (!mine(p)) return;
      const role = roleRef.current;
      setS(IDLE);
      if (p.reason === "call_ended" || role === "watcher") return;
      if (role === "controller" && p.reason === "declined") message.info(`${p.target.name} declined remote control.`);
      else if (role === "controller" && p.reason === "no_answer") message.info(`${p.target.name} ${ENDED_TEXT.no_answer}.`);
      else if (ENDED_TEXT[p.reason] && p.reason !== "no_answer") message.info(ENDED_TEXT[p.reason] + ".");
      else if (p.reason !== "declined" && p.reason !== "no_answer") message.info("Remote control ended.");
    };
    socket.on("rc:request", onRequest);
    socket.on("rc:status", onStatus);
    socket.on("rc:ended", onEnded);
    return () => {
      socket.off("rc:request", onRequest);
      socket.off("rc:status", onStatus);
      socket.off("rc:ended", onEnded);
    };
  }, []);

  // the call ended or changed: nothing is going on any more
  useEffect(() => {
    if (!active) setS(IDLE);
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
    if (callRef.current) socket.emit("rc:input", { call_id: callRef.current, e });
  };

  return { ...s, request, answer, stop, send };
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
                  {storeLink ? "From the Store: once it's installed, click Open DBL Remote Help above. " : ""}
                  The installer doesn't come from the Store, so the first time Windows may say "Windows protected your PC": click More info, then
                  Run anyway.
                </p>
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
  const live = rc.role === "controller" && rc.state === "live";
  const send = rc.send;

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
        e.preventDefault();
        e.stopPropagation();
        send({ k: "key", code: e.code, down: true });
      }}
      onKeyUp={(e) => {
        if (!e.code) return;
        e.preventDefault();
        e.stopPropagation();
        send({ k: "key", code: e.code, down: false });
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        send({ k: "release" }); // nothing stays pressed on the other PC
      }}
    >
      {rc.secure ? (
        // Windows' secure desktop: the share shows nothing new and no input gets through until it's answered
        <div className="rc-surface-wait" role="status">
          <span className="rc-surface-wait-ring" aria-hidden="true" />
          <b>Waiting for {rc.target} to click Yes</b>
          <small>Windows is showing a permission prompt on their PC. Only they can see and answer it.</small>
        </div>
      ) : (
        !focused && <span className="rc-surface-hint">Click to control {rc.target}'s PC</span>
      )}
    </div>
  );
};

