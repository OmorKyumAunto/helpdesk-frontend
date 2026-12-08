import { useState } from "react";
import { Modal, QRCode } from "antd";

/* iPhone has no App Store build of DBL Connect: iPhone users add this website to the Home Screen
   from Safari, and it then opens full screen like an app (see index.html and site.webmanifest). */

export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.dblgroup.dbl_helpdesk";

/** Where the computer's QR code sends a phone: public/get-app.html, a plain page that works whether or
    not that phone is signed in (the login page sends signed-in visitors straight to the dashboard).
    Android goes on to Google Play; iPhone gets the Add to Home Screen steps. */
export const getAppUrl = () => `${window.location.origin}/get-app.html`;

export const isIOS = () =>
  /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  // iPadOS asks for the desktop site and calls itself a Mac
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export const isAndroid = () => /Android/i.test(navigator.userAgent);

/** Already opened from the Home Screen (the installed app): no store buttons needed. */
export const isInstalledApp = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia?.("(display-mode: standalone)").matches;

const ShareIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#0A84FF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 3v12" />
    <path d="M7.5 7.5 12 3l4.5 4.5" />
    <path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2" />
  </svg>
);

const AddIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#1f2937" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
    <path d="M12 8v8M8 12h8" />
  </svg>
);

const PhoneIcon = ({ size = 20, color = "#fff" }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <rect x="6" y="2.5" width="12" height="19" rx="3" />
    <path d="M10.5 18.5h3" />
  </svg>
);

const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <div style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0" }}>
    <div
      style={{
        flex: "0 0 26px",
        height: 26,
        borderRadius: 13,
        background: "#EFF6FF",
        color: "#2563EB",
        fontWeight: 700,
        fontSize: 13,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {n}
    </div>
    <div style={{ fontSize: 14.5, lineHeight: 1.5, color: "#1f2937", paddingTop: 2 }}>{children}</div>
  </div>
);

export const IphoneSteps = ({ open, onClose }: { open: boolean; onClose: () => void }) => (
  <Modal open={open} onCancel={onClose} footer={null} centered width={380} title="Install DBL Connect on iPhone">
    <Step n={1}>
      Open <b>{window.location.host || "this page"}</b> in <b>Safari</b>.
    </Step>
    <Step n={2}>
      Tap the <b>Share</b> button{" "}
      <span style={{ verticalAlign: "-3px" }}>
        <ShareIcon />
      </span>{" "}
      at the bottom of the screen (at the top on an iPad). If you don't see it, tap <b>⋯</b> first.
    </Step>
    <Step n={3}>
      Tap <b>Add to Home Screen</b>{" "}
      <span style={{ verticalAlign: "-3px" }}>
        <AddIcon />
      </span>
      , then <b>Add</b>.
    </Step>
    <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 10, background: "#F8FAFC", color: "#475569", fontSize: 13, lineHeight: 1.5 }}>
      DBL Connect then appears on your Home Screen. Open it from there and sign in.
    </div>
  </Modal>
);

/** A badge the same height as the Google Play one: "Install on / iPhone". */
export const IphoneBadge = ({ onClick, height = 35, block = false }: { onClick: () => void; height?: number; block?: boolean }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label="Install on iPhone"
    style={{
      height,
      width: block ? "100%" : undefined,
      justifyContent: "center",
      boxSizing: "border-box",
      padding: "0 12px 0 9px",
      borderRadius: 6,
      border: "1px solid #a6a6a6",
      background: "#000",
      color: "#fff",
      display: "inline-flex",
      alignItems: "center",
      gap: 7,
      cursor: "pointer",
      transition: "transform 0.3s ease",
    }}
    onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.05)")}
    onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
  >
    <PhoneIcon size={height * 0.6} />
    <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: 1.05 }}>
      <span style={{ fontSize: height * 0.24, letterSpacing: 0.3 }}>INSTALL ON</span>
      <span style={{ fontSize: height * 0.43, fontWeight: 600 }}>iPhone</span>
    </span>
  </button>
);

/** On an iPhone (not yet installed): a small card at the bottom with the two taps; it can be closed. */
export const IphoneTip = ({ onMore }: { onMore: () => void }) => {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div
      role="note"
      style={{
        position: "fixed",
        left: 12,
        right: 12,
        bottom: 14,
        zIndex: 20,
        background: "#fff",
        borderRadius: 16,
        boxShadow: "0 10px 30px rgba(15, 23, 42, 0.18)",
        padding: "12px 14px",
        display: "flex",
        gap: 12,
        alignItems: "center",
      }}
    >
      <img src="/apple-touch-icon.png" alt="" width={40} height={40} style={{ borderRadius: 10, border: "1px solid #e5e7eb" }} />
      <div style={{ flex: 1, fontSize: 13, lineHeight: 1.4, color: "#1f2937" }}>
        <b>Install DBL Connect</b>
        <br />
        Tap{" "}
        <span style={{ verticalAlign: "-3px" }}>
          <ShareIcon size={16} />
        </span>{" "}
        (or <b>⋯</b> then Share), then <b>Add to Home Screen</b>.{" "}
        <a onClick={onMore} style={{ color: "#3B82F6" }}>
          How
        </a>
      </div>
      <button type="button" aria-label="Close" onClick={() => setHidden(true)} style={{ border: "none", background: "none", fontSize: 18, color: "#94a3b8", cursor: "pointer", padding: 4 }}>
        ×
      </button>
    </div>
  );
};

const QrImage = ({ size }: { size: number }) => (
  <QRCode value={getAppUrl()} size={size} bordered={false} errorLevel="H" icon="/apple-touch-icon.png" iconSize={Math.round(size * 0.24)} type="svg" style={{ padding: 0 }} />
);

const BADGE_H = 36;
const BADGE_GAP = 8;

/** On a computer: a short centred line, then the QR code for a phone with both badges stacked beside
    it. The code's frame is exactly as tall as the two badges, and the two badges are the same width. */
export const QrRow = ({ playBadge, onIphone }: { playBadge: (height: number) => React.ReactNode; onIphone: () => void }) => {
  const box = BADGE_H * 2 + BADGE_GAP;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      <span style={{ fontSize: 12.5, lineHeight: "16px", color: "#64748B" }}>Get the app: scan with your phone or tap a badge</span>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div
          style={{
            width: box,
            height: box,
            boxSizing: "border-box",
            padding: 4,
            borderRadius: 8,
            border: "1px solid #E2E8F0",
            background: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <QrImage size={box - 10} />
        </div>
        <div style={{ display: "grid", gridAutoRows: BADGE_H, rowGap: BADGE_GAP, justifyItems: "center" }}>
          {playBadge(BADGE_H)}
          <IphoneBadge onClick={onIphone} height={BADGE_H} block />
        </div>
      </div>
    </div>
  );
};
