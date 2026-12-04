import React, { useCallback, useEffect, useState } from "react";
import { Popover, Tooltip } from "antd";
import { Check, Mic, Settings2, Video, Volume2 } from "lucide-react";
import { DeviceChoice, DeviceKind, canPickSpeaker, listDevices } from "./callMedia";

/* The ⚙ button in a call: pick the microphone, camera and speaker, like Meet. Switching happens
   during the call without reconnecting; the choice is remembered for the next calls. */

type Props = {
  current: DeviceChoice;
  onPick: (kind: DeviceKind, deviceId: string) => void;
  /** button look: the round video-window button or the small call-card button */
  variant: "stage" | "card";
  /** the camera list is shown only for video calls */
  showCamera?: boolean;
};

const SECTIONS: { kind: DeviceKind; title: string; icon: React.ReactNode; empty: string }[] = [
  { kind: "audioinput", title: "Microphone", icon: <Mic size={15} />, empty: "No microphone found" },
  { kind: "videoinput", title: "Camera", icon: <Video size={15} />, empty: "No camera found" },
  { kind: "audiooutput", title: "Speaker", icon: <Volume2 size={15} />, empty: "No speaker found" },
];

/** "Microphone (Realtek(R) Audio) (0bda:0299)" -> "Microphone (Realtek(R) Audio)" */
const tidy = (label: string) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();

const DeviceMenu: React.FC<Props> = ({ current, onPick, variant, showCamera = true }) => {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<Record<DeviceKind, MediaDeviceInfo[]>>({ audioinput: [], videoinput: [], audiooutput: [] });

  const refresh = useCallback(() => {
    listDevices()
      .then(setDevices)
      .catch(() => {});
  }, []);

  // load the lists when the menu opens, and follow devices being plugged in or out
  useEffect(() => {
    if (!open) return;
    refresh();
    const md = navigator.mediaDevices;
    md?.addEventListener?.("devicechange", refresh);
    return () => md?.removeEventListener?.("devicechange", refresh);
  }, [open, refresh]);

  const sections = SECTIONS.filter((s) => (s.kind === "videoinput" ? showCamera : s.kind === "audiooutput" ? canPickSpeaker : true));

  const content = (
    <div className="hdcall-devices-body" role="menu" aria-label="Call devices">
      {sections.map((s) => {
        const list = devices[s.kind];
        // "" (nothing chosen yet) means the browser's default device
        const chosen = current[s.kind] || list.find((d) => d.deviceId === "default")?.deviceId || list[0]?.deviceId || "";
        return (
          <section key={s.kind} className="hdcall-devices-section">
            <h4>
              {s.icon} {s.title}
            </h4>
            {list.length === 0 ? (
              <p className="hdcall-devices-empty">{s.empty}</p>
            ) : (
              list.map((d, i) => {
                const on = d.deviceId === chosen;
                return (
                  <button
                    key={d.deviceId}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    className={`hdcall-device${on ? " is-on" : ""}`}
                    onClick={() => {
                      if (!on) onPick(s.kind, d.deviceId);
                    }}
                  >
                    <span className="hdcall-device-check">{on && <Check size={14} strokeWidth={2.6} />}</span>
                    <span className="hdcall-device-name">{tidy(d.label) || `${s.title} ${i + 1}`}</span>
                  </button>
                );
              })
            )}
          </section>
        );
      })}
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="top"
      content={content}
      overlayClassName="hdcall-devices"
      zIndex={2700}
      arrow={false}
      destroyTooltipOnHide
    >
      {variant === "stage" ? (
        // the call window's buttons share one tooltip style (data-tip)
        <button
          type="button"
          className={`vstage-btn${open ? " is-on" : ""}`}
          aria-label="Choose microphone, camera and speaker"
          aria-expanded={open}
          data-tip={open ? undefined : "Devices"}
        >
          <Settings2 size={20} />
        </button>
      ) : (
        <Tooltip title={open ? undefined : "Microphone, camera and speaker"} zIndex={2700}>
          <button type="button" className="callcard-btn is-mute" aria-label="Choose microphone, camera and speaker" aria-expanded={open}>
            <Settings2 size={18} />
          </button>
        </Tooltip>
      )}
    </Popover>
  );
};

export default DeviceMenu;
