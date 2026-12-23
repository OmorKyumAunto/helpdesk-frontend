import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { message } from "antd";
import { callNote, clearCallNote } from "./callNote";
import { Check, ChevronDown, Hand, LayoutGrid, Maximize2, MessageSquare, Mic, MicOff, Minimize2, Minus, MonitorOff, MonitorUp, PanelRight, Phone, Pin, PinOff, Sparkles, Square, UserMinus, UserPlus, Video, VideoOff } from "lucide-react";
import { LAYOUT_KEY, LayoutChoice, LayoutMode, placeTiles, readLayoutChoice } from "./groupLayout";
import AddPeopleModal from "./AddPeopleModal";
import SignalBars from "./SignalBars";
import { Quality, useConnectionQualities } from "./callQuality";
import InCallChat, { useCallChatUnread } from "./InCallChat";
import { openChatPanel } from "../chat/utils/openChat";
import HangUpIcon from "./HangUpIcon";
import DeviceMenu from "./DeviceMenu";
import { useMicLevel } from "./micLevel";
import DraggableStage from "./DraggableStage";
import CardViewButtons from "./CardViewButtons";
import { CallView, useAutoWindow } from "./useCallView";
import { usePillDrag } from "./usePillDrag";
import { socket } from "../../hooks/socket";
import { CALL_PICKUP_EVENT, type PickupDetail } from "./pickup";
import { pushDeviceId } from "../webpush/webPush";
import ChatAvatar from "../chat/components/ChatAvatar";
import { CALL_UPGRADED_EVENT, CallUpgradedDetail } from "./callUpgrade";
import { RemoteChip, RemoteConsent, RemoteControl, RemoteFiles, RemoteSurface, RequestControlButton, ScreenInfo, remoteChipNote, useRemoteControl } from "./RemoteControl";
import ShareChip from "./ShareChip";
import { playEndTone, playJoinTone, playLeaveTone, playRingtone, stopTones } from "./callTones";
import {
  DeviceChoice,
  DeviceKind,
  FALLBACK_ICE,
  GROUP_VOICE_KBPS,
  OFFER_GAP_MS,
  REPAIR_EVERY_MS,
  REPAIR_FOR_MS,
  REPAIR_SLOW_MS,
  audioSender,
  micDeviceOf,
  playThrough,
  preferredDevice,
  preferredDevices,
  rememberDevice,
  addVideoChannel,
  adoptVideoChannel,
  getCamera,
  canShareScreen,
  getScreen,
  screenShareError,
  tuneScreenSender,
  tuneScreenForControl,
  lowLatencyReceiver,
  tuneVideoSender,
  videoTransceiver,
  connectionReport,
  createLevelMeter,
  fmtClock,
  getMicrophone,
  getMicrophoneOrSilence,
  isSilentMicrophone,
  micProblemText,
  noSpeaker,
  pathState,
  preferVoiceCodecs,
  releaseMicrophone,
  steadyPlayout,
  tuneOpus,
} from "./callMedia";

/* Group voice calls in group chats, ported from Amar Kotha (WebRTC mesh: everyone connects directly
   to everyone else, so there is no media server). The server (socket/groupCalls.js) rings the group,
   keeps who is in the call and passes connection details between pairs of members.
   Whoever joins connects to each person already in the call; the others answer. */

// hand: they raised their hand (cleared when they lower it or leave)
type Member = { id: number; name: string; hand?: boolean };

export type GroupRoom = {
  call_id: string;
  conversation_id: number;
  group_name?: string;
  call_type?: "group";
  media?: "audio" | "video";
  started_by: Member;
  started_at: number;
  members: Member[];
  max: number;
  /** who started the call: they can mute or remove people (2026-12-15) */
  host_id?: number;
  /** I'm in this call but not in the group (added from outside it): no group chat for me */
  guest?: boolean;
  /** people being rung now: members + ringing_count < max means more can be added */
  ringing_count?: number;
};

type Phase = "idle" | "incoming" | "joining" | "active" | "ended";
type Link = "connecting" | "connected" | "reconnecting" | "failed";

type GroupState = {
  phase: Phase;
  room: GroupRoom | null; // the call on the card (ringing, or the one I'm in)
  me: Member | null;
  links: Record<number, Link>; // my connection to each other member
  joinedAt: number | null;
  muted: boolean;
  ringing: number; // people being rung when I started it
  notice: string | null;
  camera: boolean; // my camera is on
  remoteCams: Record<number, boolean>; // who else has their camera on
  screen: boolean; // I'm sharing my screen
  remoteScreens: Record<number, boolean>; // who else is sharing theirs
  expanded: boolean; // video full screen
  view: CallView; // how the call is shown while I'm in it
};

type GroupCallApi = {
  state: GroupState;
  /** Live calls in my groups, by conversation id (for "Join" in the chat). */
  rooms: Record<number, GroupRoom>;
  startGroupCall: (options: { conversationId: number; title: string; media?: "audio" | "video" }) => void;
  join: (callId?: string) => void;
  decline: () => void;
  leave: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  toggleExpanded: () => void;
  /** start or stop sharing my screen with everyone in the call */
  toggleScreen: () => void;
  /** minimise the call to a small pill, show the full pill, or open the big window */
  setView: (view: CallView) => void;
  /** each other member's audio+video, and my own camera preview */
  streams: Record<number, MediaStream>;
  preview: MediaStream | null;
  /** my shared screen, while sharing */
  screen: MediaStream | null;
  /** the microphone, camera and speaker in use (or chosen for the next call) */
  devices: DeviceChoice;
  pickDevice: (kind: DeviceKind, deviceId: string) => void;
  /** the microphone in use (the device menu shows its level) */
  micRef: React.MutableRefObject<MediaStream | null>;
  /** raise or lower my hand (everyone in the call sees it) */
  toggleHand: () => void;
  /** how good my connection to each other person is */
  qualities: Record<number, Quality>;
  /** the chat panel on the call window, and new messages in the group not seen yet */
  chatOpen: boolean;
  toggleChat: () => void;
  chatUnread: number;
  /** I started this call: I can mute or remove people */
  isHost: boolean;
  /** "Add people" stays on through the call until it's full (2026-12-15) */
  canAdd: boolean;
  openAdd: () => void;
  /** the host mutes someone (they can unmute themselves) or takes them out of the call */
  hostAction: (kind: "mute" | "remove", userId: number, name: string) => void;
};

type JoinReply = {
  ok: boolean;
  message?: string;
  call_id?: string;
  you?: Member;
  peers?: Member[];
  iceServers?: RTCIceServer[];
  room?: GroupRoom;
  ringing?: number;
};

type Peer = {
  pc: RTCPeerConnection;
  pending: RTCIceCandidateInit[];
  audio: HTMLAudioElement;
  offerer: boolean; // this side made the offer: only it offers again, so the two never offer at once
  offeredAt: number; // when my last offer to them went out (see OFFER_GAP_MS)
  up: boolean; // this connection has worked
  lostAt: number; // since when new network paths to them have been looked for (0: they aren't)
  backAt: number; // when they last said they are back (gcall:peer-resumed)
  timers: number[]; // retries / give-up
};

const IDLE: GroupState = { phase: "idle", room: null, me: null, links: {}, joinedAt: null, muted: false, ringing: 0, notice: null, camera: false, remoteCams: {}, screen: false, remoteScreens: {}, expanded: false, view: "pill" };

const ENDED_TEXT: Record<string, string> = {
  no_answer: "No one joined",
  everyone_left: "Everyone left",
  hangup: "Call ended",
  removed: "The host removed you from the call",
};

const GroupCallContext = createContext<GroupCallApi | null>(null);

/** Group call controls, or null outside the signed-in app. */
export const useGroupCall = () => useContext(GroupCallContext);

/** Phases where the user is busy with a group call (can't start another call). */
export const inGroupCall = (state?: GroupState | null) => !!state && (state.phase === "joining" || state.phase === "active");

export const GroupCallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<GroupState>(IDLE);
  const stateRef = useRef(state);
  stateRef.current = state;
  const incomingRef = useRef<((room: GroupRoom) => void) | null>(null); // for a tapped call notification
  const pillPos = useRef({ x: 0, y: 0 }); // where the call pill was dragged (kept while it changes size)
  const [rooms, setRooms] = useState<Record<number, GroupRoom>>({});
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;

  const callIdRef = useRef<string | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const cameraRef = useRef<MediaStreamTrack | null>(null);
  const screenRef = useRef<MediaStreamTrack | null>(null); // my shared screen, sent instead of the camera
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  /** what goes out on every video channel: my shared screen, else my camera, else nothing */
  const outgoingVideo = () => screenRef.current || cameraRef.current;
  const mediaInfo = () => ({ type: "media", video: !!outgoingVideo(), screen: !!screenRef.current });
  const streamsRef = useRef(new Map<number, MediaStream>());
  const [streams, setStreams] = useState<Record<number, MediaStream>>({});
  const [preview, setPreview] = useState<MediaStream | null>(null);
  const [devices, setDevices] = useState<DeviceChoice>(preferredDevices);
  const publishStreams = () => setStreams(Object.fromEntries(streamsRef.current));
  const iceRef = useRef<RTCIceServer[]>(FALLBACK_ICE);
  const peers = useRef(new Map<number, Peer>());
  const meter = useRef<ReturnType<typeof createLevelMeter> | null>(null);
  const audioBox = useRef<HTMLDivElement | null>(null);
  const endTimer = useRef<number | null>(null);
  const titleRef = useRef<{ original: string; timer: number } | null>(null);
  const attemptRef = useRef(0); // bumps on every cleanup, so late replies from a finished call are ignored

  const levelOf = useCallback((id: number) => meter.current?.levels.get(id) || 0, []);

  const signal = (to: number, data: unknown) => {
    if (callIdRef.current) socket.emit("gcall:signal", { call_id: callIdRef.current, to, data });
  };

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

  const setLink = (id: number, link: Link) =>
    setState((s) => (s.links[id] === link ? s : { ...s, links: { ...s.links, [id]: link } }));

  const dropPeer = (id: number) => {
    const peer = peers.current.get(id);
    if (!peer) return;
    peers.current.delete(id);
    peer.timers.forEach((t) => window.clearTimeout(t));
    peer.pc.close();
    peer.audio.srcObject = null;
    peer.audio.remove();
    streamsRef.current.delete(id);
    publishStreams();
    meter.current?.remove(id);
  };

  /** Stops sound, microphone and every connection; keeps the card for a moment with a note, then hides it. */
  const cleanup = useCallback((notice: string | null, withTone = true) => {
    attemptRef.current += 1;
    stopTones();
    stopTitle();
    [...peers.current.keys()].forEach(dropPeer);
    meter.current?.stop();
    meter.current = null;
    releaseMicrophone(localRef.current);
    localRef.current = null;
    cameraRef.current?.stop();
    cameraRef.current = null;
    setPreview(null);
    if (screenRef.current) {
      screenRef.current.onended = null;
      screenRef.current.stop();
      screenRef.current = null;
    }
    setScreenStream(null);
    streamsRef.current.clear();
    setStreams({});
    callIdRef.current = null;
    if (endTimer.current) window.clearTimeout(endTimer.current);
    if (notice) {
      if (withTone) playEndTone();
      setState((s) => ({ ...s, phase: "ended", notice, links: {}, screen: false, remoteScreens: {} }));
      endTimer.current = window.setTimeout(() => setState(IDLE), 2400);
    } else {
      setState(IDLE);
    }
    // the helpers only touch refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The connection to one other member, made on first use. */
  const peerFor = (id: number): Peer | null => {
    const existing = peers.current.get(id);
    if (existing) return existing;
    const stream = localRef.current;
    if (!stream) return null;
    // one network path for voice and video (fewer candidates and relay slots, connects faster)
    const pc = new RTCPeerConnection({ iceServers: iceRef.current, bundlePolicy: "max-bundle" });
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.setAttribute("playsinline", "");
    audioBox.current?.appendChild(audio);
    void playThrough(audio, preferredDevice("audiooutput"));
    const peer: Peer = { pc, pending: [], audio, offerer: false, offeredAt: 0, up: false, lostAt: 0, backAt: 0, timers: [] };
    peers.current.set(id, peer);
    // not connected after a while: the side that offered tries new network paths, then "Can't connect"
    peer.timers.push(
      window.setTimeout(() => void offerAgain(id), 12000),
      window.setTimeout(() => {
        if (peers.current.get(id) !== peer || peer.up) return;
        setLink(id, "failed");
        void reportLink(peer, "group-person");
      }, 30000),
    );

    pc.onicecandidate = (e) => {
      if (e.candidate) signal(id, { type: "ice", candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      let remote = streamsRef.current.get(id);
      if (!remote) {
        remote = new MediaStream();
        streamsRef.current.set(id, remote);
      }
      if (!remote.getTracks().includes(e.track)) remote.addTrack(e.track);
      if (e.track.kind === "audio") {
        steadyPlayout(e.receiver);
        audio.srcObject = remote;
        audio.play().catch(() => {});
        meter.current?.add(id, new MediaStream([e.track]));
      }
      publishStreams();
    };
    const onState = () => {
      if (peers.current.get(id) !== peer) return;
      const path = pathState(pc);
      if (path === "connected") {
        if (peer.lostAt) void reportLink(peer, `path-back ${Math.round((Date.now() - peer.lostAt) / 1000)}s`);
        peer.up = true;
        peer.lostAt = 0;
        if (stateRef.current.links[id] !== "connected") {
          signal(id, mediaInfo()); // tell them whether my camera (or a shared screen) is on
          if (screenRef.current) void tuneScreenSender(videoTransceiver(pc)?.sender, true);
          else void tuneVideoSender(videoTransceiver(pc)?.sender, true);
        }
        setLink(id, "connected");
      } else if (path === "failed") {
        repairLink(id);
      } else if (path === "lost" && !peer.lostAt) {
        setLink(id, peer.up ? "reconnecting" : "connecting");
        if (Date.now() - peer.backAt < 20000) void offerAgain(id); // they came back on another network a moment ago
      }
    };
    pc.onconnectionstatechange = onState;
    pc.oniceconnectionstatechange = onState;
    stream.getAudioTracks().forEach((track) => pc.addTrack(track, stream));
    setLink(id, "connecting");
    return peer;
  };

  /** Tells the server what the connection to one person saw (kinds and counts of network paths, no addresses), for its log. */
  const reportLink = async (peer: Peer, reason: string) => {
    try {
      socket.emit("call:diag", { call_id: callIdRef.current, reason, role: peer.offerer ? "offerer" : "answerer", ...(await connectionReport(peer.pc)) });
    } catch {
      // best effort
    }
  };

  /** Offers new network paths to someone I made the first offer to. [always]: also when the old path still looks fine. */
  const offerAgain = async (id: number, always = false) => {
    const peer = peers.current.get(id);
    if (!peer || !peer.offerer || (!always && pathState(peer.pc) === "connected")) return;
    const wait = peer.offeredAt + OFFER_GAP_MS - Date.now();
    if (wait > 0) {
      // one is on its way already; if nobody answers it, the next goes out then
      peer.timers.push(window.setTimeout(() => peers.current.get(id) === peer && peer.pc.signalingState === "have-local-offer" && void offerAgain(id, always), wait + 50));
      return;
    }
    // ("have-local-offer": an earlier offer got no answer, it may have been lost while the server connection was down)
    if (peer.pc.signalingState !== "stable" && peer.pc.signalingState !== "have-local-offer") return;
    peer.offeredAt = Date.now();
    try {
      const offer = await peer.pc.createOffer({ iceRestart: true });
      await peer.pc.setLocalDescription(tuneOpus(offer, GROUP_VOICE_KBPS));
      signal(id, { type: "offer", sdp: peer.pc.localDescription });
    } catch {
      // the next try follows (see repairLink)
    }
  };

  const askedRef = useRef(0);
  /** Asks the people who made the first offer to me for new network paths (they get gcall:peer-resumed). */
  const askForOffers = () => {
    if (!callIdRef.current || Date.now() - askedRef.current < OFFER_GAP_MS) return;
    askedRef.current = Date.now();
    socket.emit("gcall:resume", { call_id: callIdRef.current });
  };

  /**
   * The network path to one person failed (they or I changed networks, or a weak moment). The call goes on with
   * the others while new paths to this person are looked for again and again; after a minute they are marked
   * "Can't connect" and it goes on more slowly.
   */
  const repairLink = (id: number) => {
    const peer = peers.current.get(id);
    if (!peer || peer.lostAt) return;
    const since = Date.now();
    peer.lostAt = since;
    if (peer.up) setLink(id, "reconnecting"); // (a connection that never worked is marked by its own timer)
    void reportLink(peer, "path-lost");
    let told = !peer.up;
    const look = () => {
      if (peers.current.get(id) !== peer || peer.lostAt !== since) return;
      const late = Date.now() - since >= REPAIR_FOR_MS;
      if (late && !told) {
        told = true;
        setLink(id, "failed");
        void reportLink(peer, "group-person");
      }
      if (socket.connected) {
        if (peer.offerer) void offerAgain(id);
        else askForOffers();
      }
      peer.timers.push(window.setTimeout(look, late ? REPAIR_SLOW_MS : REPAIR_EVERY_MS));
    };
    look();
  };

  const flush = async (peer: Peer) => {
    const queued = peer.pending;
    peer.pending = [];
    for (const c of queued) {
      await peer.pc.addIceCandidate(c).catch(() => {});
    }
  };

  /** Connects to someone already in the call (the newcomer makes the offer). */
  const callPeer = async (member: Member) => {
    const peer = peerFor(member.id);
    if (!peer) return;
    peer.offerer = true;
    const video = addVideoChannel(peer.pc, localRef.current);
    const out = outgoingVideo();
    if (out) await video.sender.replaceTrack(out);
    preferVoiceCodecs(peer.pc);
    peer.offeredAt = Date.now();
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(tuneOpus(offer, GROUP_VOICE_KBPS));
    signal(member.id, { type: "offer", sdp: peer.pc.localDescription });
  };

  /** Starts or joins a call: microphone first, then the server puts us in and we connect to everyone. */
  /** Turns my camera on for the group (smaller picture than 1:1, since everyone sends to everyone). */
  const startCamera = async () => {
    try {
      const track = await getCamera(true);
      cameraRef.current = track;
      setPreview(new MediaStream([track]));
      setDevices((d) => ({ ...d, videoinput: track.getSettings().deviceId || d.videoinput }));
      return true;
    } catch {
      setState((s) => ({ ...s, notice: "Camera unavailable. Continuing with voice." }));
      return false;
    }
  };

  /** [carry]: a 1:1 call that moved here (keeps its mute and its timer) */
  const enter = async (
    event: "gcall:start" | "gcall:join",
    payload: object,
    preview: GroupRoom,
    video = false,
    carry?: { muted: boolean; since: number | null },
  ) => {
    const from = stateRef.current.phase;
    if (from !== "idle" && from !== "ended" && from !== "incoming") return;
    if (endTimer.current) window.clearTimeout(endTimer.current);
    stopTones();
    stopTitle();
    setState({ ...IDLE, phase: "joining", room: preview });
    const attempt = attemptRef.current;
    // no microphone (or a blocked one) doesn't stop them joining: they listen until a microphone works
    const { stream, problem } = await getMicrophoneOrSilence(() => getMicrophone());
    if (attempt !== attemptRef.current) {
      releaseMicrophone(stream); // left while the browser asked for the microphone
      return;
    }
    localRef.current = stream;
    setDevices((d) => ({ ...d, audioinput: micDeviceOf(stream) || d.audioinput }));
    if (problem) {
      stream.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      setState((st) => ({ ...st, muted: true }));
      callNote("Microphone", problem);
    } else if (carry?.muted) {
      stream.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      setState((st) => ({ ...st, muted: true }));
    }
    void noSpeaker().then((none) => none && callNote("Speaker", "No speaker found. Plug in a speaker or headset to hear the call."));
    const withCamera = video && (await startCamera());
    if (attempt !== attemptRef.current) return;
    socket.timeout(8000).emit(event, payload, (err: unknown, res?: JoinReply) => {
      if (attempt !== attemptRef.current) {
        if (res?.ok && res.call_id) socket.emit("gcall:leave", { call_id: res.call_id }); // left before the server answered
        return;
      }
      if (err || !res?.ok || !res.call_id || !res.room) {
        cleanup(res?.message || "Could not join the call.", false);
        return;
      }
      const room = res.room;
      callIdRef.current = res.call_id;
      iceRef.current = res.iceServers?.length ? res.iceServers : FALLBACK_ICE;
      meter.current = createLevelMeter();
      if (res.you) meter.current.add(res.you.id, stream); // my own speaking ring
      setState({
        ...IDLE,
        phase: "active",
        room,
        me: res.you || null,
        joinedAt: carry?.since || Date.now(),
        ringing: res.ringing || 0,
        muted: !!problem || !!carry?.muted, // listening without a microphone, or muted in the 1:1 call
        camera: !!withCamera,
        view: room.media === "video" || withCamera ? "window" : "pill",
      });
      setRooms((r) => ({ ...r, [room.conversation_id]: room }));
      (res.peers || []).forEach((member) => {
        callPeer(member).catch(() => setLink(member.id, "failed"));
      });
    });
  };

  /* ── Actions ── */

  const startGroupCall: GroupCallApi["startGroupCall"] = ({ conversationId, title, media = "audio" }) => {
    const live = roomsRef.current[conversationId];
    if (live) return void enter("gcall:join", { call_id: live.call_id }, live, media === "video");
    void enter(
      "gcall:start",
      { conversation_id: conversationId, media },
      { call_id: "", conversation_id: conversationId, group_name: title, media, started_by: { id: 0, name: "" }, started_at: Date.now(), members: [], max: 8 },
      media === "video",
    );
  };

  const join: GroupCallApi["join"] = (callId) => {
    const s = stateRef.current;
    const room = callId ? Object.values(roomsRef.current).find((r) => r.call_id === callId) : s.room;
    if (room?.call_id) void enter("gcall:join", { call_id: room.call_id }, room, room.media === "video");
  };

  const decline = () => {
    const s = stateRef.current;
    if (s.phase !== "incoming" || !s.room) return;
    socket.emit("gcall:decline", { call_id: s.room.call_id });
    cleanup(null); // the chat still shows "Join" while the call is on
  };

  const leave = () => {
    const s = stateRef.current;
    if (s.phase === "incoming") return decline();
    if (callIdRef.current) socket.emit("gcall:leave", { call_id: callIdRef.current });
    cleanup(s.phase === "active" && s.joinedAt ? `You left · ${fmtClock(Date.now() - s.joinedAt)}` : "Call cancelled");
  };

  const toggleMute = () => {
    const stream = localRef.current;
    if (!stream) return;
    // listening without a microphone: try it again (pickDevice swaps it in on every connection)
    if (isSilentMicrophone(stream) && stateRef.current.muted) return void retryMicrophone();
    const muted = !stateRef.current.muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    setState((s) => ({ ...s, muted }));
  };

  /** Camera on/off for everyone in the call (no reconnecting: the video channels already exist). */
  const toggleCamera = async () => {
    const senders = [...peers.current.values()].map((p) => videoTransceiver(p.pc)?.sender).filter(Boolean) as RTCRtpSender[];
    if (cameraRef.current) {
      cameraRef.current.stop();
      cameraRef.current = null;
      setPreview(null);
      if (!screenRef.current) await Promise.all(senders.map((x) => x.replaceTrack(null).catch(() => {}))); // a shared screen keeps going
      setState((s) => ({ ...s, camera: false }));
    } else {
      if (!(await startCamera())) return;
      const track = cameraRef.current;
      if (!screenRef.current) await Promise.all(
        senders.map(async (x) => {
          await x.replaceTrack(track).catch(() => {});
          await tuneVideoSender(x, true);
        }),
      );
      setState((s) => ({ ...s, camera: true, notice: s.notice === "Camera unavailable. Continuing with voice." ? null : s.notice }));
    }
    [...peers.current.keys()].forEach((id) => signal(id, mediaInfo()));
  };

  const toggleExpanded = () => setState((s) => ({ ...s, expanded: !s.expanded }));

  const videoSenders = () => [...peers.current.values()].map((p) => videoTransceiver(p.pc)?.sender).filter(Boolean) as RTCRtpSender[];

  /** Stops sharing: my camera (if it's on) goes back on every video channel. */
  const stopScreen = async () => {
    const track = screenRef.current;
    if (!track) return;
    screenRef.current = null;
    track.onended = null;
    track.stop();
    setScreenStream(null);
    const camera = cameraRef.current;
    await Promise.all(
      videoSenders().map(async (x) => {
        await x.replaceTrack(camera || null).catch(() => {});
        if (camera) await tuneVideoSender(x, true);
      }),
    );
    setState((s) => ({ ...s, screen: false }));
    [...peers.current.keys()].forEach((id) => signal(id, mediaInfo()));
  };

  /** Shares a screen, window or tab with everyone in the call (the browser asks which), or stops. */
  const toggleScreen = async () => (screenRef.current ? stopScreen() : shareScreen(false));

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
    if (screenRef.current || stateRef.current.phase !== "active" || !canShareScreen()) return;
    const attempt = attemptRef.current;
    let track: MediaStreamTrack;
    try {
      track = await getScreen(preferEntireScreen);
    } catch (e) {
      const text = screenShareError(e);
      if (text) message.error(text);
      return;
    }
    if (attempt !== attemptRef.current || stateRef.current.phase !== "active" || screenRef.current) {
      track.stop(); // left the call (or sharing started) while the picker was open
      return;
    }
    screenRef.current = track;
    setScreenStream(new MediaStream([track]));
    // the browser's own "Stop sharing" button
    track.onended = () => {
      if (screenRef.current === track) void stopScreen();
    };
    await Promise.all(
      videoSenders().map(async (x) => {
        await x.replaceTrack(track).catch(() => {});
        await tuneScreenSender(x, true);
      }),
    );
    setState((s) => ({ ...s, screen: true }));
    [...peers.current.keys()].forEach((id) => signal(id, mediaInfo()));
  };

  const live = state.phase === "active";

  /* ── raised hands: kept on the room's members (the server sends them with every room update) ── */
  const setHand = (userId: number, raised: boolean) =>
    setState((s) =>
      s.room && s.room.members.some((m) => m.id === userId && !!m.hand !== raised)
        ? { ...s, room: { ...s.room, members: s.room.members.map((m) => (m.id === userId ? { ...m, hand: raised } : m)) } }
        : s,
    );
  /* ── adding people (anyone, as often as there's room) and the host's controls ── */
  const [addOpen, setAddOpen] = useState(false);
  const addPeople = (ids: number[]) =>
    new Promise<string | null>((resolve) => {
      const callId = callIdRef.current;
      if (!callId || stateRef.current.phase !== "active") return resolve("This call has ended.");
      socket.timeout(12000).emit("gcall:add", { call_id: callId, user_ids: ids }, (err: unknown, res?: { ok: boolean; message?: string }) => {
        if (err || !res) return resolve("Couldn't add people. Check your connection and try again.");
        resolve(res.ok ? null : res.message || "Couldn't add people to the call.");
      });
    });
  const hostAction = (kind: "mute" | "remove", userId: number, name: string) => {
    const callId = callIdRef.current;
    if (!callId) return;
    const first = name.split(" ")[0];
    socket.timeout(8000).emit(kind === "mute" ? "gcall:mute" : "gcall:remove", { call_id: callId, user_id: userId }, (err: unknown, res?: { ok: boolean; message?: string }) => {
      if (err || !res) return void message.error("Check your connection and try again.");
      if (!res.ok) return void message.error(res.message || "That didn't work. Try again.");
      message.success({ content: kind === "mute" ? `${first} is muted` : `${first} was removed from the call`, className: "gcall-toast" });
    });
  };

  const toggleHand = () => {
    const s = stateRef.current;
    const callId = callIdRef.current;
    if (!callId || !s.me || s.phase !== "active") return;
    const raised = !s.room?.members.find((m) => m.id === s.me?.id)?.hand;
    setHand(s.me.id, raised);
    socket.emit("gcall:hand", { call_id: callId, raised });
  };

  const qualities = useConnectionQualities(() => new Map([...peers.current].map(([id, p]) => [id, p.pc])), live);
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => {
    if (!live) setChatOpen(false);
  }, [live]);
  const chatUnread = useCallChatUnread(state.room?.conversation_id ?? null, live, chatOpen && state.view === "window");

  const anyCamera = state.camera || Object.values(state.remoteCams).some(Boolean);
  const keepChosenView = useAutoWindow(live, anyCamera, state.view, state.room?.media !== "video", (view) => setState((s) => ({ ...s, view })));
  const setView = (view: CallView) => {
    keepChosenView();
    setState((s) => ({ ...s, view, expanded: view === "window" ? s.expanded : false }));
  };

  // remote control of a shared screen: anyone in the call can ask the person who shares (one at a time)
  const rc = useRemoteControl(state.room?.call_id ?? null, live, state.me?.id ?? null);
  // controlling someone's PC: the call window opens full screen for precise pointing
  useEffect(() => {
    if (rc.role === "controller" && rc.state === "live") {
      keepChosenView();
      setState((s) => ({ ...s, view: "window", expanded: true }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const sender = sending ? ((rc.controllerId && peers.current.get(rc.controllerId)?.pc && videoTransceiver(peers.current.get(rc.controllerId)!.pc)?.sender) || null) : null;
    if (sender && sender !== tunedSender.current) void tuneScreenForControl(sender, true, true);
    if (tunedSender.current && tunedSender.current !== sender) {
      if (state.screen) void tuneScreenForControl(tunedSender.current, false, true); // still sharing: back to sharp text
      tunedSender.current = null;
    }
    if (sender) tunedSender.current = sender;
    const receivers = watching ? ((rc.targetId && peers.current.get(rc.targetId)?.pc.getReceivers().filter((r) => r.track?.kind === "video")) || []) : [];
    receivers.forEach((r) => lowLatencyReceiver(r, true));
    tunedReceivers.current.filter((r) => !receivers.includes(r)).forEach((r) => lowLatencyReceiver(r, false));
    tunedReceivers.current = receivers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rc.role, rc.state, rc.controllerId, rc.targetId, state.screen]);

  /** No working microphone yet: try it again, swap it in for everyone, then unmute. */
  const retryMicrophone = async () => {
    const old = localRef.current;
    if (!old) return;
    try {
      const next = await getMicrophone();
      if (localRef.current !== old) {
        releaseMicrophone(next); // left the call meanwhile
        return;
      }
      const track = next.getAudioTracks()[0];
      await Promise.all(
        [...peers.current.values()].map((p) => {
          const sender = audioSender(p.pc);
          return sender && track ? sender.replaceTrack(track).catch(() => {}) : undefined;
        }),
      );
      localRef.current = next;
      const meId = stateRef.current.me?.id;
      if (meId && meter.current) {
        meter.current.remove(meId);
        meter.current.add(meId, next);
      }
      releaseMicrophone(old);
      setDevices((d) => ({ ...d, audioinput: micDeviceOf(next) || d.audioinput }));
      setState((st) => ({ ...st, muted: false }));
      clearCallNote("Microphone");
    } catch (e) {
      callNote("Microphone", micProblemText(e));
    }
  };

  /** Switches the microphone, camera or speaker for everyone in the call (no reconnecting: the new
      track replaces the old one on every connection), and remembers it for the next calls. */
  const pickDevice = async (kind: DeviceKind, deviceId: string) => {
    rememberDevice(kind, deviceId);
    setDevices((d) => ({ ...d, [kind]: deviceId }));
    const all = [...peers.current.values()];
    if (kind === "audiooutput") {
      await Promise.all(all.map((p) => playThrough(p.audio, deviceId)));
      return;
    }
    if (kind === "audioinput") {
      const old = localRef.current;
      if (!old) return; // used for the next call
      try {
        const next = await getMicrophone(deviceId);
        if (localRef.current !== old) {
          releaseMicrophone(next); // left the call meanwhile
          return;
        }
        const track = next.getAudioTracks()[0];
        if (track) track.enabled = !stateRef.current.muted;
        await Promise.all(
          all.map((p) => {
            const sender = audioSender(p.pc);
            return sender && track ? sender.replaceTrack(track).catch(() => {}) : undefined;
          }),
        );
        localRef.current = next;
        const meId = stateRef.current.me?.id;
        if (meId && meter.current) {
          meter.current.remove(meId);
          meter.current.add(meId, next); // my own speaking ring follows the new microphone
        }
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
      const track = await getCamera(true, "user", deviceId);
      if (cameraRef.current !== old) {
        track.stop(); // the camera went off meanwhile
        return;
      }
      cameraRef.current = track;
      setPreview(new MediaStream([track]));
      if (!screenRef.current) await Promise.all(
        all.map(async (p) => {
          const sender = videoTransceiver(p.pc)?.sender;
          if (!sender) return;
          await sender.replaceTrack(track).catch(() => {});
          await tuneVideoSender(sender, true);
        }),
      );
      old.stop();
      setDevices((d) => ({ ...d, videoinput: track.getSettings().deviceId || deviceId }));
    } catch {
      message.error("Couldn't use that camera.");
    }
  };

  // a 1:1 call I'm in moved here (people were added): join it straight away
  const enterRef = useRef(enter);
  enterRef.current = enter;
  useEffect(() => {
    const onUpgraded = (e: Event) => {
      const d = (e as CustomEvent<CallUpgradedDetail>).detail;
      const preview: GroupRoom = {
        call_id: d.callId,
        conversation_id: d.conversationId,
        group_name: d.title,
        media: d.media,
        started_by: { id: 0, name: "" },
        started_at: Date.now(),
        members: [],
        max: 8,
      };
      void enterRef.current("gcall:join", { call_id: d.callId }, preview, d.camera, { muted: d.muted, since: d.since });
    };
    window.addEventListener(CALL_UPGRADED_EVENT, onUpgraded);
    return () => window.removeEventListener(CALL_UPGRADED_EVENT, onUpgraded);
  }, []);

  /* ── Server events ── */

  useEffect(() => {
    const putRoom = (room: GroupRoom) => setRooms((r) => ({ ...r, [room.conversation_id]: room }));

    const onIncoming = (room: GroupRoom) => {
      putRoom(room);
      const phase = stateRef.current.phase;
      if (phase !== "idle" && phase !== "ended") return;
      if (endTimer.current) window.clearTimeout(endTimer.current);
      setState({ ...IDLE, phase: "incoming", room });
      playRingtone();
      flashTitle(`📞 ${room.started_by.name} started a group call…`);
      // on screen here: the server sends this browser no notification
      socket.emit("gcall:ringing", { call_id: room.call_id, device_id: pushDeviceId(), on_screen: document.visibilityState === "visible" });
    };
    incomingRef.current = onIncoming;

    const onRingStop = (p: { call_id: string }) => {
      const s = stateRef.current;
      if (s.phase === "incoming" && s.room?.call_id === p.call_id) cleanup(null);
    };

    const onUpdate = (room: GroupRoom) => {
      putRoom(room);
      setState((s) => (s.room?.call_id === room.call_id && s.phase !== "ended" ? { ...s, room } : s));
    };

    const onClosed = (p: { call_id: string; conversation_id: number }) => {
      setRooms((r) => {
        if (r[p.conversation_id]?.call_id !== p.call_id) return r;
        const next = { ...r };
        delete next[p.conversation_id];
        return next;
      });
      const s = stateRef.current;
      if (s.phase === "incoming" && s.room?.call_id === p.call_id) cleanup(null);
    };

    const onPeerJoined = (p: { call_id: string; peer: Member }) => {
      if (p.call_id !== callIdRef.current) return;
      playJoinTone();
      setLink(p.peer.id, "connecting"); // they will send an offer
    };

    const onPeerLeft = (p: { call_id: string; user_id: number }) => {
      if (p.call_id !== callIdRef.current) return;
      dropPeer(p.user_id);
      playLeaveTone();
      setState((s) => {
        const links = { ...s.links };
        delete links[p.user_id];
        const remoteCams = { ...s.remoteCams };
        delete remoteCams[p.user_id];
        const remoteScreens = { ...s.remoteScreens };
        delete remoteScreens[p.user_id];
        return { ...s, links, remoteCams, remoteScreens };
      });
    };

    const onSignal = async (p: {
      call_id: string;
      from: number;
      data: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; video?: boolean; screen?: boolean };
    }) => {
      if (p.call_id !== callIdRef.current) return;
      const { from, data } = p;
      if (data.type === "media") {
        setState((s) => ({
          ...s,
          remoteCams: { ...s.remoteCams, [from]: !!data.video },
          remoteScreens: { ...s.remoteScreens, [from]: !!data.video && !!data.screen },
        }));
        return;
      }
      try {
        if (data.type === "offer" && data.sdp) {
          const peer = peerFor(from);
          if (!peer) return;
          await peer.pc.setRemoteDescription(data.sdp);
          const video = adoptVideoChannel(peer.pc, localRef.current);
          const out = outgoingVideo();
          if (video && out && video.sender.track !== out) await video.sender.replaceTrack(out);
          await flush(peer);
          preferVoiceCodecs(peer.pc);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(tuneOpus(answer, GROUP_VOICE_KBPS));
          signal(from, { type: "answer", sdp: peer.pc.localDescription });
        } else if (data.type === "answer" && data.sdp) {
          const peer = peers.current.get(from);
          if (!peer || peer.pc.signalingState !== "have-local-offer") return; // late: the offer it belongs to is settled
          await peer.pc.setRemoteDescription(data.sdp);
          await flush(peer);
        } else if (data.type === "ice" && data.candidate) {
          const peer = peers.current.get(from);
          if (!peer) return;
          if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
          else peer.pending.push(data.candidate);
        }
      } catch {
        // on a connection that has worked this was one try for a new network path: the next one follows
        if (!peers.current.get(from)?.up) setLink(from, "failed");
      }
    };

    const onEnded = (p: { call_id: string; reason: string; by?: string }) => {
      if (p.call_id !== callIdRef.current) return;
      const s = stateRef.current;
      const base = p.reason === "removed" && p.by ? `${p.by} removed you from the call` : ENDED_TEXT[p.reason] || "Call ended";
      cleanup(p.reason !== "no_answer" && s.joinedAt ? `${base} · ${fmtClock(Date.now() - s.joinedAt)}` : base);
    };

    const onConnect = () => {
      socket.timeout(5000).emit("gcall:rooms", null, (err: unknown, res?: { ok: boolean; rooms: GroupRoom[] }) => {
        if (err || !res?.ok) return;
        setRooms(Object.fromEntries(res.rooms.map((r) => [r.conversation_id, r])));
      });
      // back after a short drop: the server held my place in the call for 20 seconds
      const callId = callIdRef.current;
      if (!callId || stateRef.current.phase !== "active") return;
      const attempt = attemptRef.current;
      socket.timeout(8000).emit("gcall:resume", { call_id: callId }, (err: unknown, res?: { ok: boolean; room?: GroupRoom }) => {
        if (attempt !== attemptRef.current) return;
        if (err || !res?.ok) return cleanup("Connection lost");
        const room = res.room;
        setState((s) => ({ ...s, notice: null, room: room || s.room }));
        // new network paths in case this device changed networks: the links I offered come back from my side,
        // the others offer theirs on gcall:peer-resumed
        peers.current.forEach((_peer, id) => void offerAgain(id, true));
      });
    };

    const onDisconnect = () => {
      setRooms({});
      const s = stateRef.current;
      if (!callIdRef.current && s.phase !== "incoming") return;
      if (s.phase === "incoming" || s.phase === "joining") return cleanup(null);
      setState((prev) => ({ ...prev, notice: "Reconnecting…" }));
    };

    // someone raised or lowered their hand (my own comes back too)
    const onHand = (p: { call_id: string; user_id: number; name: string; raised: boolean }) => {
      if (p.call_id !== callIdRef.current) return;
      setHand(p.user_id, p.raised);
      if (p.raised && p.user_id !== stateRef.current.me?.id) {
        // shown under the call bar, and clicks go through it (it sat on the bar's buttons)
        message.info({ content: `✋ ${p.name} raised their hand`, key: `hand-${p.user_id}`, duration: 4, className: "gcall-toast" });
      }
    };

    // the host muted me: the mic goes off; I can turn it on again
    const onMuted = (p: { call_id: string; by?: { name?: string } }) => {
      if (p.call_id !== callIdRef.current) return;
      const stream = localRef.current;
      if (stream && !stateRef.current.muted) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        setState((s) => ({ ...s, muted: true }));
      }
      message.info({ content: `${p.by?.name || "The host"} muted you. Unmute to talk.`, key: "gcall-muted", duration: 5, className: "gcall-toast" });
    };
    // the host took someone out of the call
    const onRemoved = (p: { call_id: string; name?: string }) => {
      if (p.call_id !== callIdRef.current) return;
      message.info({ content: `${p.name || "Someone"} was removed from the call`, duration: 4, className: "gcall-toast" });
    };

    // someone's connection came back: if this side made the offer and the audio is gone, try new paths
    const onPeerResumed = (p: { call_id: string; user_id: number }) => {
      const peer = p.call_id === callIdRef.current && peers.current.get(p.user_id);
      if (!peer) return;
      peer.backAt = Date.now();
      void offerAgain(p.user_id);
    };

    socket.on("gcall:peer-resumed", onPeerResumed);
    socket.on("gcall:incoming", onIncoming);
    socket.on("gcall:ring-stop", onRingStop);
    socket.on("gcall:update", onUpdate);
    socket.on("gcall:closed", onClosed);
    socket.on("gcall:peer-joined", onPeerJoined);
    socket.on("gcall:peer-left", onPeerLeft);
    socket.on("gcall:signal", onSignal);
    socket.on("gcall:ended", onEnded);
    socket.on("gcall:hand", onHand);
    socket.on("gcall:muted", onMuted);
    socket.on("gcall:removed", onRemoved);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off("gcall:peer-resumed", onPeerResumed);
      socket.off("gcall:incoming", onIncoming);
      socket.off("gcall:ring-stop", onRingStop);
      socket.off("gcall:update", onUpdate);
      socket.off("gcall:closed", onClosed);
      socket.off("gcall:peer-joined", onPeerJoined);
      socket.off("gcall:peer-left", onPeerLeft);
      socket.off("gcall:signal", onSignal);
      socket.off("gcall:ended", onEnded);
      socket.off("gcall:hand", onHand);
      socket.off("gcall:muted", onMuted);
      socket.off("gcall:removed", onRemoved);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
    // handlers read live values through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A tapped "… started a group call" notification (pickup.ts): ask the server, then ring here like a
  // live gcall:incoming (or join at once).
  const joinRef = useRef(join);
  joinRef.current = join;
  useEffect(() => {
    const onPickup = (e: Event) => {
      const { callId, answer } = (e as CustomEvent<PickupDetail>).detail || {};
      if (!callId || !callId.startsWith("g-")) return;
      const ask = () =>
        socket.timeout(8000).emit("gcall:status", { call_id: callId }, (err: unknown, res?: { ok: boolean; state?: string; room?: GroupRoom }) => {
          if (err) return;
          const mine = stateRef.current.room?.call_id === callId;
          if (!res?.ok || res.state !== "ringing" || !res.room) {
            if (!mine && res?.state !== "joined") message.info("That call has ended.");
            return;
          }
          if (!mine) incomingRef.current?.(res.room);
          if (answer) window.setTimeout(() => joinRef.current(callId), 300); // once the room is known
        });
      if (socket.connected) ask();
      else socket.once("connect", ask);
    };
    window.addEventListener(CALL_PICKUP_EVENT, onPickup);
    return () => window.removeEventListener(CALL_PICKUP_EVENT, onPickup);
  }, []);

  // leave if the page is closed mid-call
  useEffect(() => {
    const onUnload = () => {
      if (callIdRef.current) socket.emit("gcall:leave", { call_id: callIdRef.current });
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      onUnload();
      cleanup(null, false);
    };
  }, [cleanup]);

  const api = useMemo<GroupCallApi>(
    () => ({
      state,
      rooms,
      startGroupCall,
      join,
      decline,
      leave,
      toggleMute,
      toggleCamera,
      toggleExpanded,
      toggleScreen,
      setView,
      streams,
      preview,
      screen: screenStream,
      devices,
      pickDevice,
      micRef: localRef,
      toggleHand,
      qualities,
      chatOpen,
      toggleChat: () => setChatOpen((v) => !v),
      chatUnread,
      isHost: !!state.room && !!state.me && state.room.host_id === state.me.id,
      canAdd:
        state.phase === "active" &&
        !!state.room &&
        state.room.members.length + (state.room.ringing_count || 0) < (state.room.max || 8),
      openAdd: () => setAddOpen(true),
      hostAction,
    }),
    // the actions read live values through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, rooms, streams, preview, screenStream, devices, qualities, chatOpen, chatUnread],
  );

  return (
    <GroupCallContext.Provider value={api}>
      {children}
      <div ref={audioBox} hidden />
      <AddPeopleModal
        open={addOpen && api.canAdd}
        exclude={state.room ? state.room.members.map((m) => m.id) : []}
        room={state.room ? Math.max(1, (state.room.max || 8) - state.room.members.length - (state.room.ringing_count || 0)) : 1}
        onClose={() => setAddOpen(false)}
        onAdd={addPeople}
        note="They ring now. People outside this group join the call only, not the group."
      />
      {createPortal(
        // ringing, joining and "call ended" always use the pill
        live && state.view === "window" ? (
          <GroupVideoStage api={api} levelOf={levelOf} mic={localRef} rc={rc} />
        ) : (
          <GroupCallCard api={api} levelOf={levelOf} mini={live && state.view === "mini"} pos={pillPos} />
        ),
        document.body,
      )}
      <RemoteConsent rc={rc} screen={screenInfo} sharing={state.screen} shareEntireScreen={() => void shareEntireScreen()} />
      <RemoteChip rc={rc} />
      <RemoteFiles rc={rc} />
    </GroupCallContext.Provider>
  );
};

/* ───────── The floating group call card ───────── */

const STACK = 3; // avatars shown in the pill before "+N"

const GroupCallCard: React.FC<{
  api: GroupCallApi;
  levelOf: (id: number) => number;
  mini: boolean;
  pos: React.MutableRefObject<{ x: number; y: number }>;
}> = ({ api, levelOf, mini, pos }) => {
  const drag = usePillDrag(pos);
  const { state } = api;
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const active = state.phase === "active";

  useEffect(() => {
    if (!active) {
      setOpen(false);
      return;
    }
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [active]);

  // speaking rings: every avatar with data-speak follows that person's voice
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      rootRef.current?.querySelectorAll<HTMLElement>("[data-speak]").forEach((el) => {
        const level = levelOf(Number(el.dataset.speak));
        el.style.transform = `scale(${1 + level * 0.18})`;
        el.style.opacity = String(Math.min(1, level * 4));
      });
      rootRef.current?.querySelectorAll<HTMLElement>("[data-row]").forEach((el) => {
        el.classList.toggle("is-speaking", levelOf(Number(el.dataset.row)) > 0.12);
      });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [active, levelOf]);

  const room = state.room;
  const me = state.me;
  // me first, then everyone else in the order they joined
  const members = room ? [...room.members].sort((a, b) => (a.id === me?.id ? -1 : b.id === me?.id ? 1 : 0)) : [];
  const others = members.filter((m) => m.id !== me?.id);
  const stack = (state.phase === "incoming" ? members : others.length ? others : members).slice(0, STACK);
  const extra = (state.phase === "incoming" ? members : others.length ? others : members).length - stack.length;
  const title = room?.group_name || "Group call";

  const status =
    state.phase === "incoming"
      ? `${room?.media === "video" ? "Group video call" : "Group call"} · ${room?.started_by.name || "Someone"}${members.length > 1 ? ` + ${members.length - 1}` : ""}`
      : state.phase === "joining"
        ? "Joining…"
        : state.phase === "active"
          ? state.notice
            ? state.notice
            : others.length === 0
            ? state.ringing
              ? `Ringing ${state.ringing} ${state.ringing === 1 ? "person" : "people"}…`
              : "Waiting for others to join…"
            : `${members.length} in call · ${fmtClock(now - (state.joinedAt || now))}`
          : state.notice || "Call ended";

  const miniStatus = state.notice || (others.length ? fmtClock(now - (state.joinedAt || now)) : state.ringing ? "Ringing…" : "Waiting…");
  const visible = state.phase !== "idle";
  const myHand = !!members.find((m) => m.id === me?.id)?.hand;
  const hands = members.filter((m) => m.hand).length;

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
            ref={rootRef}
            className="gcall-wrap"
            initial={{ opacity: 0, y: -36, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -28, scale: 0.94, transition: { duration: 0.2 } }}
            transition={{ type: "spring", stiffness: 340, damping: 26 }}
          >
            <motion.div
              layout
              className={`callcard gcall is-${state.phase}${mini ? " is-mini" : ""}`}
              role="dialog"
              aria-live="polite"
              aria-label={`Group call in ${title}`}
            >
              {mini ? (
                <>
                  <button type="button" className="callcard-restore" onClick={() => api.setView("pill")} aria-label={`Show group call in ${title}`} title="Show call">
                    <span className="gcall-stack">
                      {stack.slice(0, 2).map((m) => (
                        <span key={m.id} className="gcall-av is-mini">
                          <i className="gcall-speak" data-speak={m.id} />
                          <ChatAvatar name={m.name} userId={m.id} size={30} />
                        </span>
                      ))}
                      {stack.length === 0 && (
                        <span className="gcall-av is-mini">
                          <ChatAvatar name={title} group conversationId={room?.conversation_id} size={30} />
                        </span>
                      )}
                    </span>
                    <span className={`callcard-status${others.length && !state.notice ? " is-live" : ""}`}>{miniStatus}</span>
                    {hands > 0 && (
                      <span className="callcard-mini-hand" aria-label={`${hands} raised hand${hands === 1 ? "" : "s"}`}>
                        ✋{hands > 1 ? hands : ""}
                      </span>
                    )}
                    {api.chatUnread > 0 && <span className="callcard-mini-unread" aria-label={`${api.chatUnread} new messages`}>{api.chatUnread}</span>}
                    {state.screen && <MonitorUp size={14} className="callcard-mini-share" aria-label="Sharing your screen" />}
                    {state.muted && <MicOff size={14} className="callcard-mini-muted" aria-label="Muted" />}
                  </button>
                  <button type="button" className="callcard-btn is-decline" onClick={api.leave} aria-label="Leave call">
                    <HangUpIcon />
                  </button>
                </>
              ) : (
              <>
              <div className="callcard-who">
                <span className={`gcall-stack${state.phase === "incoming" ? " is-ringing" : ""}`}>
                  <AnimatePresence initial={false}>
                    {stack.map((m) => (
                      <motion.span
                        key={m.id}
                        className="gcall-av"
                        title={m.name}
                        initial={{ opacity: 0, scale: 0.4 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.4 }}
                        transition={{ type: "spring", stiffness: 420, damping: 24 }}
                      >
                        <i className="gcall-speak" data-speak={m.id} />
                        <ChatAvatar name={m.name} userId={m.id} size={34} />
                        {m.hand && state.phase === "active" && (
                          <span className="gcall-hand" aria-label={`${m.name} raised their hand`}>
                            ✋
                          </span>
                        )}
                      </motion.span>
                    ))}
                    {stack.length === 0 && (
                      <motion.span key="empty" className="gcall-av" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <ChatAvatar name={title} group conversationId={room?.conversation_id} size={34} />
                      </motion.span>
                    )}
                    {extra > 0 && (
                      <motion.span key="more" className="gcall-av gcall-more" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4 }}>
                        +{extra}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
                <div className="callcard-text">
                  <div className="callcard-name">{title}</div>
                  <div className={`callcard-status${state.phase === "active" && others.length ? " is-live" : ""}`}>
                    {state.screen && active ? `Sharing screen · ${status}` : status}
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
                      <button type="button" className="callcard-btn is-accept" onClick={() => api.join()} aria-label="Join">
                        <Phone size={20} />
                      </button>
                    </>
                  ) : (
                    <>
                      {active && <CardViewButtons onMinimize={() => api.setView("mini")} onExpand={() => api.setView("window")} />}
                      <button
                        type="button"
                        className={`callcard-btn is-list${open ? " is-open" : ""}`}
                        onClick={() => setOpen((v) => !v)}
                        disabled={!active}
                        aria-label={open ? "Hide people in the call" : "Show people in the call"}
                        aria-expanded={open}
                      >
                        <ChevronDown size={19} />
                      </button>
                      <button
                        type="button"
                        className={`callcard-btn is-mute${state.camera ? " is-on" : ""}`}
                        onClick={api.toggleCamera}
                        disabled={!active}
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
                          disabled={!active}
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
                        disabled={!active}
                        aria-label={state.muted ? "Unmute" : "Mute"}
                        aria-pressed={state.muted}
                      >
                        {state.muted ? <MicOff size={19} /> : <Mic size={19} />}
                      </button>
                      <button
                        type="button"
                        className={`callcard-btn is-mute${myHand ? " is-hand" : ""}`}
                        onClick={api.toggleHand}
                        disabled={!active}
                        aria-label={myHand ? "Lower your hand" : "Raise your hand"}
                        aria-pressed={myHand}
                        title={myHand ? "Lower hand" : "Raise hand"}
                      >
                        <Hand size={19} />
                      </button>
                      {api.canAdd && (
                        <button type="button" className="callcard-btn is-mute" onClick={api.openAdd} aria-label="Add people" title="Add people">
                          <UserPlus size={19} />
                        </button>
                      )}
                      {room && !room.guest && (
                        <button
                          type="button"
                          className="callcard-btn is-mute"
                          onClick={() => openChatPanel(room.conversation_id)}
                          disabled={!active}
                          aria-label={api.chatUnread ? `Chat, ${api.chatUnread} new` : "Chat"}
                          title="Chat"
                        >
                          <MessageSquare size={19} />
                          {api.chatUnread > 0 && <span className="callcard-badge">{api.chatUnread > 9 ? "9+" : api.chatUnread}</span>}
                        </button>
                      )}
                      <DeviceMenu current={api.devices} onPick={api.pickDevice} variant="card" mic={api.micRef} />
                      <button type="button" className="callcard-btn is-decline" onClick={api.leave} aria-label="Leave call">
                        <HangUpIcon />
                      </button>
                    </>
                  )}
                </div>
              )}
              </>
              )}
            </motion.div>

            <AnimatePresence>
              {open && active && !mini && (
                <motion.div
                  className="gcall-list"
                  initial={{ opacity: 0, y: -10, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.97, transition: { duration: 0.15 } }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                >
                  <div className="gcall-list-head">
                    In this call · {members.length}/{room?.max || 8}
                  </div>
                  <AnimatePresence initial={false}>
                    {members.map((m) => {
                      const isMe = m.id === me?.id;
                      const link = isMe ? "connected" : state.links[m.id] || "connecting";
                      return (
                        <motion.div
                          key={m.id}
                          layout
                          className={`gcall-row is-${link === "reconnecting" ? "connecting" : link}`}
                          data-row={m.id}
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 10 }}
                        >
                          <span className="gcall-av is-row">
                            <i className="gcall-speak" data-speak={m.id} />
                            <ChatAvatar name={m.name} userId={m.id} size={30} />
                          </span>
                          <span className="gcall-row-name">
                            {m.name}
                            {isMe && <em> (you)</em>}
                            {m.id === room?.host_id && <em className="gcall-host"> · Host</em>}
                          </span>
                          {api.isHost && !isMe && (
                            <span className="gcall-row-host">
                              <button type="button" onClick={() => api.hostAction("mute", m.id, m.name)} aria-label={`Mute ${m.name}`} title="Mute">
                                <MicOff size={14} />
                              </button>
                              <button type="button" className="is-remove" onClick={() => api.hostAction("remove", m.id, m.name)} aria-label={`Remove ${m.name} from the call`} title="Remove from call">
                                <UserMinus size={14} />
                              </button>
                            </span>
                          )}
                          {m.hand && (
                            <span className="gcall-row-hand" aria-label="Raised their hand" title="Raised their hand">
                              ✋
                            </span>
                          )}
                          <span className="gcall-row-state">
                            {isMe && state.muted ? (
                              <MicOff size={14} />
                            ) : link === "connecting" ? (
                              "Connecting…"
                            ) : link === "reconnecting" ? (
                              "Reconnecting…"
                            ) : link === "failed" ? (
                              "Can't connect"
                            ) : (
                              <i className="gcall-bars" aria-hidden="true">
                                <b />
                                <b />
                                <b />
                              </i>
                            )}
                            {!isMe && link === "connected" && <SignalBars level={api.qualities[m.id]} className="is-row" />}
                          </span>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
};

/* ───────── Group video: a tile per person (their camera, or their avatar), round controls ───────── */

const TileVideo: React.FC<{ stream: MediaStream | null; mirror?: boolean }> = ({ stream, mirror }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (stream) el.play().catch(() => {});
  }, [stream]);
  // sound plays through each person's hidden <audio>; the picture is muted
  return <video ref={ref} className={mirror ? "is-mirror" : undefined} autoPlay playsInline muted />;
};

const GroupVideoStage: React.FC<{
  api: GroupCallApi;
  levelOf: (id: number) => number;
  mic: React.MutableRefObject<MediaStream | null>;
  rc: RemoteControl;
}> = ({ api, levelOf, mic, rc }) => {
  const micBtn = useRef<HTMLButtonElement | null>(null);
  useMicLevel(mic, micBtn);
  const { state, streams, preview, screen } = api;
  const [now, setNow] = useState(Date.now());
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  // a soft ring on whoever is speaking; the one who speaks for a moment becomes the main tile in Auto
  const [speaker, setSpeaker] = useState<number | null>(null);
  const speakerRef = useRef<{ id: number | null; since: number }>({ id: null, since: 0 });
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      let loudest: number | null = null;
      let top = 0.12;
      rootRef.current?.querySelectorAll<HTMLElement>("[data-tile]").forEach((el) => {
        const id = Number(el.dataset.tile);
        const level = levelOf(id);
        el.classList.toggle("is-speaking", level > 0.12);
        if (level > top && id !== api.state.me?.id) (top = level), (loudest = id);
      });
      const s = speakerRef.current;
      if (loudest !== null && loudest !== s.id) {
        if (s.since === 0) s.since = performance.now();
        else if (performance.now() - s.since > 900) {
          speakerRef.current = { id: loudest, since: 0 };
          setSpeaker(loudest);
        }
      } else s.since = 0;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelOf]);

  // the layout: chosen in the call bar (remembered in this browser), the pinned tile, and the area's size
  const [choice, setChoice] = useState<LayoutChoice>(readLayoutChoice);
  const [pinned, setPinned] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setArea({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const pick = (c: LayoutChoice) => {
    setChoice(c);
    setMenu(false);
    try {
      localStorage.setItem(LAYOUT_KEY, c);
    } catch {
      /* private mode */
    }
  };
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);
  // the newest screen share leads
  const shareSince = useRef(new Map<number, number>());

  const room = state.room;
  const me = state.me;
  const sharing = (id: number) => (id === me?.id ? state.screen && !!screen : !!state.remoteScreens[id]);
  // whoever shares a screen comes first (a large tile); then everyone else, me last
  const members = room
    ? [...room.members].sort((a, b) => Number(sharing(b.id)) - Number(sharing(a.id)) || (a.id === me?.id ? 1 : b.id === me?.id ? -1 : 0))
    : [];
  const others = members.filter((m) => m.id !== me?.id);
  const presenter = others.find((m) => sharing(m.id));
  // I'm controlling this person's PC: their screen takes my mouse and keyboard (nothing else lies over it)
  const controlling = rc.role === "controller" && rc.state === "live";
  const controlled = controlling ? others.find((m) => m.id === rc.targetId && sharing(m.id)) : undefined;
  const status =
    state.notice ||
    (others.length === 0
      ? state.ringing
        ? `Ringing ${state.ringing} ${state.ringing === 1 ? "person" : "people"}…`
        : "Waiting for others to join…"
      : `${members.length} in call · ${fmtClock(now - (state.joinedAt || now))}`);
  const myHand = !!members.find((m) => m.id === me?.id)?.hand;
  for (const m of members) {
    if (sharing(m.id)) {
      if (!shareSince.current.has(m.id)) shareSince.current.set(m.id, Date.now());
    } else shareSince.current.delete(m.id);
  }
  const othersSharing = others.filter((m) => sharing(m.id)).sort((a, b) => (shareSince.current.get(b.id) || 0) - (shareSince.current.get(a.id) || 0));
  const pinnedHere = pinned !== null && members.some((m) => m.id === pinned) ? pinned : null;
  // the main tile: the PC I control, the pinned one, the newest shared screen, whoever spoke last, someone else
  const mainId =
    controlled?.id ??
    pinnedHere ??
    othersSharing[0]?.id ??
    (speaker !== null && others.some((m) => m.id === speaker) ? speaker : others[0]?.id ?? me?.id ?? null);
  const mode: LayoutMode = controlling
    ? "spotlight"
    : choice === "auto"
      ? othersSharing.length || pinnedHere !== null
        ? "sidebar"
        : "tiled"
      : choice === "tiled" && pinnedHere !== null
        ? "sidebar"
        : choice;
  // tile order: the main one first, then shared screens, then people, me last
  const order = [...members]
    .sort((a, b) => Number(b.id === mainId) - Number(a.id === mainId) || Number(sharing(b.id)) - Number(sharing(a.id)) || (a.id === me?.id ? 1 : b.id === me?.id ? -1 : 0))
    .map((m) => m.id);
  const place = placeTiles(mode, mainId, order, area.w, area.h, mode === "spotlight" ? 0 : 10);
  // the shared screen in view (the main one when it is a share): Request control asks for this one
  const viewedShare = others.find((m) => m.id === mainId && sharing(m.id)) || othersSharing[0];
  const layoutLabel: Record<LayoutChoice, string> = { auto: "Auto", tiled: "Tiled", spotlight: "Spotlight", sidebar: "Sidebar" };

  return (
    <DraggableStage
      ref={rootRef}
      expanded={state.expanded}
      className={`vstage gstage${state.expanded ? " is-full" : ""}${api.chatOpen && room ? " has-chat" : ""}`}
      ariaLabel={`Group ${room?.media === "video" ? "video " : ""}call in ${room?.group_name || "group"}`}
    >
      <div ref={areaRef} className={`gstage-area is-${mode}`}>
        {members.map((m) => {
          const mine = m.id === me?.id;
          const shares = sharing(m.id);
          const stream = mine ? (shares ? screen : preview) : streams[m.id] || null;
          const camOn = mine ? state.camera || shares : !!state.remoteCams[m.id] && !!stream && stream.getVideoTracks().length > 0;
          const link = mine ? "connected" : state.links[m.id] || "connecting";
          const rect = place.rects.get(m.id);
          const isMain = m.id === mainId && mode !== "tiled";
          const small = !!rect && rect.w < 260;
          // my own shared screen: a card, not my screen inside my screen inside my screen
          const presenting = mine && shares;
          return (
            <div
              key={m.id}
              className={`gstage-tile is-${link}${shares && camOn ? " is-screen" : ""}${m.hand ? " has-hand" : ""}${controlled?.id === m.id ? " is-rc" : ""}${isMain ? " is-main" : ""}${small ? " is-small" : ""}${rect ? "" : " is-hidden"}`}
              data-tile={m.id}
              style={rect ? { transform: `translate(${rect.x}px, ${rect.y}px)`, width: rect.w, height: rect.h } : undefined}
              onClick={(e) => {
                // a click on a small tile (sidebar, strip) makes it the main one
                if (mode === "sidebar" && !isMain && !(e.target as HTMLElement).closest("button")) setPinned(m.id);
              }}
            >
              {presenting ? (
                <div className="gstage-present">
                  <MonitorUp size={small ? 18 : 26} />
                  <b>{small ? "You're presenting" : "You're presenting to everyone"}</b>
                  {!small && (
                    <button type="button" onClick={api.toggleScreen}>
                      Stop presenting
                    </button>
                  )}
                </div>
              ) : camOn ? (
                <TileVideo stream={stream} mirror={mine && !shares} />
              ) : (
                <div className="gstage-avatar">
                  <ChatAvatar name={m.name} userId={m.id} size={small ? 44 : isMain || state.expanded ? 96 : 64} />
                </div>
              )}
              {m.hand && (
                <span className="gstage-hand" aria-label={`${mine ? "You" : m.name} raised ${mine ? "your" : "their"} hand`}>
                  ✋
                </span>
              )}
              {api.isHost && !mine && !small && (
                <span className="gstage-host">
                  <button type="button" onClick={() => api.hostAction("mute", m.id, m.name)} aria-label={`Mute ${m.name}`} title="Mute">
                    <MicOff size={15} />
                  </button>
                  <button type="button" className="is-remove" onClick={() => api.hostAction("remove", m.id, m.name)} aria-label={`Remove ${m.name} from the call`} title="Remove from call">
                    <UserMinus size={15} />
                  </button>
                </span>
              )}
              {!controlling && members.length > 1 && (
                <button
                  type="button"
                  className={`gstage-pin${pinnedHere === m.id ? " is-on" : ""}`}
                  onClick={() => setPinned(pinnedHere === m.id ? null : m.id)}
                  aria-label={pinnedHere === m.id ? `Unpin ${mine ? "yourself" : m.name}` : `Pin ${mine ? "yourself" : shares ? `${m.name}'s screen` : m.name}`}
                  title={pinnedHere === m.id ? "Unpin" : "Pin to the main view"}
                >
                  {pinnedHere === m.id ? <PinOff size={small ? 15 : 18} /> : <Pin size={small ? 15 : 18} />}
                </button>
              )}
              {controlled?.id === m.id && shares && camOn && <RemoteSurface rc={rc} video="video" />}
              <span className="gstage-label">
                {pinnedHere === m.id && <Pin size={11} />}
                {shares && <MonitorUp size={12} />}
                {mine ? (shares ? "Your screen" : "You") : shares ? `${m.name}'s screen` : m.name}
                {m.id === room?.host_id && !small && " · Host"}
                {mine && state.muted && <MicOff size={12} />}
                {!mine && link === "connecting" && " · connecting…"}
                {!mine && link === "reconnecting" && " · reconnecting…"}
                {!mine && link === "failed" && " · can't connect"}
                {!mine && link === "connected" && <SignalBars level={api.qualities[m.id]} />}
              </span>
            </div>
          );
        })}
        {place.more && (
          <button
            type="button"
            className="gstage-more"
            style={{ transform: `translate(${place.more.rect.x}px, ${place.more.rect.y}px)`, width: place.more.rect.w, height: place.more.rect.h }}
            onClick={() => {
              setPinned(null);
              pick("tiled");
            }}
            aria-label={`${place.more.count} more people: show everyone`}
          >
            <b>+{place.more.count}</b>
            <small>Show everyone</small>
          </button>
        )}
      </div>
      <div className="vstage-win">
        <button type="button" className="vstage-winbtn" onClick={() => api.setView("pill")} aria-label="Minimize call" title="Minimize">
          <Minus size={18} />
        </button>
      </div>
      <div className="vstage-top">
        <div className="vstage-name">{room?.group_name || "Group call"}</div>
        <div className={`vstage-status${others.length && !state.notice ? " is-live" : ""}`}>{status}</div>
      </div>
      {api.chatOpen && room && <InCallChat conversationId={room.conversation_id} title={room.group_name || "Group"} onClose={api.toggleChat} />}
      <ShareChip show={(state.screen || !!presenter) && !remoteChipNote(rc).text} mine={state.screen} name={presenter?.name} others={othersSharing.map((m) => m.name)} onStop={api.toggleScreen} />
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
            aria-label={state.screen ? "Stop sharing screen" : "Share screen"}
            aria-pressed={state.screen}
            data-tip={state.screen ? "Stop sharing" : "Share screen"}
          >
            {state.screen ? <MonitorOff size={20} /> : <MonitorUp size={20} />}
          </button>
        )}
        <RequestControlButton rc={rc} available={!!viewedShare} target={viewedShare ? { id: viewedShare.id, name: viewedShare.name } : undefined} />
        <button
          type="button"
          className={`vstage-btn${myHand ? " is-hand" : ""}`}
          onClick={api.toggleHand}
          aria-label={myHand ? "Lower your hand" : "Raise your hand"}
          aria-pressed={myHand}
          data-tip={myHand ? "Lower hand" : "Raise hand"}
        >
          <Hand size={20} />
        </button>
        {api.canAdd && (
          <button type="button" className="vstage-btn" onClick={api.openAdd} aria-label="Add people" data-tip="Add people">
            <UserPlus size={20} />
          </button>
        )}
        <div className="gstage-layout-wrap" ref={menuRef}>
          <button
            type="button"
            className={`vstage-btn${menu ? " is-active" : ""}`}
            onClick={() => setMenu((v) => !v)}
            aria-label={`Change layout (now ${layoutLabel[choice]})`}
            aria-haspopup="menu"
            aria-expanded={menu}
            data-tip="Change layout"
          >
            <LayoutGrid size={20} />
          </button>
          {menu && (
            <div className="gstage-layouts" role="menu" aria-label="Change layout">
              <b className="gstage-layouts-title">Change layout</b>
              {(
                [
                  ["auto", Sparkles, "Auto", "Shared screens big, people beside them"],
                  ["tiled", LayoutGrid, "Tiled", "Everyone the same size"],
                  ["spotlight", Square, "Spotlight", "Only the main screen or person"],
                  ["sidebar", PanelRight, "Sidebar", "Main view, everyone else beside it"],
                ] as const
              ).map(([key, Icon, label, hint]) => (
                <button key={key} type="button" role="menuitemradio" aria-checked={choice === key} className={choice === key ? "is-on" : ""} onClick={() => pick(key)}>
                  <Icon size={18} />
                  <span>
                    <b>{label}</b>
                    <small>{hint}</small>
                  </span>
                  {choice === key && <Check size={16} className="gstage-layouts-check" />}
                </button>
              ))}
              {pinnedHere !== null && (
                <button type="button" className="gstage-layouts-unpin" onClick={() => (setPinned(null), setMenu(false))}>
                  <PinOff size={16} />
                  <span>
                    <b>Unpin</b>
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          className={`vstage-btn${api.chatOpen ? " is-active" : ""}`}
          onClick={api.toggleChat}
          disabled={!room || !!room.guest}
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
        <button type="button" className="vstage-btn is-hangup" onClick={api.leave} aria-label="Leave call" data-tip="Leave call">
          <HangUpIcon />
        </button>
      </div>
    </DraggableStage>
  );
};
