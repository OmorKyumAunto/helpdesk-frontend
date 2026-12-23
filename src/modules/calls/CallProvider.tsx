import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { message } from "antd";
import { callNote, clearCallNote } from "./callNote";
import { Maximize2, MessageSquare, Mic, MicOff, Minimize2, Minus, MonitorOff, MonitorUp, Phone, UserPlus, Video, VideoOff } from "lucide-react";
import SignalBars from "./SignalBars";
import { Quality, useConnectionQuality } from "./callQuality";
import InCallChat, { useCallChatUnread } from "./InCallChat";
import { openChatPanel } from "../chat/utils/openChat";
import HangUpIcon from "./HangUpIcon";
import DeviceMenu from "./DeviceMenu";
import DraggableStage from "./DraggableStage";
import CardViewButtons from "./CardViewButtons";
import { CallView, useAutoWindow } from "./useCallView";
import { usePillDrag } from "./usePillDrag";
import { useMicLevel } from "./micLevel";
import { RemoteChip, RemoteConsent, RemoteControl, RemoteFiles, RemoteSurface, RequestControlButton, ScreenInfo, remoteChipNote, useRemoteControl } from "./RemoteControl";
import ShareChip from "./ShareChip";
import { socket } from "../../hooks/socket";
import { CALL_PICKUP_EVENT, type PickupDetail } from "./pickup";
import { pushDeviceId } from "../webpush/webPush";
import ChatAvatar from "../chat/components/ChatAvatar";
import { playCalling, playEndTone, playRingback, playRingtone, preloadCallSounds, stopTones } from "./callTones";
import {
  DeviceChoice,
  DeviceKind,
  OFFER_GAP_MS,
  REPAIR_EVERY_MS,
  REPAIR_FOR_MS,
  addVideoChannel,
  adoptVideoChannel,
  audioSender,
  canShareScreen,
  connectionReport,
  fmtClock,
  getCamera,
  getIceServers,
  getMicrophone,
  getMicrophoneOrSilence,
  getScreen,
  isSilentMicrophone,
  micDeviceOf,
  micProblemText,
  noSpeaker,
  pathState,
  playThrough,
  preferVoiceCodecs,
  preferredDevices,
  releaseMicrophone,
  rememberDevice,
  screenShareError,
  steadyPlayout,
  tuneOpus,
  tuneScreenSender,
  tuneScreenForControl,
  lowLatencyReceiver,
  tuneVideoSender,
  videoTransceiver,
} from "./callMedia";
import { GroupCallProvider } from "./GroupCallProvider";
import AddPeopleModal from "./AddPeopleModal";
import { CALL_UPGRADED_EVENT, CallUpgradedDetail } from "./callUpgrade";
import "./CallOverlay.css";

/* One-to-one voice and video calls (WebRTC), ported from Amar Kotha. The audio and video go directly
   between the two devices; the server (Backend/api/v1/socket/calls.js) rings the other person (their
   browser tabs and their Android phone) and passes the connection details. Mounted once by
   ChatProviders, so an incoming call rings on any page. Group calls live in GroupCallProvider, inside.

   Every call has a video channel from the start, so either person can turn the camera on at any time
   (a voice call becomes a video call without reconnecting). Camera on/off is told to the other side
   with call:signal { type: 'media', video, screen }. Sharing a screen sends it on the same channel in
   place of the camera (the camera comes back when sharing stops). */

type Phase = "idle" | "outgoing" | "incoming" | "connecting" | "active" | "ended";
type Media = "audio" | "video";
type Peer = { id: number; name: string };

type CallState = {
  phase: Phase;
  callId: string | null;
  peer: Peer | null;
  conversationId: number | null;
  media: Media; // how the call was started
  startedAt: number | null;
  muted: boolean;
  camera: boolean; // my camera is on
  remoteCamera: boolean; // theirs is on
  screen: boolean; // I'm sharing my screen
  remoteScreen: boolean; // they're sharing theirs
  expanded: boolean; // video full screen
  view: CallView; // how the live call is shown
  notice: string | null;
  reconnecting: boolean;
};

type CallApi = {
  state: CallState;
  startCall: (options: { conversationId: number; peerName: string; media?: Media }) => void;
  accept: () => void;
  decline: () => void;
  hangUp: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  toggleExpanded: () => void;
  /** start or stop sharing my screen */
  toggleScreen: () => void;
  /** minimise the call to a small pill, show the full pill, or open the big window */
  setView: (view: CallView) => void;
  /** the microphone, camera and speaker in use (or chosen for the next call) */
  devices: DeviceChoice;
  pickDevice: (kind: DeviceKind, deviceId: string) => void;
  /** the microphone in use (the device menu shows its level) */
  micRef: React.MutableRefObject<MediaStream | null>;
  /** choose people to add: the call carries on as a group call */
  openAddPeople: () => void;
  /** how good the connection is (null until the first reading) */
  quality: Quality | null;
  /** the chat panel on the call window, and new messages in the call's chat not seen yet */
  chatOpen: boolean;
  toggleChat: () => void;
  chatUnread: number;
};

const GROUP_CALL_MAX = 8;

const IDLE: CallState = {
  phase: "idle",
  callId: null,
  peer: null,
  conversationId: null,
  media: "audio",
  startedAt: null,
  muted: false,
  camera: false,
  remoteCamera: false,
  screen: false,
  remoteScreen: false,
  expanded: false,
  view: "pill",
  notice: null,
  reconnecting: false,
};

const ENDED_TEXT: Record<string, string> = {
  declined: "Call declined",
  no_answer: "No answer",
  unreachable: "Couldn't reach them. Their phone may be off or offline.",
  missed: "Missed call",
  cancelled: "Missed call",
  hangup: "Call ended",
  disconnected: "Call dropped",
  failed: "Couldn't connect. The network may be blocking calls.", // it never connected
  lost: "Connection lost", // it ran, and its network path didn't come back
};

const CallContext = createContext<CallApi | null>(null);

/** The call controls, or null outside the signed-in app. */
export const useCall = () => useContext(CallContext);

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<CallState>(IDLE);
  const stateRef = useRef(state);
  stateRef.current = state;
  // for a tapped call notification (see the pick-up effect below)
  const incomingRef = useRef<((p: { call_id: string; conversation_id: number; media?: Media; caller: Peer }) => void) | null>(null);
  const pillPos = useRef({ x: 0, y: 0 }); // where the call pill was dragged (kept while it changes size)

  const callIdRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null); // microphone
  const cameraRef = useRef<MediaStreamTrack | null>(null);
  const screenRef = useRef<MediaStreamTrack | null>(null); // my shared screen, sent instead of the camera
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const remoteRef = useRef<MediaStream>(new MediaStream());
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<DeviceChoice>(preferredDevices);
  const [addingPeople, setAddingPeople] = useState(false);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const remoteAudio = useRef<HTMLAudioElement | null>(null);
  const levelRef = useRef(0); // remote voice level 0..1, drives the speaking ring
  const meterStop = useRef<(() => void) | null>(null);
  const endTimer = useRef<number | null>(null);
  const titleRef = useRef<{ original: string; timer: number } | null>(null);
  const attemptRef = useRef(0); // bumps on every cleanup, so late replies from a finished call are ignored
  const roleRef = useRef<"caller" | "callee" | null>(null);
  const watchRef = useRef<number[]>([]); // "still connecting" retry and give-up timers
  const recoveringRef = useRef(0); // since when a failed connection has been looking for new network paths (0: it isn't)
  const offeredRef = useRef(0); // when my last offer went out (see OFFER_GAP_MS)
  // The server has confirmed this device is in the call (invite or accept answered). Until then a
  // reconnect must not "resume" it: for a call being answered the server would say it has ended.
  const joinedRef = useRef(false);

  const signal = (data: unknown) => {
    if (callIdRef.current) socket.emit("call:signal", { call_id: callIdRef.current, data });
  };
  /** what goes out on the video channel: my shared screen, else my camera, else nothing */
  const outgoingVideo = () => screenRef.current || cameraRef.current;
  const tellCamera = () => signal({ type: "media", video: !!outgoingVideo(), screen: !!screenRef.current });

  const stopTitle = () => {
    if (!titleRef.current) return;
    window.clearInterval(titleRef.current.timer);
    document.title = titleRef.current.original;
    titleRef.current = null;
  };

  const flashTitle = (text: string) => {
    stopTitle();
    const original = document.title;
    let on = false;
    const timer = window.setInterval(() => {
      on = !on;
      document.title = on ? text : original;
    }, 1000);
    titleRef.current = { original, timer };
  };

  const stopCamera = () => {
    cameraRef.current?.stop();
    cameraRef.current = null;
    setPreviewStream(null);
  };

  /** Stops sound, microphone, camera and connection; keeps the card for a moment with a note, then hides it. */
  const cleanup = useCallback((notice: string | null, withTone = true) => {
    attemptRef.current += 1;
    watchRef.current.forEach((t) => window.clearTimeout(t));
    watchRef.current = [];
    roleRef.current = null;
    stopTones();
    stopTitle();
    meterStop.current?.();
    meterStop.current = null;
    levelRef.current = 0;
    pcRef.current?.getSenders().forEach((s) => s.track?.stop());
    pcRef.current?.close();
    pcRef.current = null;
    releaseMicrophone(localRef.current);
    localRef.current = null;
    stopCamera();
    if (screenRef.current) {
      screenRef.current.onended = null;
      screenRef.current.stop();
      screenRef.current = null;
    }
    setScreenStream(null);
    remoteRef.current = new MediaStream();
    setRemoteStream(null);
    pendingIce.current = [];
    callIdRef.current = null;
    joinedRef.current = false;
    if (remoteAudio.current) remoteAudio.current.srcObject = null;
    if (endTimer.current) window.clearTimeout(endTimer.current);
    if (notice) {
      if (withTone) playEndTone();
      setState((s) => ({ ...s, phase: "ended", notice, reconnecting: false, expanded: false, remoteCamera: false, camera: false, screen: false, remoteScreen: false }));
      endTimer.current = window.setTimeout(() => setState(IDLE), 2400);
    } else {
      setState(IDLE);
    }
    // the helpers only touch refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Measures how loud the other person is, for the ring around their avatar. */
  const startMeter = (stream: MediaStream) => {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const source = ac.createMediaStreamSource(stream);
      const analyser = ac.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let raf = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += Math.abs(data[i] - 128);
        const level = Math.min(1, sum / data.length / 18);
        levelRef.current = levelRef.current * 0.7 + level * 0.3;
        raf = requestAnimationFrame(tick);
      };
      tick();
      meterStop.current = () => {
        cancelAnimationFrame(raf);
        ac.close().catch(() => {});
      };
    } catch {
      // the meter is only decoration
    }
  };

  const createPeer = async (iceServers: RTCIceServer[], stream: MediaStream, role: "caller" | "callee") => {
    // one network path for voice and video (fewer candidates and relay slots, connects faster)
    const pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" });
    pc.onicecandidate = (e) => {
      if (e.candidate) signal({ type: "ice", candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const remote = remoteRef.current;
      if (!remote.getTracks().includes(e.track)) remote.addTrack(e.track);
      if (e.track.kind === "audio") {
        steadyPlayout(e.receiver);
        if (remoteAudio.current) {
          remoteAudio.current.srcObject = remote;
          remoteAudio.current.play().catch(() => {});
        }
        if (!meterStop.current) startMeter(new MediaStream([e.track]));
      }
      setRemoteStream(remote);
    };
    const onState = () => {
      const path = pathState(pc);
      if (path === "connected") {
        if (recoveringRef.current) void reportDiag(`path-back ${Math.round((Date.now() - recoveringRef.current) / 1000)}s`);
        clearWatch();
        const first = stateRef.current.phase === "connecting";
        setState((s) => (s.phase === "connecting" ? { ...s, phase: "active", startedAt: Date.now(), reconnecting: false, notice: null } : { ...s, reconnecting: false }));
        if (first) tellCamera();
        void tuneVideoSender(videoTransceiver(pc)?.sender);
      } else if (path === "lost") {
        setState((s) => ({ ...s, reconnecting: true }));
      } else if (path === "failed") {
        if (pcRef.current === pc) recover(pc);
      }
    };
    pc.onconnectionstatechange = onState;
    pc.oniceconnectionstatechange = onState;
    stream.getAudioTracks().forEach((track) => pc.addTrack(track, stream));
    if (role === "caller") {
      const video = addVideoChannel(pc, stream);
      const out = outgoingVideo();
      if (out) await video.sender.replaceTrack(out);
    }
    pcRef.current = pc;
    return pc;
  };

  const flushIce = async () => {
    const pc = pcRef.current;
    if (!pc) return;
    const queued = pendingIce.current;
    pendingIce.current = [];
    for (const c of queued) {
      await pc.addIceCandidate(c).catch(() => {});
    }
  };

  /* ── Connecting: retry once, then end clearly instead of "Connecting…" forever ── */

  const clearWatch = () => {
    watchRef.current.forEach((t) => window.clearTimeout(t));
    watchRef.current = [];
    recoveringRef.current = 0;
  };

  /**
   * The connection failed. Often that is only a network change on one side (a phone moving between
   * Wi-Fi and mobile data, a weak signal for a moment), so look for new network paths again and again for a
   * while instead of hanging up at once. Only the caller can offer new paths: as the caller this restarts ICE;
   * as the callee it tells the server it is back (call:resume) and the caller restarts on call:peer-resumed.
   */
  const recover = (pc: RTCPeerConnection) => {
    if (recoveringRef.current) return;
    const since = Date.now();
    recoveringRef.current = since;
    const attempt = attemptRef.current;
    setState((s) => ({ ...s, reconnecting: true }));
    void reportDiag("path-lost");
    const look = () => {
      if (attempt !== attemptRef.current || pcRef.current !== pc || recoveringRef.current !== since) return;
      if (Date.now() - since >= REPAIR_FOR_MS) return void giveUp("failed");
      // (without the server nothing gets across; the call goes on from there when it's back, see onConnect)
      if (socket.connected) {
        if (roleRef.current === "caller") void restartIce();
        else if (callIdRef.current) socket.emit("call:resume", { call_id: callIdRef.current });
      }
      watchRef.current.push(window.setTimeout(look, REPAIR_EVERY_MS));
    };
    look();
  };

  /** Tells the server what the attempt saw (kinds and counts of network paths, no addresses), for its log. */
  const reportDiag = async (reason: string) => {
    const pc = pcRef.current;
    const callId = callIdRef.current;
    if (!pc || !callId) return;
    try {
      socket.emit("call:diag", { call_id: callId, reason, role: roleRef.current, ...(await connectionReport(pc)) });
    } catch {
      // diagnostics are best effort
    }
  };

  const giveUp = async (reason: string) => {
    const attempt = attemptRef.current;
    await reportDiag(reason);
    if (attempt !== attemptRef.current) return;
    const s = stateRef.current;
    const ran = s.phase === "active"; // (a call that ran stays in the chat with its time, not as "Couldn't connect")
    if (callIdRef.current) socket.emit("call:end", { call_id: callIdRef.current, reason: ran ? "lost" : "failed" });
    cleanup(ran && s.startedAt ? `${ENDED_TEXT.lost} · ${fmtClock(Date.now() - s.startedAt)}` : ENDED_TEXT.failed);
  };

  /** The network path is still gone (what the server says about their connection doesn't change that). */
  const stillLost = () => {
    const path = pcRef.current && pathState(pcRef.current);
    return path === "lost" || path === "failed";
  };

  /** New network paths on the same call (the caller offers again; the other side answers as usual). */
  const restartIce = async () => {
    const pc = pcRef.current;
    if (!pc || roleRef.current !== "caller") return;
    const wait = offeredRef.current + OFFER_GAP_MS - Date.now();
    if (wait > 0) {
      // one is on its way already; if nobody answers it, the next goes out then
      watchRef.current.push(window.setTimeout(() => pcRef.current === pc && pc.signalingState === "have-local-offer" && void restartIce(), wait + 50));
      return;
    }
    // "have-local-offer": an earlier offer got no answer (it was sent while the server connection was
    // down and the server dropped it), so offer again rather than wait for it forever
    if (pc.signalingState !== "stable" && pc.signalingState !== "have-local-offer") return;
    offeredRef.current = Date.now();
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(tuneOpus(offer));
      signal({ type: "offer", sdp: pc.localDescription });
    } catch {
      // the give-up timer still ends the call
    }
  };

  const watchConnecting = () => {
    clearWatch();
    const attempt = attemptRef.current;
    const stillConnecting = () => attempt === attemptRef.current && stateRef.current.phase === "connecting";
    watchRef.current.push(
      window.setTimeout(() => {
        if (!stillConnecting()) return;
        setState((s) => ({ ...s, notice: "Still connecting…" }));
        void restartIce();
      }, 12000),
      window.setTimeout(() => {
        if (stillConnecting()) void giveUp("timeout");
      }, 26000),
    );
  };

  /** The first call asks for the microphone (and camera); if that takes a moment, say so instead of looking stuck. */
  const withPermissionHint = async <T,>(task: () => Promise<T>, video: boolean) => {
    const hint = window.setTimeout(
      () => setState((s) => ({ ...s, notice: video ? "Allow the camera and microphone to continue" : "Allow the microphone in your browser to continue" })),
      1500,
    );
    try {
      return await task();
    } finally {
      window.clearTimeout(hint);
    }
  };

  /** Turns the camera on (or keeps going without it if it's blocked). */
  const startCamera = async () => {
    try {
      const track = await getCamera(false);
      cameraRef.current = track;
      setPreviewStream(new MediaStream([track]));
      setDevices((d) => ({ ...d, videoinput: track.getSettings().deviceId || d.videoinput }));
      track.onended = () => {
        if (cameraRef.current === track) void toggleCamera(); // unplugged / taken by another app
      };
      return true;
    } catch {
      setState((s) => ({ ...s, notice: "Camera unavailable. Continuing with voice." }));
      return false;
    }
  };

  /* ── Actions ── */

  const startCall: CallApi["startCall"] = async ({ conversationId, peerName, media = "audio" }) => {
    if (stateRef.current.phase !== "idle" && stateRef.current.phase !== "ended") return;
    if (endTimer.current) window.clearTimeout(endTimer.current);
    setState({ ...IDLE, phase: "outgoing", media, view: media === "video" ? "window" : "pill", peer: { id: 0, name: peerName }, conversationId, notice: "Starting…" });
    const attempt = attemptRef.current;
    // no microphone (or a blocked one) doesn't stop the call: they listen until a microphone works
    const { stream, problem } = await getMicrophoneOrSilence(() => withPermissionHint(getMicrophone, media === "video"));
    if (attempt !== attemptRef.current) {
      releaseMicrophone(stream); // cancelled while the browser asked for the microphone
      return;
    }
    localRef.current = stream;
    setDevices((d) => ({ ...d, audioinput: micDeviceOf(stream) || d.audioinput }));
    noticeMicAndSpeaker(stream, problem);
    if (media === "video" && (await startCamera())) setState((s) => ({ ...s, camera: true }));
    if (attempt !== attemptRef.current) return stopCamera();
    setState((s) => ({ ...s, notice: "Starting…" }));
    socket.timeout(8000).emit(
      "call:invite",
      { conversation_id: conversationId, media },
      (err: unknown, res?: { ok: boolean; call_id?: string; callee?: Peer; message?: string }) => {
        if (attempt !== attemptRef.current) {
          // hung up before the server answered: end the call it just started
          if (res?.ok && res.call_id) socket.emit("call:end", { call_id: res.call_id });
          return;
        }
        if (err || !res?.ok || !res.call_id) {
          cleanup(res?.message || "Could not start the call.", false);
          return;
        }
        callIdRef.current = res.call_id;
        joinedRef.current = true;
        setState((s) => ({ ...s, callId: res.call_id!, peer: res.callee || s.peer, notice: null }));
        playCalling(); // "Calling…" until their device rings ("call:ringing")
      },
    );
  };

  const accept = async () => {
    const s = stateRef.current;
    if (s.phase !== "incoming" || !s.callId) return;
    stopTones();
    stopTitle();
    setState((prev) => ({ ...prev, phase: "connecting", notice: null }));
    const attempt = attemptRef.current;
    // no microphone (or a blocked one) doesn't stop them answering: they listen until a microphone works
    const { stream, problem } = await getMicrophoneOrSilence(() => withPermissionHint(getMicrophone, s.media === "video"));
    if (attempt === attemptRef.current) noticeMicAndSpeaker(stream, problem);
    try {
      if (s.media === "video" && (await startCamera())) setState((prev) => ({ ...prev, camera: true }));
      setState((prev) => ({ ...prev, notice: null }));
      const iceServers = await getIceServers();
      if (attempt !== attemptRef.current) {
        releaseMicrophone(stream); // the caller gave up meanwhile
        stopCamera();
        return;
      }
      localRef.current = stream;
      setDevices((d) => ({ ...d, audioinput: micDeviceOf(stream) || d.audioinput }));
      roleRef.current = "callee";
      await createPeer(iceServers, stream, "callee"); // ready before the caller's offer can arrive
      socket.timeout(8000).emit("call:accept", { call_id: s.callId }, (err: unknown, res?: { ok: boolean; message?: string }) => {
        if (attempt !== attemptRef.current) return;
        if (err || !res?.ok) cleanup(res?.message || "This call is no longer available.", false);
        else {
          joinedRef.current = true;
          watchConnecting();
        }
      });
    } catch {
      if (attempt !== attemptRef.current) return;
      socket.emit("call:end", { call_id: s.callId });
      cleanup("Couldn't start the call on this device.");
    }
  };

  const decline = () => {
    const s = stateRef.current;
    if (s.phase !== "incoming" || !s.callId) return;
    socket.emit("call:decline", { call_id: s.callId });
    cleanup("Call declined");
  };

  const hangUp = () => {
    const s = stateRef.current;
    if (s.phase === "incoming") return decline();
    if (callIdRef.current) socket.emit("call:end", { call_id: callIdRef.current });
    cleanup(s.phase === "active" ? `Call ended · ${fmtClock(Date.now() - (s.startedAt || Date.now()))}` : "Call cancelled");
  };

  /** Listening without a microphone: the mic shows muted and a note says why. No speaker: a note too. */
  const noticeMicAndSpeaker = (stream: MediaStream, problem: string | null) => {
    if (problem && isSilentMicrophone(stream)) {
      stream.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      setState((st) => ({ ...st, muted: true }));
      callNote("Microphone", problem);
    }
    void noSpeaker().then((none) => none && callNote("Speaker", "No speaker found. Plug in a speaker or headset to hear the call."));
  };

  /** No working microphone yet: try it again and swap it in (no reconnecting), then unmute. */
  const retryMicrophone = async () => {
    const old = localRef.current;
    if (!old) return;
    try {
      const next = await getMicrophone();
      if (localRef.current !== old) {
        releaseMicrophone(next); // the call ended meanwhile
        return;
      }
      const track = next.getAudioTracks()[0];
      const sender = pcRef.current ? audioSender(pcRef.current) : null;
      if (sender && track) await sender.replaceTrack(track);
      localRef.current = next;
      releaseMicrophone(old);
      setDevices((d) => ({ ...d, audioinput: micDeviceOf(next) || d.audioinput }));
      setState((st) => ({ ...st, muted: false }));
      clearCallNote("Microphone");
    } catch (e) {
      callNote("Microphone", micProblemText(e));
    }
  };

  const toggleMute = () => {
    const stream = localRef.current;
    if (!stream) return;
    if (isSilentMicrophone(stream) && stateRef.current.muted) return void retryMicrophone();
    const muted = !stateRef.current.muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    setState((s) => ({ ...s, muted }));
  };

  async function toggleCamera() {
    const pc = pcRef.current;
    const sender = pc ? videoTransceiver(pc)?.sender : null;
    if (cameraRef.current) {
      stopCamera();
      if (!screenRef.current) await sender?.replaceTrack(null).catch(() => {}); // a shared screen keeps going
      setState((s) => ({ ...s, camera: false }));
      tellCamera();
      return;
    }
    if (!(await startCamera())) return;
    if (sender && cameraRef.current && !screenRef.current) {
      await sender.replaceTrack(cameraRef.current).catch(() => {});
      void tuneVideoSender(sender);
    }
    setState((s) => ({ ...s, camera: true, notice: s.notice === "Camera unavailable. Continuing with voice." ? null : s.notice }));
    tellCamera();
  }

  const toggleExpanded = () => setState((s) => ({ ...s, expanded: !s.expanded }));

  /** Stops sharing: the camera (if it's on) goes back on the video channel. */
  const stopScreen = async () => {
    const track = screenRef.current;
    if (!track) return;
    screenRef.current = null;
    track.onended = null;
    track.stop();
    setScreenStream(null);
    const sender = pcRef.current ? videoTransceiver(pcRef.current)?.sender : null;
    if (sender) {
      await sender.replaceTrack(cameraRef.current || null).catch(() => {});
      if (cameraRef.current) void tuneVideoSender(sender);
    }
    setState((s) => ({ ...s, screen: false }));
    tellCamera();
  };

  /** Shares a screen, window or tab (the browser asks which), or stops sharing. */
  const toggleScreen = () => (screenRef.current ? stopScreen() : shareScreen(false));

  /** Shares the entire screen (what remote control needs), replacing a shared window or tab. */
  const shareEntireScreen = async () => {
    if (screenRef.current) await stopScreen();
    await shareScreen(true);
  };

  /** What I'm sharing: the entire screen ("monitor"), a window or a tab, and its size. */
  const screenInfo = (): ScreenInfo => {
    const track = screenRef.current;
    if (!track) return null;
    const st = track.getSettings() as MediaTrackSettings & { displaySurface?: string };
    return { surface: st.displaySurface, width: st.width, height: st.height };
  };

  const shareScreen = async (preferEntireScreen: boolean) => {
    if (stateRef.current.phase !== "active" || !canShareScreen() || screenRef.current) return;
    const attempt = attemptRef.current;
    let track: MediaStreamTrack;
    try {
      track = await getScreen(preferEntireScreen);
    } catch (e) {
      const text = screenShareError(e);
      if (text) message.error(text);
      return;
    }
    const pc = pcRef.current;
    if (attempt !== attemptRef.current || !pc || screenRef.current) {
      track.stop(); // the call ended (or sharing started) while the picker was open
      return;
    }
    screenRef.current = track;
    setScreenStream(new MediaStream([track]));
    // the browser's own "Stop sharing" button
    track.onended = () => {
      if (screenRef.current === track) void stopScreen();
    };
    const sender = videoTransceiver(pc)?.sender;
    if (sender) {
      await sender.replaceTrack(track).catch(() => {});
      void tuneScreenSender(sender);
    }
    setState((s) => ({ ...s, screen: true }));
    tellCamera();
  };

  const live = state.phase === "outgoing" || state.phase === "connecting" || state.phase === "active";
  const keepChosenView = useAutoWindow(live, state.camera || state.remoteCamera, state.view, state.media === "audio", (view) =>
    setState((s) => ({ ...s, view })),
  );
  const rc = useRemoteControl(state.callId, state.phase === "active");
  // the ring and the calling chime are sound files: fetch them now, so the first ring isn't late
  useEffect(() => preloadCallSounds(), []);
  // controlling someone's PC: the call window opens full screen for precise pointing
  useEffect(() => {
    if (rc.role === "controller" && rc.state === "live") setState((s) => ({ ...s, view: "window", expanded: true }));
  }, [rc.role, rc.state]);
  // the controlled person stopped sharing their screen: control stops too
  useEffect(() => {
    if (rc.role === "target" && (rc.state === "starting" || rc.state === "live") && !state.screen) rc.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.screen, rc.role, rc.state]);

  // control mode: while my PC is controlled, my shared screen goes smooth (30 frames a second, more
  // bandwidth); while I control, their screen is shown without an extra playout buffer. Both go back
  // when control ends, so ordinary screen sharing stays sharp and light.
  const tunedSender = useRef<RTCRtpSender | null>(null);
  const tunedReceivers = useRef<RTCRtpReceiver[]>([]);
  useEffect(() => {
    const sending = rc.role === "target" && rc.state === "live" && state.screen;
    const watching = rc.role === "controller" && rc.state === "live";
    const sender = sending ? (pcRef.current ? videoTransceiver(pcRef.current)?.sender || null : null) : null;
    if (sender && sender !== tunedSender.current) void tuneScreenForControl(sender, true, false);
    if (tunedSender.current && tunedSender.current !== sender) {
      if (state.screen) void tuneScreenForControl(tunedSender.current, false, false); // still sharing: back to sharp text
      tunedSender.current = null;
    }
    if (sender) tunedSender.current = sender;
    const receivers = watching ? (pcRef.current?.getReceivers().filter((r) => r.track?.kind === "video") ?? []) : [];
    receivers.forEach((r) => lowLatencyReceiver(r, true));
    tunedReceivers.current.filter((r) => !receivers.includes(r)).forEach((r) => lowLatencyReceiver(r, false));
    tunedReceivers.current = receivers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rc.role, rc.state, rc.controllerId, rc.targetId, state.screen]);

  const setView = (view: CallView) => {
    keepChosenView();
    setState((s) => ({ ...s, view, expanded: view === "window" ? s.expanded : false }));
  };

  /** Switches the microphone, camera or speaker during the call (no reconnecting: the new track
      replaces the old one on the same channel), and remembers it for the next calls. */
  const pickDevice = async (kind: DeviceKind, deviceId: string) => {
    rememberDevice(kind, deviceId);
    setDevices((d) => ({ ...d, [kind]: deviceId }));
    if (kind === "audiooutput") {
      await playThrough(remoteAudio.current, deviceId);
      return;
    }
    if (kind === "audioinput") {
      const old = localRef.current;
      if (!old) return; // used for the next call
      try {
        const next = await getMicrophone(deviceId);
        if (localRef.current !== old) {
          releaseMicrophone(next); // the call ended meanwhile
          return;
        }
        const track = next.getAudioTracks()[0];
        if (track) track.enabled = !stateRef.current.muted;
        const sender = pcRef.current ? audioSender(pcRef.current) : null;
        if (sender && track) await sender.replaceTrack(track);
        localRef.current = next;
        releaseMicrophone(old);
        setDevices((d) => ({ ...d, audioinput: micDeviceOf(next) || deviceId }));
      } catch {
        message.error("Couldn't use that microphone.");
      }
      return;
    }
    const old = cameraRef.current;
    if (!old) return; // used the next time the camera goes on
    try {
      const track = await getCamera(false, "user", deviceId);
      if (cameraRef.current !== old) {
        track.stop(); // the camera went off meanwhile
        return;
      }
      cameraRef.current = track;
      track.onended = () => {
        if (cameraRef.current === track) void toggleCamera();
      };
      setPreviewStream(new MediaStream([track]));
      const sender = pcRef.current ? videoTransceiver(pcRef.current)?.sender : null;
      if (sender && !screenRef.current) {
        await sender.replaceTrack(track).catch(() => {});
        void tuneVideoSender(sender);
      }
      old.onended = null;
      old.stop();
      setDevices((d) => ({ ...d, videoinput: track.getSettings().deviceId || deviceId }));
    } catch {
      message.error("Couldn't use that camera.");
    }
  };

  // the other person's voice plays through the chosen speaker
  useEffect(() => {
    void playThrough(remoteAudio.current, preferredDevices().audiooutput);
  }, []);

  /* ── Server events ── */

  useEffect(() => {
    const onIncoming = (p: { call_id: string; conversation_id: number; media?: Media; caller: Peer }) => {
      const phase = stateRef.current.phase;
      if (phase !== "idle" && phase !== "ended") return;
      if (endTimer.current) window.clearTimeout(endTimer.current);
      callIdRef.current = p.call_id;
      setState({ ...IDLE, phase: "incoming", callId: p.call_id, peer: p.caller, conversationId: p.conversation_id, media: p.media === "video" ? "video" : "audio", view: p.media === "video" ? "window" : "pill" });
      playRingtone();
      flashTitle(`📞 ${p.caller.name} is calling…`);
      // the caller sees "Ringing…"; on screen here: the server sends this browser no notification
      socket.emit("call:ringing", { call_id: p.call_id, device_id: pushDeviceId(), on_screen: document.visibilityState === "visible" });
    };
    incomingRef.current = onIncoming;

    // their phone or browser is ringing now
    const onRinging = (p: { call_id: string }) => {
      if (p.call_id !== callIdRef.current || stateRef.current.phase !== "outgoing") return;
      setState((s) => ({ ...s, notice: "Ringing…" }));
      playRingback();
    };

    const onAccepted = async (p: { call_id: string }) => {
      if (p.call_id !== callIdRef.current || !localRef.current) return;
      const attempt = attemptRef.current;
      stopTones();
      setState((s) => ({ ...s, phase: "connecting", notice: null }));
      roleRef.current = "caller";
      try {
        const iceServers = await getIceServers();
        if (attempt !== attemptRef.current || !localRef.current) return; // hung up meanwhile
        const pc = await createPeer(iceServers, localRef.current, "caller");
        offeredRef.current = Date.now();
        preferVoiceCodecs(pc);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(tuneOpus(offer));
        signal({ type: "offer", sdp: pc.localDescription });
        watchConnecting();
      } catch {
        // without this both sides used to wait in "Connecting…" forever
        if (attempt !== attemptRef.current) return;
        socket.emit("call:end", { call_id: p.call_id });
        cleanup("Couldn't connect the call.");
      }
    };

    const onSignal = async (p: { call_id: string; data: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; video?: boolean; screen?: boolean } }) => {
      if (p.call_id !== callIdRef.current) return;
      const { data } = p;
      if (data.type === "media") {
        setState((s) => ({ ...s, remoteCamera: !!data.video, remoteScreen: !!data.video && !!data.screen }));
        return;
      }
      const pc = pcRef.current;
      if (!pc) return;
      try {
        if (data.type === "offer" && data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          const video = adoptVideoChannel(pc, localRef.current);
          const out = outgoingVideo();
          if (video && out && video.sender.track !== out) await video.sender.replaceTrack(out);
          await flushIce();
          preferVoiceCodecs(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(tuneOpus(answer));
          signal({ type: "answer", sdp: pc.localDescription });
        } else if (data.type === "answer" && data.sdp) {
          if (pc.signalingState !== "have-local-offer") return; // late: the offer it belongs to is settled
          await pc.setRemoteDescription(data.sdp);
          await flushIce();
        } else if (data.type === "ice" && data.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
          else pendingIce.current.push(data.candidate);
        }
      } catch {
        // in a running call this was one try for a new network path: the next one follows (see recover)
        if (p.call_id !== callIdRef.current || stateRef.current.phase === "active") return;
        socket.emit("call:end", { call_id: p.call_id });
        cleanup("Couldn't connect the call.");
      }
    };

    const onEnded = (p: { call_id: string; reason: string }) => {
      if (p.call_id !== callIdRef.current) return;
      const s = stateRef.current;
      const base = ENDED_TEXT[p.reason === "failed" && s.phase === "active" ? "lost" : p.reason] || "Call ended";
      cleanup(s.phase === "active" && s.startedAt ? `${base} · ${fmtClock(Date.now() - s.startedAt)}` : base);
    };

    const onHandled = (p: { call_id: string }) => {
      if (p.call_id === callIdRef.current && stateRef.current.phase === "incoming") cleanup(null);
    };

    // people were added: this call carries on as a group call (call:ended follows, for older versions)
    const onUpgraded = (p: { call_id: string; group_call_id: string; conversation_id: number; media: Media; group_name: string }) => {
      if (p.call_id !== callIdRef.current) return;
      const s = stateRef.current;
      setAddingPeople(false);
      cleanup(null, false);
      const detail: CallUpgradedDetail = {
        callId: p.group_call_id,
        conversationId: p.conversation_id,
        title: p.group_name,
        media: p.media,
        muted: s.muted,
        camera: s.camera,
        since: s.startedAt,
      };
      window.dispatchEvent(new CustomEvent(CALL_UPGRADED_EVENT, { detail }));
    };

    // The media keeps flowing when only the live connection drops, so the call waits for it to come
    // back (the server holds the call for 20 seconds) instead of ending at once.
    const onDisconnect = () => {
      if (!callIdRef.current) return;
      if (stateRef.current.phase === "incoming") return cleanup(null); // still rings on other devices
      setState((s) => ({ ...s, reconnecting: true }));
    };

    const onConnect = () => {
      const callId = callIdRef.current;
      if (!callId || !joinedRef.current || stateRef.current.phase === "incoming") return;
      const attempt = attemptRef.current;
      socket.timeout(8000).emit("call:resume", { call_id: callId }, (err: unknown, res?: { ok: boolean }) => {
        if (attempt !== attemptRef.current) return;
        if (err || !res?.ok) return cleanup("Call dropped");
        setState((s) => ({ ...s, reconnecting: stillLost() }));
        void restartIce(); // new network paths in case this device changed networks
        tellCamera();
      });
    };

    const onPeerReconnecting = (p: { call_id: string }) => {
      if (p.call_id === callIdRef.current) setState((s) => ({ ...s, reconnecting: true }));
    };

    const onPeerResumed = (p: { call_id: string }) => {
      if (p.call_id !== callIdRef.current) return;
      setState((s) => ({ ...s, reconnecting: stillLost() }));
      void restartIce(); // only the caller offers again; the other side answers as usual
      tellCamera();
    };

    socket.on("call:incoming", onIncoming);
    socket.on("call:ringing", onRinging);
    socket.on("call:accepted", onAccepted);
    socket.on("call:signal", onSignal);
    socket.on("call:ended", onEnded);
    socket.on("call:handled", onHandled);
    socket.on("call:upgraded", onUpgraded);
    socket.on("call:peer-reconnecting", onPeerReconnecting);
    socket.on("call:peer-resumed", onPeerResumed);
    socket.on("disconnect", onDisconnect);
    socket.on("connect", onConnect);
    return () => {
      socket.off("call:incoming", onIncoming);
      socket.off("call:ringing", onRinging);
      socket.off("call:accepted", onAccepted);
      socket.off("call:signal", onSignal);
      socket.off("call:ended", onEnded);
      socket.off("call:handled", onHandled);
      socket.off("call:upgraded", onUpgraded);
      socket.off("call:peer-reconnecting", onPeerReconnecting);
      socket.off("call:peer-resumed", onPeerResumed);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", onConnect);
    };
    // handlers read live values through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A tapped "… is calling you" notification (pickup.ts): this browser wasn't open when the call came,
  // so it asks the server, then shows the answer screen like a live call:incoming (or answers it).
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  useEffect(() => {
    const onPickup = (e: Event) => {
      const { callId, answer } = (e as CustomEvent<PickupDetail>).detail || {};
      if (!callId || callId.startsWith("g-")) return;
      const ask = () =>
        socket
          .timeout(8000)
          .emit(
            "call:status",
            { call_id: callId },
            (err: unknown, res?: { ok: boolean; state?: string; role?: string; peer?: Peer; conversation_id?: number; media?: Media }) => {
              if (err) return;
              const mine = stateRef.current.callId === callId;
              if (!res?.ok || res.state !== "ringing" || res.role !== "callee" || !res.peer) {
                if (!mine) message.info("That call has ended.");
                return;
              }
              if (!mine) incomingRef.current?.({ call_id: callId, conversation_id: Number(res.conversation_id), media: res.media, caller: res.peer });
              if (answer) window.setTimeout(() => void acceptRef.current(), 300); // once the answer screen is up
            },
          );
      if (socket.connected) ask();
      else socket.once("connect", ask);
    };
    window.addEventListener(CALL_PICKUP_EVENT, onPickup);
    return () => window.removeEventListener(CALL_PICKUP_EVENT, onPickup);
  }, []);

  // hang up if the page is closed mid-call
  useEffect(() => {
    const onUnload = () => {
      if (callIdRef.current) socket.emit("call:end", { call_id: callIdRef.current });
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      onUnload();
      cleanup(null, false);
    };
  }, [cleanup]);

  /** Asks the server to add [ids]: resolves to a message for the person when it can't. */
  const addPeople = (ids: number[]) =>
    new Promise<string | null>((resolve) => {
      const callId = callIdRef.current;
      if (!callId || stateRef.current.phase !== "active") return resolve("This call has ended.");
      socket.timeout(12000).emit("call:add", { call_id: callId, user_ids: ids }, (err: unknown, res?: { ok: boolean; message?: string }) => {
        if (err) return resolve("Couldn't add people. Check your connection and try again.");
        resolve(res?.ok ? null : res?.message || "Couldn't add people to the call.");
      });
    });

  const [chatOpen, setChatOpen] = useState(false);
  // the picker and the chat panel close when the call ends
  useEffect(() => {
    if (state.phase !== "active") {
      setAddingPeople(false);
      setChatOpen(false);
    }
  }, [state.phase]);

  const quality = useConnectionQuality(() => pcRef.current, state.phase === "active");
  const chatUnread = useCallChatUnread(state.conversationId, state.phase === "active", chatOpen && live && state.view === "window");

  const api = useMemo<CallApi>(
    () => ({
      state,
      startCall,
      accept,
      decline,
      hangUp,
      toggleMute,
      toggleCamera,
      toggleExpanded,
      toggleScreen,
      setView,
      devices,
      pickDevice,
      micRef: localRef,
      openAddPeople: () => setAddingPeople(true),
      quality,
      chatOpen,
      toggleChat: () => setChatOpen((v) => !v),
      chatUnread,
    }),
    // the actions read live values through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, devices, quality, chatOpen, chatUnread],
  );

  // ringing and "call ended" always use the pill
  const view: CallView = live ? state.view : "pill";

  return (
    <CallContext.Provider value={api}>
      <GroupCallProvider>{children}</GroupCallProvider>
      <audio ref={remoteAudio} autoPlay playsInline />
      {createPortal(
        view === "window" ? (
          <VideoStage api={api} remote={remoteStream} preview={previewStream} screen={screenStream} levelRef={levelRef} rc={rc} mic={localRef} />
        ) : (
          <CallCard api={api} levelRef={levelRef} mini={view === "mini"} pos={pillPos} />
        ),
        document.body,
      )}
      <RemoteConsent rc={rc} screen={screenInfo} sharing={state.screen} shareEntireScreen={() => void shareEntireScreen()} />
      <RemoteChip rc={rc} />
      <RemoteFiles rc={rc} />
      <AddPeopleModal
        open={addingPeople}
        exclude={state.peer ? [state.peer.id] : []}
        room={GROUP_CALL_MAX - 2}
        onClose={() => setAddingPeople(false)}
        onAdd={addPeople}
      />
    </CallContext.Provider>
  );
};

/* ───────── The floating call card (voice, ringing, ended), or the small pill when minimised ───────── */

const CallCard: React.FC<{
  api: CallApi;
  levelRef: React.MutableRefObject<number>;
  mini: boolean;
  pos: React.MutableRefObject<{ x: number; y: number }>;
}> = ({ api, levelRef, mini, pos }) => {
  const drag = usePillDrag(pos);
  const { state } = api;
  const [now, setNow] = useState(Date.now());
  const ringRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (state.phase !== "active") return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [state.phase]);

  // the ring around the avatar grows with the other person's voice
  useEffect(() => {
    if (state.phase !== "active") return;
    let raf = 0;
    const tick = () => {
      if (ringRef.current) ringRef.current.style.transform = `scale(${1 + levelRef.current * 0.35})`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [state.phase, levelRef]);

  const visible = state.phase !== "idle";
  const ringing = state.phase === "incoming" || state.phase === "outgoing";
  const video = state.media === "video";
  const status =
    state.phase === "incoming"
      ? video
        ? "Incoming video call"
        : "Incoming voice call"
      : state.phase === "outgoing"
        ? state.notice || "Calling…"
        : state.phase === "connecting"
          ? state.notice || "Connecting…"
          : state.phase === "active"
            ? state.reconnecting
              ? "Reconnecting…"
              : fmtClock(now - (state.startedAt || now))
            : state.notice || "Call ended";

  // a new call starts at the top centre again
  const { reset } = drag;
  useEffect(() => {
    if (!visible) reset();
  }, [visible, reset]);

  return (
    <div className="callcard-dock">
      {/* a plain element, moved by usePillDrag: a motion transform here makes the pill's size animation jump
          under the page zoom (see usePillDrag.ts) */}
      <div ref={drag.ref} className={`callcard-drag${drag.dragging ? " is-dragging" : ""}`} onPointerDown={drag.onPointerDown}>
      <AnimatePresence>
        {visible && (
          <motion.div
            layout
            className={`callcard is-${state.phase}${mini ? " is-mini" : ""}`}
            role="dialog"
            aria-live="polite"
            aria-label={`${video ? "Video" : "Voice"} call with ${state.peer?.name || "user"}`}
            initial={{ opacity: 0, y: -36, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -28, scale: 0.94, transition: { duration: 0.2 } }}
            transition={{ type: "spring", stiffness: 340, damping: 26 }}
          >
            {mini ? (
              <>
                <button
                  type="button"
                  className="callcard-restore"
                  onClick={() => api.setView("pill")}
                  aria-label={`Show call with ${state.peer?.name || "user"}`}
                  title="Show call"
                >
                  <span className="callcard-av">
                    {ringing && (
                      <>
                        <i className="callcard-pulse" />
                        <i className="callcard-pulse is-late" />
                      </>
                    )}
                    {state.phase === "active" && <span ref={ringRef} className="callcard-level" />}
                    <ChatAvatar name={state.peer?.name} userId={state.peer?.id || null} size={32} />
                  </span>
                  <span className={`callcard-status${state.phase === "active" && !state.reconnecting ? " is-live" : ""}`}>{status}</span>
                  {state.phase === "active" && <SignalBars level={api.quality} />}
                  {api.chatUnread > 0 && <span className="callcard-mini-unread" aria-label={`${api.chatUnread} new messages`}>{api.chatUnread}</span>}
                  {state.screen && <MonitorUp size={14} className="callcard-mini-share" aria-label="Sharing your screen" />}
                  {state.muted && <MicOff size={14} className="callcard-mini-muted" aria-label="Muted" />}
                </button>
                <button type="button" className="callcard-btn is-decline" onClick={api.hangUp} aria-label="Hang up">
                  <HangUpIcon />
                </button>
              </>
            ) : (
            <>
            <div className="callcard-who">
              <span className="callcard-av">
                {ringing && (
                  <>
                    <i className="callcard-pulse" />
                    <i className="callcard-pulse is-late" />
                  </>
                )}
                {state.phase === "active" && <span ref={ringRef} className="callcard-level" />}
                <ChatAvatar name={state.peer?.name} userId={state.peer?.id || null} size={44} />
              </span>
              <div className="callcard-text">
                <div className="callcard-name">{state.peer?.name || "Call"}</div>
                <div className="callcard-statusline">
                  <div className={`callcard-status${state.phase === "active" && !state.reconnecting ? " is-live" : ""}`}>
                    {state.screen && state.phase === "active" && !state.reconnecting ? `Sharing screen · ${status}` : status}
                  </div>
                  {state.phase === "active" && <SignalBars level={api.quality} />}
                </div>
              </div>
            </div>

            {state.phase !== "ended" && (
              <div className="callcard-actions">
                {state.phase === "incoming" ? (
                  <>
                    <button type="button" className="callcard-btn is-decline" onClick={api.decline} aria-label="Decline">
                      <HangUpIcon />
                    </button>
                    <button type="button" className="callcard-btn is-accept" onClick={api.accept} aria-label="Accept">
                      {video ? <Video size={20} /> : <Phone size={20} />}
                    </button>
                  </>
                ) : (
                  <>
                    <CardViewButtons onMinimize={() => api.setView("mini")} onExpand={() => api.setView("window")} />
                    <button
                      type="button"
                      className={`callcard-btn is-mute${state.camera ? " is-on" : ""}`}
                      onClick={api.toggleCamera}
                      disabled={state.phase === "outgoing" && !state.callId}
                      aria-label={state.camera ? "Turn camera off" : "Turn camera on"}
                      aria-pressed={state.camera}
                    >
                      {state.camera ? <Video size={19} /> : <VideoOff size={19} />}
                    </button>
                    {canShareScreen() && (
                      <button
                        type="button"
                        className={`callcard-btn is-mute${state.screen ? " is-sharing" : ""}`}
                        onClick={api.toggleScreen}
                        disabled={state.phase !== "active"}
                        aria-label={state.screen ? "Stop sharing screen" : "Share screen"}
                        aria-pressed={state.screen}
                        title={state.screen ? "Stop sharing" : "Share screen"}
                      >
                        {state.screen ? <MonitorOff size={19} /> : <MonitorUp size={19} />}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`callcard-btn is-mute${state.muted ? " is-on" : ""}`}
                      onClick={api.toggleMute}
                      disabled={state.phase === "outgoing" && !state.callId}
                      aria-label={state.muted ? "Unmute" : "Mute"}
                      aria-pressed={state.muted}
                    >
                      {state.muted ? <MicOff size={19} /> : <Mic size={19} />}
                    </button>
                    {state.phase === "active" && (
                      <button type="button" className="callcard-btn is-mute" onClick={api.openAddPeople} aria-label="Add people" title="Add people">
                        <UserPlus size={19} />
                      </button>
                    )}
                    {state.phase === "active" && state.conversationId && (
                      <button
                        type="button"
                        className="callcard-btn is-mute"
                        onClick={() => state.conversationId && openChatPanel(state.conversationId)}
                        aria-label={api.chatUnread ? `Chat, ${api.chatUnread} new` : "Chat"}
                        title="Chat"
                      >
                        <MessageSquare size={19} />
                        {api.chatUnread > 0 && <span className="callcard-badge">{api.chatUnread > 9 ? "9+" : api.chatUnread}</span>}
                      </button>
                    )}
                    <DeviceMenu current={api.devices} onPick={api.pickDevice} variant="card" mic={api.micRef} />
                    <button type="button" className="callcard-btn is-decline" onClick={api.hangUp} aria-label="Hang up">
                      <HangUpIcon />
                    </button>
                  </>
                )}
              </div>
            )}
            </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
};

/* ───────── Video: their picture large, mine small, round controls ───────── */

const VideoEl: React.FC<{ stream: MediaStream | null; className: string; mirror?: boolean }> = ({ stream, className, mirror }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) el.play().catch(() => {});
  }, [stream]);
  // audio plays through the call's <audio>; the picture is always muted
  return <video ref={ref} className={`${className}${mirror ? " is-mirror" : ""}`} autoPlay playsInline muted />;
};

const VideoStage: React.FC<{
  api: CallApi;
  remote: MediaStream | null;
  preview: MediaStream | null;
  screen: MediaStream | null;
  levelRef: React.MutableRefObject<number>;
  rc: RemoteControl;
  mic: React.MutableRefObject<MediaStream | null>;
}> = ({ api, remote, preview, screen, levelRef, rc, mic }) => {
  const { state } = api;
  const micBtn = useRef<HTMLButtonElement | null>(null);
  useMicLevel(mic, micBtn);
  const [now, setNow] = useState(Date.now());
  const ringRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  // the ring around their face follows their voice (while their camera is off)
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (ringRef.current) ringRef.current.style.transform = `scale(${1 + levelRef.current * 0.3})`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [levelRef]);
  const theirVideo = state.remoteCamera && !!remote && remote.getVideoTracks().length > 0;
  const theirScreen = theirVideo && state.remoteScreen;
  const status =
    state.phase === "outgoing"
      ? state.notice || "Calling…"
      : state.phase === "connecting"
        ? state.notice || "Connecting…"
        : state.reconnecting
          ? "Reconnecting…"
          : fmtClock(now - (state.startedAt || now));

  return (
    <DraggableStage
      expanded={state.expanded}
      className={`vstage${state.expanded ? " is-full" : ""}${api.chatOpen && state.phase === "active" ? " has-chat" : ""}`}
      ariaLabel={`${state.media === "video" ? "Video" : "Voice"} call with ${state.peer?.name || "user"}`}
    >
      {theirVideo ? (
        <VideoEl stream={remote} className={`vstage-remote${theirScreen ? " is-screen" : ""}`} />
      ) : (
        <div className="vstage-placeholder">
          <span className="vstage-av">
            {state.phase === "active" && <span ref={ringRef} className="vstage-level" />}
            <ChatAvatar name={state.peer?.name} userId={state.peer?.id || null} size={state.expanded ? 132 : 92} />
          </span>
          {state.phase === "active" && !state.remoteCamera && state.media === "video" && <span>Camera off</span>}
        </div>
      )}
      {theirScreen && <RemoteSurface rc={rc} />}
      <div className="vstage-win">
        <button type="button" className="vstage-winbtn" onClick={() => api.setView("pill")} aria-label="Minimize call" title="Minimize">
          <Minus size={18} />
        </button>
      </div>
      <div className="vstage-top">
        <div className="vstage-name">{state.peer?.name || (state.media === "video" ? "Video call" : "Voice call")}</div>
        <div className="vstage-statusline">
          <div className={`vstage-status${state.phase === "active" && !state.reconnecting ? " is-live" : ""}`}>{status}</div>
          {state.phase === "active" && <SignalBars level={api.quality} />}
        </div>
      </div>
      {api.chatOpen && state.phase === "active" && state.conversationId && (
        <InCallChat conversationId={state.conversationId} title={state.peer?.name || "Chat"} onClose={api.toggleChat} />
      )}
      {state.screen && screen ? (
        <VideoEl stream={screen} className="vstage-local is-screen" />
      ) : (
        state.camera && preview && <VideoEl stream={preview} className="vstage-local" mirror />
      )}
      <ShareChip show={(!!theirScreen || state.screen) && !remoteChipNote(rc).text} mine={state.screen} name={state.peer?.name} onStop={api.toggleScreen} />
      <div className="vstage-controls">
        <button
          type="button"
          ref={micBtn}
          className={`vstage-btn is-mic${state.muted ? " is-off" : ""}`}
          onClick={api.toggleMute}
          aria-label={state.muted ? "Unmute" : "Mute"}
          aria-pressed={state.muted}
          data-tip={state.muted ? "Unmute" : "Mute"}
        >
          {state.muted ? <MicOff size={21} /> : <Mic size={21} />}
        </button>
        <button
          type="button"
          className={`vstage-btn${!state.camera ? " is-off" : ""}`}
          onClick={api.toggleCamera}
          aria-label={state.camera ? "Turn camera off" : "Turn camera on"}
          aria-pressed={state.camera}
          data-tip={state.camera ? "Turn camera off" : "Turn camera on"}
        >
          {state.camera ? <Video size={21} /> : <VideoOff size={21} />}
        </button>
        {canShareScreen() && (
          <button
            type="button"
            className={`vstage-btn${state.screen ? " is-sharing" : ""}`}
            onClick={api.toggleScreen}
            disabled={state.phase !== "active"}
            aria-label={state.screen ? "Stop sharing screen" : "Share screen"}
            aria-pressed={state.screen}
            data-tip={state.screen ? "Stop sharing" : "Share screen"}
          >
            {state.screen ? <MonitorOff size={20} /> : <MonitorUp size={20} />}
          </button>
        )}
        <RequestControlButton rc={rc} available={!!theirScreen} />
        <button
          type="button"
          className="vstage-btn"
          onClick={api.openAddPeople}
          disabled={state.phase !== "active"}
          aria-label="Add people"
          data-tip="Add people"
        >
          <UserPlus size={20} />
        </button>
        <button
          type="button"
          className={`vstage-btn${api.chatOpen ? " is-active" : ""}`}
          onClick={api.toggleChat}
          disabled={state.phase !== "active" || !state.conversationId}
          aria-label={api.chatOpen ? "Hide chat" : api.chatUnread ? `Chat, ${api.chatUnread} new` : "Chat"}
          aria-pressed={api.chatOpen}
          data-tip={api.chatOpen ? "Hide chat" : "Chat"}
        >
          <MessageSquare size={20} />
          {api.chatUnread > 0 && !api.chatOpen && <span className="vstage-badge">{api.chatUnread > 9 ? "9+" : api.chatUnread}</span>}
        </button>
        <span className="vstage-sep" aria-hidden="true" />
        <DeviceMenu current={api.devices} onPick={api.pickDevice} variant="stage" mic={api.micRef} />
        <button
          type="button"
          className="vstage-btn"
          onClick={api.toggleExpanded}
          aria-label={state.expanded ? "Exit full screen" : "Full screen"}
          data-tip={state.expanded ? "Exit full screen" : "Full screen"}
        >
          {state.expanded ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>
        <span className="vstage-sep" aria-hidden="true" />
        <button type="button" className="vstage-btn is-hangup" onClick={api.hangUp} aria-label="Hang up" data-tip="Hang up">
          <HangUpIcon />
        </button>
      </div>
    </DraggableStage>
  );
};
