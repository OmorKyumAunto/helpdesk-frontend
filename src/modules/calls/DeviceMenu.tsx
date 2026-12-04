import React, { useCallback, useEffect, useRef, useState } from "react";
import { Popover, Tooltip } from "antd";
import { Mic, Settings2, Video, Volume2 } from "lucide-react";
import { DeviceChoice, DeviceKind, canPickSpeaker, listDevices, playThrough } from "./callMedia";
import { useMicLevel } from "./micLevel";

/* The ⚙ button in a call: pick the microphone, camera and speaker, like Meet. Switching happens
   during the call without reconnecting; the choice is remembered for the next calls. Each device is
   listed once (Windows also reports "Default - …" and "Communications - …" copies), the one Windows
   uses by default is tagged, the microphone shows a live level, and the speaker can play a test sound. */

type Props = {
  current: DeviceChoice;
  onPick: (kind: DeviceKind, deviceId: string) => void;
  /** button look: the round video-window button or the small call-card button */
  variant: "stage" | "card";
  /** the camera list is shown only for video calls */
  showCamera?: boolean;
  /** the call's microphone, for the live level */
  mic?: React.MutableRefObject<MediaStream | null>;
};

const SECTIONS: { kind: DeviceKind; title: string; icon: React.ReactNode; empty: string }[] = [
  { kind: "audioinput", title: "Microphone", icon: <Mic size={15} />, empty: "No microphone found" },
  { kind: "videoinput", title: "Camera", icon: <Video size={15} />, empty: "No camera found" },
  { kind: "audiooutput", title: "Speaker", icon: <Volume2 size={15} />, empty: "No speaker found" },
];

/** "Microphone (Realtek(R) Audio) (0bda:0299)" -> "Microphone (Realtek(R) Audio)" */
const tidy = (label: string) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim();
const VIRTUAL = /^(Default|Communications)\s+-\s+/i;

/** The real devices (without Windows' "Default" and "Communications" copies), which one is the
    default, and how to read a remembered choice (which may be one of those copies). */
const realDevices = (list: MediaDeviceInfo[]) => {
  const real = list.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");
  const same = (copy: MediaDeviceInfo | undefined) =>
    copy ? real.find((d) => tidy(d.label) === tidy(copy.label.replace(VIRTUAL, ""))) || real.find((d) => !!d.groupId && d.groupId === copy.groupId) : undefined;
  const defaultId = same(list.find((d) => d.deviceId === "default"))?.deviceId || real[0]?.deviceId || "";
  const resolve = (id: string) => {
    if (!id || id === "default") return defaultId;
    if (id === "communications") return same(list.find((d) => d.deviceId === "communications"))?.deviceId || defaultId;
    return real.some((d) => d.deviceId === id) ? id : defaultId;
  };
  return { real: real.length ? real : list, defaultId, resolve };
};

/** A live bar under "Microphone": shows the microphone picks you up (only while the menu is open). */
const MicMeter: React.FC<{ mic: React.MutableRefObject<MediaStream | null> }> = ({ mic }) => {
  const bar = useRef<HTMLElement | null>(null);
  useMicLevel(mic, bar);
  return (
    <span className="hdcall-meter" aria-hidden="true">
      <i ref={bar} />
    </span>
  );
};

/** Plays a short two-note chime through a speaker ("" = the system default). */
const testSpeaker = async (sinkId: string) => {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  const ac = new AC();
  const out = ac.createMediaStreamDestination();
  const audio = new Audio();
  audio.srcObject = out.stream;
  await playThrough(audio, sinkId);
  [660, 880].forEach((freq, i) => {
    const tone = ac.createOscillator();
    const gain = ac.createGain();
    tone.type = "sine";
    tone.frequency.value = freq;
    const at = ac.currentTime + 0.05 + i * 0.22;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.36);
    tone.connect(gain).connect(out);
    tone.start(at);
    tone.stop(at + 0.4);
  });
  await audio.play().catch(() => {});
  window.setTimeout(() => {
    audio.pause();
    audio.srcObject = null;
    ac.close().catch(() => {});
  }, 900);
};

const DeviceMenu: React.FC<Props> = ({ current, onPick, variant, showCamera = true, mic }) => {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<Record<DeviceKind, MediaDeviceInfo[]>>({ audioinput: [], videoinput: [], audiooutput: [] });
  const [testing, setTesting] = useState(false);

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
        const { real, defaultId, resolve } = realDevices(devices[s.kind]);
        const chosen = resolve(current[s.kind]);
        return (
          <section key={s.kind} className="hdcall-devices-section">
            <h4>
              <span className="hdcall-devices-icon">{s.icon}</span>
              <span className="hdcall-devices-title">{s.title}</span>
              {s.kind === "audioinput" && mic && real.length > 0 && <MicMeter mic={mic} />}
              {s.kind === "audiooutput" && real.length > 0 && (
                <button
                  type="button"
                  className="hdcall-test"
                  disabled={testing}
                  onClick={() => {
                    setTesting(true);
                    void testSpeaker(chosen).finally(() => window.setTimeout(() => setTesting(false), 900));
                  }}
                >
                  {testing ? "Playing…" : "Test"}
                </button>
              )}
            </h4>
            {real.length === 0 ? (
              <p className="hdcall-devices-empty">{s.empty}</p>
            ) : (
              real.map((d, i) => {
                const on = d.deviceId === chosen;
                const name = tidy(d.label.replace(VIRTUAL, "")) || `${s.title} ${i + 1}`;
                return (
                  <button
                    key={d.deviceId}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    className={`hdcall-device${on ? " is-on" : ""}`}
                    title={name}
                    onClick={() => {
                      if (!on) onPick(s.kind, d.deviceId);
                    }}
                  >
                    <span className="hdcall-device-dot" aria-hidden="true" />
                    <span className="hdcall-device-name">{name}</span>
                    {d.deviceId === defaultId && real.length > 1 && <span className="hdcall-device-tag">Default</span>}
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
