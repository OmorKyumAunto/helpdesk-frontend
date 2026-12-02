import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Mic, MicOff, Phone } from "lucide-react";
import HangUpIcon from "./HangUpIcon";
import { socket } from "../../hooks/socket";
import ChatAvatar from "../chat/components/ChatAvatar";
import { playEndTone, playRingback, playRingtone, stopTones } from "./callTones";
import { connectionReport, fmtClock, getIceServers, getMicrophone, preferVoiceCodecs, releaseMicrophone, steadyPlayout, tuneOpus } from "./callMedia";
import { GroupCallProvider } from "./GroupCallProvider";
import "./CallOverlay.css";

/* One-to-one voice calls (WebRTC), ported from Amar Kotha. The audio goes directly between the two
   devices; the server (Backend/api/v1/socket/calls.js) rings the other person (their browser tabs and
   their Android phone) and passes the connection details. Mounted once by ChatProviders, so an
   incoming call rings on any page. Group calls live in GroupCallProvider, inside. */

type Phase = "idle" | "outgoing" | "incoming" | "connecting" | "active" | "ended";
type Peer = { id: number; name: string };

type CallState = {
  phase: Phase;
  callId: string | null;
  peer: Peer | null;
  conversationId: number | null;
  startedAt: number | null;
  muted: boolean;
  notice: string | null;
  reconnecting: boolean;
};

type CallApi = {
  state: CallState;
  startCall: (options: { conversationId: number; peerName: string }) => void;
  accept: () => void;
  decline: () => void;
  hangUp: () => void;
  toggleMute: () => void;
};

const IDLE: CallState = {
  phase: "idle",
  callId: null,
  peer: null,
  conversationId: null,
  startedAt: null,
  muted: false,
  notice: null,
  reconnecting: false,
};

const ENDED_TEXT: Record<string, string> = {
  declined: "Call declined",
  no_answer: "No answer",
  missed: "Missed call",
  cancelled: "Missed call",
  hangup: "Call ended",
  disconnected: "Call dropped",
  failed: "Couldn't connect. The network may be blocking calls.",
};

const CallContext = createContext<CallApi | null>(null);

/** The call controls, or null outside the signed-in app. */
export const useCall = () => useContext(CallContext);

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<CallState>(IDLE);
  const stateRef = useRef(state);
  stateRef.current = state;

  const callIdRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);
  const remoteAudio = useRef<HTMLAudioElement | null>(null);
  const levelRef = useRef(0); // remote voice level 0..1, drives the speaking ring
  const meterStop = useRef<(() => void) | null>(null);
  const endTimer = useRef<number | null>(null);
  const titleRef = useRef<{ original: string; timer: number } | null>(null);
  const attemptRef = useRef(0); // bumps on every cleanup, so late replies from a finished call are ignored
  const roleRef = useRef<"caller" | "callee" | null>(null);
  const watchRef = useRef<number[]>([]); // "still connecting" retry and give-up timers

  const signal = (data: unknown) => {
    if (callIdRef.current) socket.emit("call:signal", { call_id: callIdRef.current, data });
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

  /** Stops sound, microphone and connection; keeps the card for a moment with a note, then hides it. */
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
    pendingIce.current = [];
    callIdRef.current = null;
    if (remoteAudio.current) remoteAudio.current.srcObject = null;
    if (endTimer.current) window.clearTimeout(endTimer.current);
    if (notice) {
      if (withTone) playEndTone();
      setState((s) => ({ ...s, phase: "ended", notice, reconnecting: false }));
      endTimer.current = window.setTimeout(() => setState(IDLE), 2400);
    } else {
      setState(IDLE);
    }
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
        const level = Math.min(1, (sum / data.length) / 18);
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

  const createPeer = (iceServers: RTCIceServer[], stream: MediaStream) => {
    const pc = new RTCPeerConnection({ iceServers });
    pc.onicecandidate = (e) => {
      if (e.candidate) signal({ type: "ice", candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const remote = e.streams[0] || new MediaStream([e.track]);
      steadyPlayout(e.receiver);
      if (remoteAudio.current) {
        remoteAudio.current.srcObject = remote;
        remoteAudio.current.play().catch(() => {});
      }
      if (!meterStop.current) startMeter(remote);
    };
    // connectionState where supported, the ICE state otherwise (older browsers)
    const onState = () => {
      const conn = pc.connectionState;
      const ice = pc.iceConnectionState;
      if (conn === "connected" || ice === "connected" || ice === "completed") {
        clearWatch();
        setState((s) => (s.phase === "connecting" ? { ...s, phase: "active", startedAt: Date.now(), reconnecting: false, notice: null } : { ...s, reconnecting: false }));
      } else if (conn === "disconnected" || ice === "disconnected") {
        setState((s) => ({ ...s, reconnecting: true }));
      } else if (conn === "failed" || ice === "failed") {
        if (pcRef.current === pc) void giveUp("failed");
      }
    };
    pc.onconnectionstatechange = onState;
    pc.oniceconnectionstatechange = onState;
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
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
    if (callIdRef.current) socket.emit("call:end", { call_id: callIdRef.current, reason: "failed" });
    cleanup("Couldn't connect. The network may be blocking calls.");
  };

  /** New network paths on the same call (the caller offers again; the other side answers as usual). */
  const restartIce = async () => {
    const pc = pcRef.current;
    if (!pc || roleRef.current !== "caller" || pc.signalingState !== "stable") return;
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

  /** The first call asks for the microphone; if that takes a moment, say so instead of looking stuck. */
  const getMicrophoneWithHint = async () => {
    const hint = window.setTimeout(
      () => setState((s) => ({ ...s, notice: "Allow the microphone in your browser to continue" })),
      1500,
    );
    try {
      return await getMicrophone();
    } finally {
      window.clearTimeout(hint);
    }
  };

  /* ── Actions ── */

  const startCall: CallApi["startCall"] = async ({ conversationId, peerName }) => {
    if (stateRef.current.phase !== "idle" && stateRef.current.phase !== "ended") return;
    if (endTimer.current) window.clearTimeout(endTimer.current);
    setState({ ...IDLE, phase: "outgoing", peer: { id: 0, name: peerName }, conversationId, notice: "Starting…" });
    const attempt = attemptRef.current;
    let stream: MediaStream;
    try {
      stream = await getMicrophoneWithHint();
    } catch {
      if (attempt === attemptRef.current) cleanup("Microphone blocked. Allow it in the browser to call.", false);
      return;
    }
    if (attempt !== attemptRef.current) {
      releaseMicrophone(stream); // cancelled while the browser asked for the microphone
      return;
    }
    localRef.current = stream;
    setState((s) => ({ ...s, notice: "Starting…" }));
    socket.timeout(8000).emit(
      "call:invite",
      { conversation_id: conversationId },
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
        setState((s) => ({ ...s, callId: res.call_id!, peer: res.callee || s.peer, notice: null }));
        playRingback();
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
    let stream: MediaStream;
    try {
      stream = await getMicrophoneWithHint();
    } catch {
      if (attempt !== attemptRef.current) return;
      socket.emit("call:decline", { call_id: s.callId });
      cleanup("Microphone blocked. Allow it in the browser to answer.", false);
      return;
    }
    try {
      setState((prev) => ({ ...prev, notice: null }));
      const iceServers = await getIceServers();
      if (attempt !== attemptRef.current) {
        releaseMicrophone(stream); // the caller gave up meanwhile
        return;
      }
      localRef.current = stream;
      roleRef.current = "callee";
      createPeer(iceServers, stream); // ready before the caller's offer can arrive
      socket.timeout(8000).emit("call:accept", { call_id: s.callId }, (err: unknown, res?: { ok: boolean; message?: string }) => {
        if (attempt !== attemptRef.current) return;
        if (err || !res?.ok) cleanup(res?.message || "This call is no longer available.", false);
        else watchConnecting();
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

  const toggleMute = () => {
    const stream = localRef.current;
    if (!stream) return;
    const muted = !stateRef.current.muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    setState((s) => ({ ...s, muted }));
  };

  /* ── Server events ── */

  useEffect(() => {
    const onIncoming = (p: { call_id: string; conversation_id: number; caller: Peer }) => {
      const phase = stateRef.current.phase;
      if (phase !== "idle" && phase !== "ended") return;
      if (endTimer.current) window.clearTimeout(endTimer.current);
      callIdRef.current = p.call_id;
      setState({ ...IDLE, phase: "incoming", callId: p.call_id, peer: p.caller, conversationId: p.conversation_id });
      playRingtone();
      flashTitle(`📞 ${p.caller.name} is calling…`);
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
        const pc = createPeer(iceServers, localRef.current);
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

    const onSignal = async (p: { call_id: string; data: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }) => {
      if (p.call_id !== callIdRef.current) return;
      const pc = pcRef.current;
      if (!pc) return;
      const { data } = p;
      try {
        if (data.type === "offer" && data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          await flushIce();
          preferVoiceCodecs(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(tuneOpus(answer));
          signal({ type: "answer", sdp: pc.localDescription });
        } else if (data.type === "answer" && data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          await flushIce();
        } else if (data.type === "ice" && data.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
          else pendingIce.current.push(data.candidate);
        }
      } catch {
        socket.emit("call:end", { call_id: p.call_id });
        cleanup("Couldn't connect the call.");
      }
    };

    const onEnded = (p: { call_id: string; reason: string }) => {
      if (p.call_id !== callIdRef.current) return;
      const s = stateRef.current;
      const base = ENDED_TEXT[p.reason] || "Call ended";
      cleanup(s.phase === "active" && s.startedAt ? `${base} · ${fmtClock(Date.now() - s.startedAt)}` : base);
    };

    const onHandled = (p: { call_id: string }) => {
      if (p.call_id === callIdRef.current && stateRef.current.phase === "incoming") cleanup(null);
    };

    // The audio keeps flowing when only the live connection drops, so the call waits for it to come
    // back (the server holds the call for 20 seconds) instead of ending at once.
    const onDisconnect = () => {
      if (!callIdRef.current) return;
      if (stateRef.current.phase === "incoming") return cleanup(null); // still rings on other devices
      setState((s) => ({ ...s, reconnecting: true }));
    };

    const onConnect = () => {
      const callId = callIdRef.current;
      if (!callId || stateRef.current.phase === "incoming") return;
      const attempt = attemptRef.current;
      socket.timeout(8000).emit("call:resume", { call_id: callId }, (err: unknown, res?: { ok: boolean }) => {
        if (attempt !== attemptRef.current) return;
        if (err || !res?.ok) return cleanup("Call dropped");
        setState((s) => ({ ...s, reconnecting: false }));
        void restartIce(); // new network paths in case this device changed networks
      });
    };

    const onPeerReconnecting = (p: { call_id: string }) => {
      if (p.call_id === callIdRef.current) setState((s) => ({ ...s, reconnecting: true }));
    };

    const onPeerResumed = (p: { call_id: string }) => {
      if (p.call_id !== callIdRef.current) return;
      setState((s) => ({ ...s, reconnecting: false }));
      void restartIce(); // only the caller offers again; the other side answers as usual
    };

    socket.on("call:incoming", onIncoming);
    socket.on("call:accepted", onAccepted);
    socket.on("call:signal", onSignal);
    socket.on("call:ended", onEnded);
    socket.on("call:handled", onHandled);
    socket.on("call:peer-reconnecting", onPeerReconnecting);
    socket.on("call:peer-resumed", onPeerResumed);
    socket.on("disconnect", onDisconnect);
    socket.on("connect", onConnect);
    return () => {
      socket.off("call:incoming", onIncoming);
      socket.off("call:accepted", onAccepted);
      socket.off("call:signal", onSignal);
      socket.off("call:ended", onEnded);
      socket.off("call:handled", onHandled);
      socket.off("call:peer-reconnecting", onPeerReconnecting);
      socket.off("call:peer-resumed", onPeerResumed);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", onConnect);
    };
    // handlers read live values through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const api = useMemo<CallApi>(
    () => ({ state, startCall, accept, decline, hangUp, toggleMute }),
    // the actions read live values through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state],
  );

  return (
    <CallContext.Provider value={api}>
      <GroupCallProvider>{children}</GroupCallProvider>
      <audio ref={remoteAudio} autoPlay playsInline />
      {createPortal(<CallCard api={api} levelRef={levelRef} />, document.body)}
    </CallContext.Provider>
  );
};

/* ───────── The floating call card ───────── */

const CallCard: React.FC<{ api: CallApi; levelRef: React.MutableRefObject<number> }> = ({ api, levelRef }) => {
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
  const status =
    state.phase === "incoming"
      ? "Incoming voice call"
      : state.phase === "outgoing"
        ? state.notice || "Calling…"
        : state.phase === "connecting"
          ? state.notice || "Connecting…"
          : state.phase === "active"
            ? state.reconnecting
              ? "Reconnecting…"
              : fmtClock(now - (state.startedAt || now))
            : state.notice || "Call ended";

  return (
    <div className="callcard-dock">
    <AnimatePresence>
      {visible && (
        <motion.div
          layout
          className={`callcard is-${state.phase}`}
          role="dialog"
          aria-live="polite"
          aria-label={`Voice call with ${state.peer?.name || "user"}`}
          initial={{ opacity: 0, y: -36, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -28, scale: 0.94, transition: { duration: 0.2 } }}
          transition={{ type: "spring", stiffness: 340, damping: 26 }}
        >
          <div className="callcard-who">
            <span className="callcard-av">
              {ringing && (
                <>
                  <i className="callcard-pulse" />
                  <i className="callcard-pulse is-late" />
                </>
              )}
              {state.phase === "active" && <span ref={ringRef} className="callcard-level" />}
              <ChatAvatar name={state.peer?.name} size={44} />
            </span>
            <div className="callcard-text">
              <div className="callcard-name">{state.peer?.name || "Voice call"}</div>
              <div className={`callcard-status${state.phase === "active" && !state.reconnecting ? " is-live" : ""}`}>{status}</div>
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
                    <Phone size={20} />
                  </button>
                </>
              ) : (
                <>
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
                  <button type="button" className="callcard-btn is-decline" onClick={api.hangUp} aria-label="Hang up">
                    <HangUpIcon />
                  </button>
                </>
              )}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
};
