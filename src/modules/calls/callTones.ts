/* Call sounds, made with the Web Audio API (no audio files). Original tones, written for this app:
   - incoming call: a bright five-note mallet phrase (marimba-like), repeating,
   - calling (outgoing): a calm two-pulse bell,
   - someone joins / leaves a group call, call ended: soft two-note chimes.
   A little room echo makes them warm instead of beepy. Browsers only allow sound after the user has
   clicked something on the page; if they block it, the call still shows on screen. */

type Timbre = "mallet" | "bell";
type Note = { f: number; at: number; len?: number; vol?: number; timbre?: Timbre };
type Voice = { oscs: OscillatorNode[]; env: GainNode };

// note frequencies (Hz)
const G4 = 392.0;
const C5 = 523.25;
const E5 = 659.26;
const G5 = 783.99;
const C6 = 1046.5;
const D6 = 1174.66;
const E6 = 1318.51;
const G6 = 1567.98;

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

const RINGTONE: Note[] = [
  { f: G5, at: 0, vol: 0.3 },
  { f: C6, at: 0.12, vol: 0.3 },
  { f: E6, at: 0.24, vol: 0.3 },
  { f: D6, at: 0.46, vol: 0.3 },
  { f: G6, at: 0.58, len: 1.4, vol: 0.34 },
];
const RINGTONE_EVERY_MS = 2600;

const RINGBACK: Note[] = [
  { f: C5, at: 0, len: 1.3, vol: 0.1, timbre: "bell" },
  { f: G5, at: 0, len: 1.3, vol: 0.06, timbre: "bell" },
  { f: C5, at: 0.6, len: 1.5, vol: 0.1, timbre: "bell" },
  { f: G5, at: 0.6, len: 1.5, vol: 0.06, timbre: "bell" },
];
const RINGBACK_EVERY_MS = 3200;

/* "Calling…" (their phone hasn't rung yet): one quiet low bell, so "Ringing…" is clearly different */
const CALLING: Note[] = [
  { f: G4, at: 0, len: 1.1, vol: 0.07, timbre: "bell" },
  { f: C5, at: 0, len: 1.1, vol: 0.04, timbre: "bell" },
];
const CALLING_EVERY_MS = 3000;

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
  const oscs = PARTIALS[note.timbre ?? "mallet"].map(([ratio, level, ring]) => {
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
  return { oscs, env };
};

/* ── Live playback ── */

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let loop: number | null = null;
const voices = new Set<Voice>();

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

const play = (notes: Note[]) => {
  const ac = live();
  if (!ac || !out) return;
  const t0 = ac.currentTime + 0.02;
  notes.forEach((note) => {
    const voice = playNote(ac, out as AudioNode, note, t0);
    voices.add(voice);
    voice.oscs[0].onended = () => voices.delete(voice);
  });
};

const repeat = (notes: Note[], everyMs: number) => {
  stopTones();
  play(notes);
  loop = window.setInterval(() => play(notes), everyMs);
};

/** Stops the ringing at once (fades the notes already playing in 50 ms). */
export const stopTones = () => {
  if (loop !== null) window.clearInterval(loop);
  loop = null;
  if (!ctx) return;
  const now = ctx.currentTime;
  voices.forEach((voice) => {
    try {
      voice.env.gain.cancelScheduledValues(now);
      voice.env.gain.setValueAtTime(Math.max(0.0001, voice.env.gain.value), now);
      voice.env.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      voice.oscs.forEach((osc) => osc.stop(now + 0.06));
    } catch {
      // already finished
    }
  });
  voices.clear();
};

/** Incoming call. */
export const playRingtone = () => repeat(RINGTONE, RINGTONE_EVERY_MS);

/** Outgoing call, while it rings on the other side. */
export const playRingback = () => repeat(RINGBACK, RINGBACK_EVERY_MS);

/** "Calling…": until their phone or browser actually rings (then playRingback). */
export const playCalling = () => repeat(CALLING, CALLING_EVERY_MS);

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
  const seconds = 17;
  const ac = new OfflineAudioContext(2, sampleRate * seconds, sampleRate);
  const output = buildOutput(ac);
  const schedule = (notes: Note[], at: number) => notes.forEach((note) => playNote(ac, output, note, at));
  [0.2, 0.2 + RINGTONE_EVERY_MS / 1000, 0.2 + (2 * RINGTONE_EVERY_MS) / 1000].forEach((at) => schedule(RINGTONE, at));
  [8.4, 8.4 + RINGBACK_EVERY_MS / 1000].forEach((at) => schedule(RINGBACK, at));
  schedule(JOIN, 14.2);
  schedule(LEAVE, 15.0);
  schedule(END, 15.8);
  return ac.startRendering();
};
