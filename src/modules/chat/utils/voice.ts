import { useSyncExternalStore } from "react";
import { apiBaseUrl } from "../../../app/slice/baseQuery";
import { store } from "../../../app/store/store";
import { IChatMessage, IVoiceMeta } from "../types/chatTypes";

/**
 * Recording voice messages (the mic button in the composer). Off for now: recordings would need more
 * storage (the server is ready: new ones go to Cloudflare R2). Voice messages already sent still play.
 * Set to true to turn it on
 * (and in the app: voiceNotesEnabled in Helpdesk_Mobile/lib/chat/voice_recorder.dart).
 */
export const VOICE_NOTES_ENABLED = false;

/* ── recordings: fetched once with the sign-in header, kept as object URLs ── */
const urls = new Map<number, Promise<string>>();

/** My just-sent recording is the server's copy too: no need to download it again. */
export const rememberVoice = (id: number, url: string) => {
  urls.set(id, Promise.resolve(url));
};

const voiceUrl = (m: IChatMessage): Promise<string> => {
  const local = (m.meta as IVoiceMeta | null)?.voice?.local_url;
  if (m.id < 0 && local) return Promise.resolve(local);
  let p = urls.get(m.id);
  if (!p) {
    p = fetch(`${apiBaseUrl}/chat/messages/${m.id}/voice`, {
      headers: { authorization: `${store.getState().userSlice.token || ""}` },
    })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      })
      .then((b) => URL.createObjectURL(b));
    p.catch(() => urls.delete(m.id)); // try again on the next click
    urls.set(m.id, p);
  }
  return p;
};

export const voiceDurationMs = (m: IChatMessage) => (m.meta as IVoiceMeta | null)?.voice?.duration_ms || 0;

/* ── playback: one message at a time, through one audio element ── */
type PlaybackState = {
  id: number | null; // the message playing (or paused part-way)
  playing: boolean;
  loading: boolean;
  position: number; // ms
  duration: number; // ms
  speed: number;
};

let state: PlaybackState = { id: null, playing: false, loading: false, position: 0, duration: 0, speed: 1 };
const listeners = new Set<() => void>();
const set = (patch: Partial<PlaybackState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let audio: HTMLAudioElement | null = null;
let raf = 0;
const tick = () => {
  if (audio && state.id !== null) set({ position: audio.currentTime * 1000 });
  if (state.playing) raf = requestAnimationFrame(tick);
};

const player = () => {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  audio.addEventListener("play", () => {
    set({ playing: true });
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  });
  audio.addEventListener("pause", () => set({ playing: false }));
  audio.addEventListener("durationchange", () => {
    // recordings made in a browser often don't know their length: keep the one the message carries
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) set({ duration: audio.duration * 1000 });
  });
  audio.addEventListener("ended", () => reset());
  return audio;
};

const reset = () => {
  cancelAnimationFrame(raf);
  set({ id: null, playing: false, loading: false, position: 0 });
};

/** How far [m] has played, 0 to 1. */
export const progressOf = (s: PlaybackState, m: IChatMessage) => {
  if (s.id !== m.id) return 0;
  // the length the sender recorded; the player's own only when the message has none
  const total = voiceDurationMs(m) || s.duration;
  return total > 0 ? Math.min(1, Math.max(0, s.position / total)) : 0;
};

/** Play or pause [m]. Resolves false when its recording couldn't be loaded. */
export const toggleVoice = async (m: IChatMessage): Promise<boolean> => {
  const a = player();
  if (state.id === m.id && state.playing) {
    a.pause();
    return true;
  }
  if (state.id === m.id && !state.loading && a.src) {
    await a.play().catch(() => {});
    return true;
  }
  a.pause();
  set({ id: m.id, playing: false, loading: true, position: 0, duration: voiceDurationMs(m) });
  let url: string;
  try {
    url = await voiceUrl(m);
  } catch {
    if (state.id === m.id) reset();
    return false;
  }
  if (state.id !== m.id) return true; // another one was clicked meanwhile
  a.src = url;
  a.playbackRate = state.speed;
  try {
    await a.play();
    a.playbackRate = state.speed;
    set({ loading: false });
    return true;
  } catch {
    reset();
    return false;
  }
};

/** Jump to a point (0 to 1) of the message playing. */
export const seekVoice = (m: IChatMessage, fraction: number) => {
  if (state.id !== m.id || !audio) return;
  const total = (voiceDurationMs(m) || state.duration) / 1000;
  audio.currentTime = Math.min(1, Math.max(0, fraction)) * total;
  set({ position: audio.currentTime * 1000 });
};

/** 1× → 1.5× → 2× → 1× */
export const cycleSpeed = () => {
  const speed = state.speed === 1 ? 1.5 : state.speed === 1.5 ? 2 : 1;
  if (audio) audio.playbackRate = speed;
  set({ speed });
};

/** Stops playback (of [id] only, when given). */
export const stopVoice = (id?: number) => {
  if (id !== undefined && state.id !== id) return;
  audio?.pause();
  reset();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useVoicePlayback = () => useSyncExternalStore(subscribe, () => state);

/* ── recording levels → bars ── */
/** [levels] (0..1) squeezed into [n] bars from 0 to 100 (the loudest moment of each slice). */
export const toBars = (levels: number[], n: number) => {
  if (!levels.length) return [];
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor((i * levels.length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / n));
    let peak = 0;
    for (let j = from; j < to && j < levels.length; j++) peak = Math.max(peak, levels[j]);
    return Math.round(peak * 100);
  });
};
