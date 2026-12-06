import { useCallback, useEffect, useRef, useState } from "react";
import { toBars } from "../utils/voice";

// AAC (plays on every phone) where the browser can make it, else Opus in WebM / Ogg
const MIMES = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
export const MAX_VOICE_MS = 5 * 60 * 1000;

export type Recording = { blob: Blob; mime: string; durationMs: number; waveform: number[] };

type Session = {
  mr: MediaRecorder;
  stream: MediaStream;
  ctx: AudioContext;
  chunks: Blob[];
  started: number;
  levels: number[];
  timer: number;
  mime: string;
};

/** Records a chat voice message with the microphone and samples how loud it is (for the live bars and the waveform). */
export function useVoiceRecorder(onLimit: () => void) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState<number[]>([]); // the latest loudness samples, 0..1
  const session = useRef<Session | null>(null);
  const onLimitRef = useRef(onLimit);
  onLimitRef.current = onLimit;

  const end = (s: Session) => {
    window.clearInterval(s.timer);
    s.stream.getTracks().forEach((t) => t.stop());
    s.ctx.close().catch(() => {});
    session.current = null;
    setRecording(false);
    setElapsed(0);
    setLive([]);
  };

  /** Starts recording. Resolves to a message for the person when it can't. */
  const start = useCallback(async (): Promise<string | null> => {
    if (session.current) return null;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      return "This browser can't record voice messages.";
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const name = (e as DOMException)?.name;
      return name === "NotAllowedError" || name === "SecurityError"
        ? "Allow the microphone for this site to record voice messages."
        : "No microphone was found.";
    }
    const mime = MIMES.find((m) => MediaRecorder.isTypeSupported(m)) || "";
    let mr: MediaRecorder;
    try {
      mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      return "This browser can't record voice messages.";
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);

    const s: Session = { mr, stream, ctx, chunks: [], started: Date.now(), levels: [], timer: 0, mime: mr.mimeType || mime };
    mr.ondataavailable = (e) => {
      if (e.data.size) s.chunks.push(e.data);
    };
    let limitHit = false;
    s.timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const db = 20 * Math.log10(Math.sqrt(sum / buf.length) || 1e-6);
      s.levels.push(Math.min(1, Math.max(0, (db + 50) / 50)));
      setLive(s.levels.slice(-48));
      const ms = Date.now() - s.started;
      setElapsed(ms);
      if (ms >= MAX_VOICE_MS && !limitHit) {
        limitHit = true;
        onLimitRef.current();
      }
    }, 80);
    mr.start(); // one piece at the end: an MP4 made in pieces confuses some phone players about its length
    session.current = s;
    setRecording(true);
    setElapsed(0);
    return null;
  }, []);

  /** Stops and returns the recording (null when nothing was recorded). */
  const stop = useCallback(
    () =>
      new Promise<Recording | null>((resolve) => {
        const s = session.current;
        if (!s) return resolve(null);
        const durationMs = Math.min(Date.now() - s.started, MAX_VOICE_MS);
        const waveform = toBars(s.levels, 40);
        s.mr.onstop = () => {
          const type = (s.mime || s.chunks[0]?.type || "audio/webm").split(";")[0];
          const blob = new Blob(s.chunks, { type });
          resolve(blob.size ? { blob, mime: type, durationMs, waveform } : null);
        };
        try {
          s.mr.stop();
        } catch {
          resolve(null);
        }
        end(s);
      }),
    []
  );

  /** Throws the recording away. */
  const cancel = useCallback(() => {
    const s = session.current;
    if (!s) return;
    s.mr.onstop = null;
    try {
      s.mr.stop();
    } catch {
      /* already stopped */
    }
    end(s);
  }, []);

  // leaving the chat throws an unfinished recording away (and lets go of the microphone)
  useEffect(() => cancel, [cancel]);

  return { recording, elapsed, live, start, stop, cancel };
}
