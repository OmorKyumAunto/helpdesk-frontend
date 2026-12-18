/* Call sounds. Original sounds, written or made for this app (the user's picks, 2026-12-18):
   - incoming call: "three rising glassy bells" (softer), every 3 s (sound file made with ElevenLabs; the phone
     app rings with the phone's own ringtone instead, like WhatsApp),
   - calling (outgoing), like Messenger: a soft chime every 3 s while it connects ("Calling…"), then once their
     phone or browser rings ("Ringing…") a soft two-note pluck every 3 s (the same files as the phone app),
   - someone joins / leaves a group call, call ended: soft two-note chimes made with the Web Audio API.
   A little room echo makes the made-in-code chimes warm instead of beepy. Browsers only allow sound after the
   user has clicked something on the page; if they block it, the call still shows on screen. */
import ringUrl from "./sounds/dbl_ring.wav";
import callingUrl from "./sounds/dbl_calling.wav";
import ringbackUrl from "./sounds/dbl_ringback.wav";

type Timbre = "mallet" | "bell";
type Note = { f: number; at: number; len?: number; vol?: number; timbre?: Timbre };
type Voice = { srcs: AudioScheduledSourceNode[]; env: GainNode };

// note frequencies (Hz)
const C5 = 523.25;
const E5 = 659.26;
const G5 = 783.99;

/* [frequency ratio, level, how long it rings relative to the note] */
const PARTIALS: Record<Timbre, Array<[number, number, number]>> = {
  mallet: [
    [1, 1, 1],
    [3.93, 0.26, 0.3], // the wooden "tock" of a marimba bar
    [9.8, 0.05, 0.05], // the mallet's click
  ],
  bell: [
    [1, 1, 1],
    [2.0, 0.3, 0.6],
    [3.01, 0.1, 0.35],
  ],
};

/* Each repeats every 3 s: the pace the user picked them at, and the phone app's. */
const RING = { url: ringUrl, vol: 0.9, everyMs: 3000 };
const CALLING = { url: callingUrl, vol: 1, everyMs: 3000 };
const RINGBACK = { url: ringbackUrl, vol: 1, everyMs: 3000 };

const END: Note[] = [
  { f: E5, at: 0, len: 0.5, vol: 0.16 },
  { f: C5, at: 0.16, len: 0.8, vol: 0.16 },
];
const JOIN: Note[] = [
  { f: C5, at: 0, len: 0.45, vol: 0.13 },
  { f: G5, at: 0.11, len: 0.7, vol: 0.13 },
];
const LEAVE: Note[] = [
  { f: G5, at: 0, len: 0.45, vol: 0.12 },
  { f: C5, at: 0.11, len: 0.7, vol: 0.12 },
];

/* ── Building blocks (work on a live or an offline audio context) ── */

const roomImpulse = (ac: BaseAudioContext, seconds: number) => {
  const length = Math.floor(ac.sampleRate * seconds);
  const buffer = ac.createBuffer(2, length, ac.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
};

/** Where notes go: straight out, plus a soft room echo. */
const buildOutput = (ac: BaseAudioContext) => {
  const input = ac.createGain();
  const room = ac.createConvolver();
  room.buffer = roomImpulse(ac, 1.2);
  const wet = ac.createGain();
  wet.gain.value = 0.18;
  input.connect(ac.destination);
  input.connect(room);
  room.connect(wet);
  wet.connect(ac.destination);
  return input;
};

const playNote = (ac: BaseAudioContext, out: AudioNode, note: Note, t0: number): Voice => {
  const len = note.len ?? 0.9;
  const vol = note.vol ?? 0.13;
  const start = t0 + note.at;
  const env = ac.createGain();
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(vol, start + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, start + len);
  env.connect(out);
  const srcs = PARTIALS[note.timbre ?? "mallet"].map(([ratio, level, ring]) => {
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.value = note.f * ratio;
    const g = ac.createGain();
    g.gain.setValueAtTime(level, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.03, len * ring));
    osc.connect(g);
    g.connect(env);
    osc.start(start);
    osc.stop(start + len + 0.05);
    return osc;
  });
  return { srcs, env };
};

/** A sound file, played once at [vol] (no room echo: the files have their own). */
const playBuffer = (ac: BaseAudioContext, buffer: AudioBuffer, vol: number, at: number): Voice => {
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const env = ac.createGain();
  env.gain.value = vol;
  src.connect(env);
  env.connect(ac.destination);
  src.start(at);
  return { srcs: [src], env };
};

/* The sound files, fetched once (decoding needs an audio context, which browsers only start after a click,
   so the bytes are kept and decoded on first play). */
const fileBytes = new Map<string, Promise<ArrayBuffer | null>>();
const bytesOf = (url: string) => {
  let bytes = fileBytes.get(url);
  if (!bytes) {
    bytes = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    fileBytes.set(url, bytes);
  }
  return bytes;
};
/** decodeAudioData takes the bytes over, so each decode gets its own copy. */
const decode = async (ac: BaseAudioContext, url: string) => {
  const bytes = await bytesOf(url);
  if (!bytes) {
    fileBytes.delete(url); // try the download again next time
    return null;
  }
  return ac.decodeAudioData(bytes.slice(0)).catch(() => null);
};

/** Fetches the sound files ahead of time, so the first ring isn't late. */
export const preloadCallSounds = () => {
  bytesOf(RING.url);
  bytesOf(CALLING.url);
  bytesOf(RINGBACK.url);
};

/* ── Live playback ── */

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let loop: number | null = null;
/** The sound file [loop] repeats. */
let looping: string | null = null;
/** Goes up on every stop, so a sound file that finishes decoding after the stop isn't played. */
let generation = 0;
const voices = new Set<Voice>();
const decoded = new Map<string, Promise<AudioBuffer | null>>();

const live = () => {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    out = buildOutput(ctx);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
};

const track = (voice: Voice) => {
  voices.add(voice);
  voice.srcs[0].onended = () => voices.delete(voice);
};

const play = (notes: Note[]) => {
  const ac = live();
  if (!ac || !out) return;
  const t0 = ac.currentTime + 0.02;
  notes.forEach((note) => track(playNote(ac, out as AudioNode, note, t0)));
};

const playFile = (file: { url: string; vol: number }) => {
  const ac = live();
  if (!ac) return;
  const gen = generation;
  let buffer = decoded.get(file.url);
  if (!buffer) {
    buffer = decode(ac, file.url).then((b) => {
      if (!b) decoded.delete(file.url);
      return b;
    });
    decoded.set(file.url, buffer);
  }
  buffer.then((b) => {
    if (!b || gen !== generation) return;
    track(playBuffer(ac, b, file.vol, ac.currentTime + 0.02));
  });
};

const repeat = (file: { url: string; vol: number; everyMs: number }) => {
  // asked again for the sound already repeating: keep it going instead of starting it over
  if (loop !== null && looping === file.url) return;
  stopTones();
  looping = file.url;
  playFile(file);
  loop = window.setInterval(() => playFile(file), file.everyMs);
};

/** Stops the ringing at once (fades the sounds already playing in 50 ms). */
export const stopTones = () => {
  generation += 1;
  if (loop !== null) window.clearInterval(loop);
  loop = null;
  looping = null;
  if (!ctx) return;
  const now = ctx.currentTime;
  voices.forEach((voice) => {
    try {
      voice.env.gain.cancelScheduledValues(now);
      voice.env.gain.setValueAtTime(Math.max(0.0001, voice.env.gain.value), now);
      voice.env.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      voice.srcs.forEach((src) => src.stop(now + 0.06));
    } catch {
      // already finished
    }
  });
  voices.clear();
};

/** Incoming call. */
export const playRingtone = () => repeat(RING);

/** Outgoing call, once it rings on the other side ("Ringing…"): the soft pluck. */
export const playRingback = () => repeat(RINGBACK);

/** "Calling…": while it connects, until their phone or browser actually rings (then playRingback). */
export const playCalling = () => repeat(CALLING);

/** Someone joined a group call. */
export const playJoinTone = () => play(JOIN);

/** Someone left a group call. */
export const playLeaveTone = () => play(LEAVE);

/** Call ended. */
export const playEndTone = () => {
  stopTones();
  play(END);
};

/** All the tones one after another, rendered offline (for listening to them outside a call). */
export const renderTonePreview = async (sampleRate = 48000) => {
  const seconds = 19;
  const ac = new OfflineAudioContext(2, sampleRate * seconds, sampleRate);
  const output = buildOutput(ac);
  const [ring, calling, ringback] = await Promise.all([decode(ac, RING.url), decode(ac, CALLING.url), decode(ac, RINGBACK.url)]);
  const schedule = (notes: Note[], at: number) => notes.forEach((note) => playNote(ac, output, note, at));
  if (ring) [0.2, 3.2].forEach((at) => playBuffer(ac, ring, RING.vol, at));
  if (calling) [6.4].forEach((at) => playBuffer(ac, calling, CALLING.vol, at));
  if (ringback) [9.4, 12.4].forEach((at) => playBuffer(ac, ringback, RINGBACK.vol, at));
  schedule(JOIN, 15.6);
  schedule(LEAVE, 16.4);
  schedule(END, 17.2);
  return ac.startRendering();
};
