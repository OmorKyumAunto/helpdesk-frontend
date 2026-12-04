import { MutableRefObject, RefObject, useEffect } from "react";

/**
 * Makes the call window's mic button follow your voice: sets --lvl (0..1) on the button from your own
 * microphone stream, which CallOverlay.css turns into a green ring around it. The stream behind the ref
 * can change (switching microphones), so it is re-read now and then. A muted microphone is silent, so the
 * ring rests. Decoration only: any failure just leaves the ring still.
 */
export function useMicLevel(micRef: MutableRefObject<MediaStream | null>, buttonRef: RefObject<HTMLElement>) {
  useEffect(() => {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let ac: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let data = new Uint8Array(256);
    let current = "";
    let level = 0;
    let raf = 0;

    const attach = () => {
      const stream = micRef.current;
      const tracks = stream ? stream.getAudioTracks() : [];
      const id = tracks.map((t) => t.id).join(",");
      if (id === current) return;
      current = id;
      source?.disconnect();
      source = null;
      if (!stream || !tracks.length) return;
      try {
        if (!ac) ac = new AC();
        if (ac.state === "suspended") ac.resume().catch(() => {});
        if (!analyser) {
          analyser = ac.createAnalyser();
          analyser.fftSize = 512;
          data = new Uint8Array(analyser.frequencyBinCount);
        }
        source = ac.createMediaStreamSource(stream);
        source.connect(analyser);
      } catch {
        source = null;
      }
    };

    const tick = () => {
      let now = 0;
      if (analyser && source) {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += Math.abs(data[i] - 128);
        now = Math.min(1, sum / data.length / 14);
      }
      level = level * 0.75 + now * 0.25;
      buttonRef.current?.style.setProperty("--lvl", level < 0.01 ? "0" : level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };

    attach();
    const check = window.setInterval(attach, 700);
    tick();
    return () => {
      window.clearInterval(check);
      cancelAnimationFrame(raf);
      source?.disconnect();
      ac?.close().catch(() => {});
    };
  }, [micRef, buttonRef]);
}
