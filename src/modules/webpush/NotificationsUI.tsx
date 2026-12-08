import { useState } from "react";
import "./notifications.css";
import { Button, Switch, message } from "antd";
import { IphoneSteps } from "../../auth/components/IphoneInstall";
import { devicePlace, promptSnoozed, snoozePrompt, turnOffPush, turnOnPush, usePushState } from "./webPush";

const BellIcon = ({ size = 18, color = "#2563EB" }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

const turnOn = () =>
  turnOnPush()
    .then((s) => {
      if (s === "on") message.success(`Notifications are on for this ${devicePlace()}`);
      else if (s === "blocked") message.warning("Notifications are blocked in this browser's settings");
    })
    .catch(() => message.error("Couldn't turn notifications on. Please try again."));

const turnOff = () => turnOffPush().then(() => message.info(`Notifications are off for this ${devicePlace()}`));

const BLOCKED_HELP = () =>
  devicePlace() === "computer"
    ? "Blocked in this browser. Click the lock icon next to the address to allow them."
    : `Blocked. Allow them in Settings › Notifications › DBL Connect.`;

/** The profile menu row: notifications on this device, on or off. */
export function NotificationsRow() {
  const state = usePushState();
  const [steps, setSteps] = useState(false);
  if (state === "hidden") return null;
  const place = devicePlace();
  const sub =
    state === "on"
      ? `On for this ${place}`
      : state === "busy"
        ? "One moment…"
        : state === "blocked"
          ? BLOCKED_HELP()
          : state === "install-first"
            ? "Add DBL Connect to your Home Screen first"
            : `Off for this ${place}`;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px", maxWidth: 260 }}>
      <BellIcon size={15} color="#475569" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "0.875rem", color: "rgba(0,0,0,0.88)" }}>Notifications</div>
        <div style={{ fontSize: "0.72rem", color: "#64748B", lineHeight: 1.35 }}>
          {sub}
          {state === "install-first" && (
            <>
              {" · "}
              <a onClick={() => setSteps(true)}>How</a>
            </>
          )}
        </div>
      </div>
      {state !== "install-first" && (
        <Switch
          size="small"
          aria-label="Notifications"
          checked={state === "on"}
          loading={state === "busy"}
          disabled={state === "blocked" || state === "busy"}
          onChange={(on) => (on ? turnOn() : turnOff())}
        />
      )}
      <IphoneSteps open={steps} onClose={() => setSteps(false)} />
    </div>
  );
}

const AppIcon = ({ size = 30 }: { size?: number }) => (
  <img src="/android-chrome-192x192.png" alt="" width={size} height={size} style={{ borderRadius: size * 0.26, flex: `0 0 ${size}px` }} />
);

/** A made-up example of what arrives (demo names only). */
const SampleNote = ({ title, text, delay = 0, dim = false }: { title: string; text: string; delay?: number; dim?: boolean }) => (
  <div className={`np-note${dim ? " np-note-dim" : ""}`} style={{ animationDelay: `${delay}ms` }}>
    <AppIcon />
    <div style={{ minWidth: 0, flex: 1 }}>
      <div className="np-note-top">
        <b>{title}</b>
        <span>now</span>
      </div>
      <div className="np-note-text">{text}</div>
    </div>
  </div>
);

const Bell = ({ size = 40 }: { size?: number }) => (
  <div className="np-bell" style={{ width: size, height: size }}>
    <BellIcon size={Math.round(size * 0.44)} color="#fff" />
  </div>
);

/** Once after signing in: offers notifications (iPhone in Safari: how to get them). */
export function NotificationsPrompt({ narrow }: { narrow: boolean }) {
  const state = usePushState();
  const [closed, setClosed] = useState(promptSnoozed());
  const [steps, setSteps] = useState(false);
  const asking = state === "off" && typeof Notification !== "undefined" && Notification.permission === "default";
  const show = !closed && (asking || state === "install-first");
  const later = () => {
    snoozePrompt();
    setClosed(true);
  };
  const place = devicePlace();
  const install = state === "install-first";
  const title = install ? `Get notifications on your ${place}` : "Turn on notifications";
  const text = install
    ? "Add DBL Connect to your Home Screen, open it from there and turn them on."
    : `New tickets, messages and missed calls on this ${place}, even when DBL Connect is closed.`;
  const go = () => {
    if (install) return setSteps(true);
    setClosed(true);
    turnOn();
  };
  // the user's pick (2026-12-08): computers get the card with a preview, phones the glass pill
  const look = narrow ? "pill" : "card";

  const buttons = (
    <>
      <button type="button" className="np-btn np-primary" onClick={go}>
        {install ? "Show me how" : "Turn on"}
      </button>
      <button type="button" className="np-btn np-ghost" onClick={later}>
        Not now
      </button>
    </>
  );

  return (
    <>
      <IphoneSteps open={steps} onClose={() => setSteps(false)} />
      {show && look === "pill" && (
        // phones: a slim glass pill under the header
        <div className="np-b" role="dialog" aria-label="Turn on notifications">
          <Bell size={40} />
          <div className="np-b-copy">
            <div className="np-b-title">{title}</div>
            <div className="np-b-text">{install ? "Add DBL Connect to your Home Screen first." : `Tickets, messages and missed calls on this ${place}.`}</div>
          </div>
          <div className="np-b-actions">
            <button type="button" className="np-btn np-primary np-small" onClick={go}>
              {install ? "How" : "Turn on"}
            </button>
            <button type="button" className="np-x" aria-label="Not now" onClick={later}>
              ×
            </button>
          </div>
        </div>
      )}
      {show && look === "card" && (
        // computers: a card at the top right with a live preview of two notifications
        <div className="np-c" role="dialog" aria-label="Turn on notifications">
          <div className="np-c-hero">
            <SampleNote title="New ticket #1042" text="Nadia Islam · Printer on the 3rd floor isn't printing" delay={120} />
            <SampleNote title="Tanvir Ahmed" text="Can you check my laptop today?" delay={320} dim />
          </div>
          <div className="np-c-body">
            <div className="np-title np-left">{title}</div>
            <div className="np-text np-left">{text}</div>
            <div className="np-c-actions">{buttons}</div>
          </div>
        </div>
      )}
    </>
  );
}
