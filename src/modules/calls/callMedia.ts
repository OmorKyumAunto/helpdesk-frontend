import { RnnoiseWorkletNode, loadRnnoise } from "@sapphi-red/web-noise-suppressor";
import rnnoiseWorkletUrl from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import rnnoiseWasmUrl from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import rnnoiseSimdWasmUrl from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import { socket } from "../../hooks/socket";

/* Shared by one-to-one and group calls: network helpers, the microphone, and voice-quality tuning. */

export const FALLBACK_ICE: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

/* Voice quality. The browser cleans up the microphone (echo, background noise, level); speech goes
   out as Opus with full-band sound and no silence gaps; and where both browsers support it, each
   packet also carries a copy of the previous one (RED), so a lost packet on Wi-Fi or mobile data
   doesn't turn into a gap or a robotic sound. One-to-one calls send 48 kbps (the browser default is
   32). Group calls send 32 kbps to each person, since everyone sends to everyone. */
export const VOICE_KBPS = 48;
export const GROUP_VOICE_KBPS = 32;

export const fmtClock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

export const getIceServers = () =>
  new Promise<RTCIceServer[]>((resolve) => {
    socket.timeout(4000).emit("call:ice", null, (err: unknown, res?: { ok: boolean; iceServers?: RTCIceServer[] }) => {
      resolve(!err && res?.ok && res.iceServers?.length ? res.iceServers : FALLBACK_ICE);
    });
  });

/* ── The microphone, cleaned up for speech ──
   raw mic (browser echo cancelling + level) → RNNoise (removes fan, AC, keyboard, background
   chatter) → low cut (rumble, desk knocks) → a small presence and air lift (crisper words) →
   leveller with make-up gain (quiet voices come up, loud ones don't blast) → limiter → the call.
   When RNNoise runs, the browser's own noise filter is switched off, so the voice isn't filtered twice
   (that is what makes calls sound muffled). If anything here isn't supported, the plain microphone
   with the browser's filter is used instead. */

let noiseModel: Promise<ArrayBuffer | null> | null = null;

/** RNNoise's model, fetched once on the first call (about 150 KB). */
const loadNoiseModel = () => {
  if (!noiseModel) {
    noiseModel =
      typeof AudioWorkletNode === "undefined"
        ? Promise.resolve(null)
        : loadRnnoise({ url: rnnoiseWasmUrl, simdUrl: rnnoiseSimdWasmUrl }).catch(() => null);
    noiseModel.then((model) => {
      if (!model) noiseModel = null; // try again on the next call
    });
  }
  return noiseModel;
};

const releases = new WeakMap<MediaStream, () => void>();
const micDevices = new WeakMap<MediaStream, string>(); // the microphone a call stream comes from

/* ── Choosing the microphone, camera and speaker ──
   Like Meet: when a computer has several, the person picks one during a call. The choice is
   remembered on this browser and used for the next calls. */

export type DeviceKind = "audioinput" | "videoinput" | "audiooutput";
export type DeviceChoice = Record<DeviceKind, string>;

const PREF_KEY: Record<DeviceKind, string> = { audioinput: "hdcall.mic", videoinput: "hdcall.camera", audiooutput: "hdcall.speaker" };

export const preferredDevice = (kind: DeviceKind) => {
  try {
    return localStorage.getItem(PREF_KEY[kind]) || "";
  } catch {
    return "";
  }
};

export const rememberDevice = (kind: DeviceKind, deviceId: string) => {
  try {
    if (deviceId) localStorage.setItem(PREF_KEY[kind], deviceId);
    else localStorage.removeItem(PREF_KEY[kind]);
  } catch {
    // private mode: the choice lasts for this call only
  }
};

export const preferredDevices = (): DeviceChoice => ({
  audioinput: preferredDevice("audioinput"),
  videoinput: preferredDevice("videoinput"),
  audiooutput: preferredDevice("audiooutput"),
});

/** The microphones, cameras and speakers on this computer (names appear once a call has asked for access). */
export const listDevices = async (): Promise<Record<DeviceKind, MediaDeviceInfo[]>> => {
  const all = navigator.mediaDevices?.enumerateDevices ? await navigator.mediaDevices.enumerateDevices() : [];
  const of = (kind: DeviceKind) => all.filter((d) => d.kind === kind && d.deviceId);
  return { audioinput: of("audioinput"), videoinput: of("videoinput"), audiooutput: of("audiooutput") };
};

/** Browsers that can send sound to a chosen speaker (Chrome, Edge). */
export const canPickSpeaker = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

/** Plays an element's sound through the chosen speaker ("" = the system default). */
export const playThrough = async (el: HTMLMediaElement | null | undefined, deviceId: string) => {
  if (!el || !canPickSpeaker) return;
  try {
    await (el as HTMLMediaElement & { setSinkId: (id: string) => Promise<void> }).setSinkId(deviceId || "");
  } catch {
    // the speaker was unplugged: the default one plays
  }
};

/** The microphone a stream from getMicrophone comes from. */
export const micDeviceOf = (stream: MediaStream | null | undefined) => (stream ? micDevices.get(stream) || "" : "");

/** A device that was chosen before but is gone (unplugged): try again with the default one. */
const isMissingDevice = (e: unknown) => {
  const name = (e as { name?: string })?.name;
  return name === "OverconstrainedError" || name === "NotFoundError" || name === "NotReadableError";
};

/** Stops a microphone from getMicrophone, including its clean-up chain. */
export const releaseMicrophone = (stream: MediaStream | null | undefined) => {
  if (!stream) return;
  stream.getTracks().forEach((t) => t.stop());
  releases.get(stream)?.();
  releases.delete(stream);
};

const enhanceVoice = async (raw: MediaStream, model: ArrayBuffer | null): Promise<MediaStream> => {
  const AC = window.AudioContext;
  if (!AC) return raw;
  const ac = new AC({ sampleRate: 48000, latencyHint: "interactive" });
  let rnnoise: RnnoiseWorkletNode | null = null;
  try {
    await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 1000))]);
    if (ac.state !== "running") throw new Error("audio is not allowed yet"); // would send silence
    const source = ac.createMediaStreamSource(raw);
    if (model) {
      await ac.audioWorklet.addModule(rnnoiseWorkletUrl);
      rnnoise = new RnnoiseWorkletNode(ac, { maxChannels: 1, wasmBinary: model });
    }
    const lowCut = new BiquadFilterNode(ac, { type: "highpass", frequency: 90, Q: 0.7 });
    const presence = new BiquadFilterNode(ac, { type: "peaking", frequency: 3200, Q: 1, gain: 3 });
    const air = new BiquadFilterNode(ac, { type: "highshelf", frequency: 7000, gain: 2 });
    const leveller = new DynamicsCompressorNode(ac, { threshold: -26, knee: 12, ratio: 3.5, attack: 0.004, release: 0.22 });
    const makeUp = new GainNode(ac, { gain: 2 });
    const limiter = new DynamicsCompressorNode(ac, { threshold: -1.5, knee: 0, ratio: 20, attack: 0.001, release: 0.06 });
    const out = ac.createMediaStreamDestination();
    out.channelCount = 1;
    out.channelCountMode = "explicit";
    const chain: AudioNode[] = [source, ...(rnnoise ? [rnnoise] : []), lowCut, presence, air, leveller, makeUp, limiter, out];
    chain.slice(1).forEach((node, i) => chain[i].connect(node));
    out.stream.getAudioTracks().forEach((t) => {
      t.contentHint = "speech";
    });
    releases.set(out.stream, () => {
      raw.getTracks().forEach((t) => t.stop());
      rnnoise?.destroy();
      ac.close().catch(() => {});
    });
    return out.stream;
  } catch (err) {
    rnnoise?.destroy();
    ac.close().catch(() => {});
    throw err;
  }
};

/** The microphone for a call (the chosen one, else the default), cleaned up for speech.
    Stop it with releaseMicrophone. */
export const getMicrophone = async (deviceId: string = preferredDevice("audioinput")): Promise<MediaStream> => {
  const model = await loadNoiseModel();
  const constraints = (id: string): MediaTrackConstraints => ({
    ...(id ? { deviceId: { exact: id } } : {}),
    echoCancellation: true,
    noiseSuppression: !model, // RNNoise does this job better
    autoGainControl: true,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  });
  let raw: MediaStream;
  try {
    raw = await navigator.mediaDevices.getUserMedia({ audio: constraints(deviceId), video: false });
  } catch (e) {
    if (!deviceId || !isMissingDevice(e)) throw e;
    raw = await navigator.mediaDevices.getUserMedia({ audio: constraints(""), video: false });
  }
  const used = raw.getAudioTracks()[0]?.getSettings().deviceId || "";
  raw.getAudioTracks().forEach((t) => {
    t.contentHint = "speech";
  });
  let out = raw;
  try {
    out = await enhanceVoice(raw, model);
  } catch {
    out = raw;
  }
  micDevices.set(out, used);
  return out;
};

/* ── Calls without a microphone ──
   Someone with no microphone (or one the browser blocks, or another app holds) can still take a call:
   they listen, and send silence until a microphone works. The silent track keeps the call's audio
   channel, so a real microphone can replace it later without reconnecting. */
const silentStreams = new WeakSet<MediaStream>();

/** A microphone stand-in that sends silence. Stop it with releaseMicrophone. */
export const silentMicrophone = (): MediaStream => {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const ac = new AC();
  const tone = ac.createOscillator();
  const mute = ac.createGain();
  mute.gain.value = 0;
  const out = ac.createMediaStreamDestination();
  tone.connect(mute).connect(out);
  tone.start();
  silentStreams.add(out.stream);
  releases.set(out.stream, () => {
    tone.stop();
    ac.close().catch(() => {});
  });
  return out.stream;
};

/** The call is using the silent stand-in (no working microphone). */
export const isSilentMicrophone = (stream: MediaStream | null | undefined) => !!stream && silentStreams.has(stream);

/** Why the microphone couldn't be used, said for someone in a call (they can still listen). */
export const micProblemText = (e: unknown) => {
  const name = (e as { name?: string })?.name;
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found. You can listen; plug one in and click the mic to talk.";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "The browser blocked your microphone. You can listen; allow it (the icon next to the address) and click the mic to talk.";
  if (name === "NotReadableError") return "Another app is using your microphone. You can listen; close it and click the mic to talk.";
  return "Your microphone isn't working. You can listen; click the mic to try again.";
};

/** The microphone if it works, otherwise the silent stand-in and the reason (the call goes on either way). */
export const getMicrophoneOrSilence = async (task: () => Promise<MediaStream>): Promise<{ stream: MediaStream; problem: string | null }> => {
  try {
    return { stream: await task(), problem: null };
  } catch (e) {
    return { stream: silentMicrophone(), problem: micProblemText(e) };
  }
};

/** No speaker or headset to hear the call (only where the browser lists them: Chrome and Edge). */
export const noSpeaker = async () => {
  try {
    if (!("setSinkId" in HTMLMediaElement.prototype) || !navigator.mediaDevices?.enumerateDevices) return false;
    const devices = await navigator.mediaDevices.enumerateDevices();
    return !devices.some((d) => d.kind === "audiooutput");
  } catch {
    return false;
  }
};

/** A slightly deeper playout buffer for incoming voice: absorbs Wi-Fi hiccups so words don't break
    up or turn robotic (adds about 50 ms of delay, not noticeable in conversation). */
export const steadyPlayout = (receiver: RTCRtpReceiver) => {
  // property names differ by browser and by TypeScript lib version, so they are set loosely
  const r = receiver as unknown as Record<string, unknown>;
  try {
    if ("jitterBufferTarget" in r) r.jitterBufferTarget = 80;
    else if ("playoutDelayHint" in r) r.playoutDelayHint = 0.08;
  } catch {
    // not supported: the browser's own buffer is used
  }
};

/** Puts loss-protected Opus (RED) first, then plain Opus, wherever the browser offers them. */
export const preferVoiceCodecs = (pc: RTCPeerConnection) => {
  const caps = typeof RTCRtpReceiver !== "undefined" ? RTCRtpReceiver.getCapabilities?.("audio") : null;
  if (!caps) return;
  const rank = (mime: string) => (mime.toLowerCase() === "audio/red" ? 0 : mime.toLowerCase() === "audio/opus" ? 1 : 2);
  const codecs = [...caps.codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType));
  pc.getTransceivers().forEach((t) => {
    if (t.receiver.track.kind !== "audio" || typeof t.setCodecPreferences !== "function") return;
    try {
      t.setCodecPreferences(codecs);
    } catch {
      // keep the browser's own order
    }
  });
};

/** Asks the other side to send clearer Opus: the given bitrate, full band, loss recovery, no silence gaps. */
export const tuneOpus = (desc: RTCSessionDescriptionInit, kbps = VOICE_KBPS): RTCSessionDescriptionInit => {
  const pt = desc.sdp?.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  if (!desc.sdp || !pt) return desc;
  const wanted: Record<string, string> = {
    useinbandfec: "1",
    usedtx: "0",
    stereo: "0",
    maxplaybackrate: "48000",
    maxaveragebitrate: String(kbps * 1000),
  };
  const line = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  const params = new Map<string, string>();
  (desc.sdp.match(line)?.[1] || "").split(";").forEach((p) => {
    const [key, ...value] = p.trim().split("=");
    if (key) params.set(key, value.join("="));
  });
  Object.entries(wanted).forEach(([key, value]) => params.set(key, value));
  const fmtp = `a=fmtp:${pt} ${Array.from(params, ([key, value]) => (value ? `${key}=${value}` : key)).join(";")}`;
  const sdp = line.test(desc.sdp)
    ? desc.sdp.replace(line, fmtp)
    : desc.sdp.replace(new RegExp(`(a=rtpmap:${pt} opus/48000[^\\r\\n]*)`, "i"), `$1\r\n${fmtp}`);
  return { type: desc.type, sdp };
};

/** How a connection's network path is doing. "failed" is looked at first: about 15 seconds after losing the path,
    Chrome and Edge say connectionState "failed" while iceConnectionState stays "disconnected" for good. */
export const pathState = (pc: RTCPeerConnection): "connected" | "lost" | "failed" | "waiting" => {
  const conn = pc.connectionState; // (older browsers have only the ICE state)
  const ice = pc.iceConnectionState;
  if (conn === "failed" || ice === "failed") return "failed";
  if (conn === "connected" || ice === "connected" || ice === "completed") return "connected";
  if (conn === "disconnected" || ice === "disconnected") return "lost";
  return "waiting";
};

/** A lost path is looked for again every 6 seconds, for a minute. Then a 1:1 call says so and ends; a group call
    marks that person "Can't connect", goes on with the others and tries again now and then. */
export const REPAIR_EVERY_MS = 6000;
export const REPAIR_FOR_MS = 60000;
export const REPAIR_SLOW_MS = 20000;
/** Two offers never follow each other closer than this: the second would cross with the first one's answer. */
export const OFFER_GAP_MS = 3000;

/** What a connection attempt saw, for the server log: kinds and counts of network paths, no addresses. */
export const connectionReport = async (pc: RTCPeerConnection) => {
  const local: Record<string, number> = { host: 0, srflx: 0, prflx: 0, relay: 0 };
  const remote: Record<string, number> = { host: 0, srflx: 0, prflx: 0, relay: 0 };
  const pairs: Record<string, number> = { succeeded: 0, failed: 0, other: 0 };
  (await pc.getStats()).forEach((s: { type: string; candidateType?: string; state?: string }) => {
    if (s.type === "local-candidate" && s.candidateType && s.candidateType in local) local[s.candidateType] += 1;
    else if (s.type === "remote-candidate" && s.candidateType && s.candidateType in remote) remote[s.candidateType] += 1;
    else if (s.type === "candidate-pair") pairs[s.state === "succeeded" || s.state === "failed" ? s.state : "other"] += 1;
  });
  return {
    ice: pc.iceConnectionState,
    conn: pc.connectionState,
    gathering: pc.iceGatheringState,
    signaling: pc.signalingState,
    local,
    remote,
    pairs,
    ua: navigator.userAgent.match(/(Edg|OPR|Firefox|Chrome|Safari)\/[\d.]+/)?.[0],
  };
};

/** Measures how loud several audio streams are (0..1), for the speaking rings. One audio context for all. */
export const createLevelMeter = () => {
  const levels = new Map<number, number>();
  const sources = new Map<number, { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer>; node: MediaStreamAudioSourceNode }>();
  let ac: AudioContext | null = null;
  let raf = 0;

  const tick = () => {
    sources.forEach((s, key) => {
      s.analyser.getByteTimeDomainData(s.data);
      let sum = 0;
      for (let i = 0; i < s.data.length; i += 1) sum += Math.abs(s.data[i] - 128);
      const level = Math.min(1, sum / s.data.length / 18);
      levels.set(key, (levels.get(key) || 0) * 0.7 + level * 0.3);
    });
    raf = requestAnimationFrame(tick);
  };

  return {
    levels,
    add(key: number, stream: MediaStream) {
      try {
        if (!ac) {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AC) return;
          ac = new AC();
          tick();
        }
        this.remove(key);
        const node = ac.createMediaStreamSource(stream);
        const analyser = ac.createAnalyser();
        analyser.fftSize = 512;
        node.connect(analyser);
        sources.set(key, { analyser, data: new Uint8Array(analyser.frequencyBinCount), node });
      } catch {
        // the meter is only decoration
      }
    },
    remove(key: number) {
      const s = sources.get(key);
      if (s) s.node.disconnect();
      sources.delete(key);
      levels.delete(key);
    },
    stop() {
      cancelAnimationFrame(raf);
      sources.forEach((s) => s.node.disconnect());
      sources.clear();
      levels.clear();
      ac?.close().catch(() => {});
      ac = null;
    },
  };
};

/* ── Video ──
   Every call carries a video channel from the start (the offering side adds it, the answering side
   adopts it), so turning the camera on later needs no renegotiation: the camera track is simply put
   on the channel. Quality: 1:1 calls send up to 720p30 at ~2.5 Mbps; group calls (everyone sends to
   everyone) send 360p24 at ~0.8 Mbps to each person. The browser lowers both on weak networks. */

const VIDEO_1TO1: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
const VIDEO_GROUP: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 24 } };

/** The camera for a call: the chosen one, else the default (front camera on phones).
    Stop the track when the camera goes off. */
export const getCamera = async (
  group = false,
  facingMode: "user" | "environment" = "user",
  deviceId: string = preferredDevice("videoinput"),
): Promise<MediaStreamTrack> => {
  const quality = group ? VIDEO_GROUP : VIDEO_1TO1;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { ...quality, deviceId: { exact: deviceId } } : { ...quality, facingMode },
      audio: false,
    });
  } catch (e) {
    if (!deviceId || !isMissingDevice(e)) throw e;
    stream = await navigator.mediaDevices.getUserMedia({ video: { ...quality, facingMode }, audio: false });
  }
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error("no camera");
  track.contentHint = "motion";
  return track;
};

/** The audio channel's sender of a connection (for switching microphones without reconnecting). */
export const audioSender = (pc: RTCPeerConnection) =>
  pc.getTransceivers().find((t) => t.receiver.track?.kind === "audio" && t.currentDirection !== "stopped")?.sender || null;

/** The video channel of a connection, if it has one. */
export const videoTransceiver = (pc: RTCPeerConnection) =>
  pc.getTransceivers().find((t) => t.receiver.track?.kind === "video" && t.currentDirection !== "stopped") || null;

/** Offering side: adds the video channel before the offer, tied to the audio's stream so the other
    side (browser or phone) receives one stream with both tracks. */
export const addVideoChannel = (pc: RTCPeerConnection, stream?: MediaStream | null) =>
  videoTransceiver(pc) || pc.addTransceiver("video", { direction: "sendrecv", streams: stream ? [stream] : [] });

/** Answering side, after applying the offer: makes the offered video channel two-way (same stream as the audio). */
export const adoptVideoChannel = (pc: RTCPeerConnection, stream?: MediaStream | null) => {
  const t = videoTransceiver(pc);
  if (t && t.direction !== "sendrecv") t.direction = "sendrecv";
  const sender = t?.sender as (RTCRtpSender & { setStreams?: (...s: MediaStream[]) => void }) | undefined;
  if (sender?.setStreams && stream) {
    try {
      sender.setStreams(stream);
    } catch {
      // older browsers: the other side still gets the track
    }
  }
  return t;
};

/** Caps the outgoing video bitrate and frame rate (only after the connection has negotiated). */
export const tuneVideoSender = async (sender: RTCRtpSender | undefined | null, group = false) => {
  if (!sender || !sender.track) return;
  try {
    const p = sender.getParameters();
    if (!p.encodings || !p.encodings.length) return;
    p.encodings[0].maxBitrate = group ? 800_000 : 2_500_000;
    p.encodings[0].maxFramerate = group ? 24 : 30;
    (p as unknown as { degradationPreference?: string }).degradationPreference = "balanced";
    await sender.setParameters(p);
  } catch {
    // the browser's own limits apply
  }
};

/* ── Screen sharing ──
   The shared screen goes out on the call's video channel in place of the camera (replaceTrack, no
   reconnecting), and the other side is told with call:signal { type: 'media', video, screen }. */

/** Remote control is on over this shared screen: smooth over sharp (up to 30 frames a second and more
    bandwidth), so the pointer and windows follow without lag; off: back to sharp-text sharing. */
export const tuneScreenForControl = async (sender: RTCRtpSender | undefined | null, on: boolean, group = false) => {
  const track = sender?.track;
  if (!sender || !track) return;
  try {
    await track.applyConstraints({ frameRate: on ? { ideal: 30, max: 30 } : { ideal: 15, max: 30 }, width: { max: 1920 }, height: { max: 1080 } });
  } catch {
    // the capture keeps its settings
  }
  if (!on) return tuneScreenSender(sender, group);
  try {
    const p = sender.getParameters();
    if (!p.encodings || !p.encodings.length) return;
    p.encodings[0].maxBitrate = group ? 4_000_000 : 8_000_000;
    p.encodings[0].maxFramerate = 30;
    (p as unknown as { degradationPreference?: string }).degradationPreference = "balanced";
    await sender.setParameters(p);
  } catch {
    // the browser's own limits apply
  }
};

/** The controller's side: the other PC's screen is shown as soon as it arrives (no extra playout buffer);
    off: the browser decides again. */
export const lowLatencyReceiver = (receiver: RTCRtpReceiver | undefined | null, on: boolean) => {
  if (!receiver) return;
  const r = receiver as unknown as Record<string, unknown>;
  try {
    if ("jitterBufferTarget" in r) r.jitterBufferTarget = on ? 0 : null;
    else if ("playoutDelayHint" in r) r.playoutDelayHint = on ? 0 : null;
  } catch {
    // not supported
  }
};

/** Desktop browsers can share a screen; phones' browsers can't. */
export const canShareScreen = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

/** Asks which screen, window or tab to share (the browser's own picker is the permission), and
    returns its video track, tuned to keep text sharp. The messenger's own tab is left out of the list. */
export const getScreen = async (preferEntireScreen = false) => {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    // preferEntireScreen opens the picker on "Entire screen" (remote control needs the whole screen)
    video: { frameRate: { ideal: 15, max: 30 }, width: { max: 1920 }, height: { max: 1080 }, ...(preferEntireScreen ? { displaySurface: "monitor" } : {}) },
    audio: false,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
  } as DisplayMediaStreamOptions);
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error("no screen");
  track.contentHint = "detail";
  return track;
};

/** What to tell the person when sharing didn't start; null when they just closed the picker. */
export const screenShareError = (e: unknown) => {
  const err = e as { name?: string; message?: string };
  if (err?.name === "NotAllowedError" && /system/i.test(err.message || "")) {
    return "Your computer blocked screen sharing. Allow screen recording for this browser in the system settings.";
  }
  if (err?.name === "NotAllowedError" || err?.name === "AbortError") return null;
  return "Couldn't share your screen.";
};

/** A shared screen: sharp text matters more than smooth motion. */
export const tuneScreenSender = async (sender: RTCRtpSender | undefined | null, group = false) => {
  if (!sender || !sender.track) return;
  try {
    const p = sender.getParameters();
    if (!p.encodings || !p.encodings.length) return;
    p.encodings[0].maxBitrate = group ? 1_200_000 : 2_500_000;
    p.encodings[0].maxFramerate = 15;
    (p as unknown as { degradationPreference?: string }).degradationPreference = "maintain-resolution";
    await sender.setParameters(p);
  } catch {
    // the browser's own limits apply
  }
};
