import { useEffect, useRef, useState } from "react";

/* How good a call's connection is, read from the connection's own numbers every 2 seconds:
   the round trip time of the network path in use, and how many incoming packets were lost.
   The phone app uses the same thresholds.

     3 Good          round trip under 0.30 s and under 3 % lost
     2 Fair          round trip under 0.60 s and under 10 % lost
     1 Poor          anything worse
     0 Reconnecting  nothing arrived in the last 2 seconds, or the path is down */

export type Quality = 0 | 1 | 2 | 3;

export const QUALITY_TEXT: Record<Quality, string> = { 3: "Good", 2: "Fair", 1: "Poor", 0: "Reconnecting" };

type Counters = { lost: number; received: number };

/** One reading: [prev] holds the packet counters of the previous one (updated here). */
export const readQuality = async (pc: RTCPeerConnection, prev: { current: Counters | null }): Promise<Quality | null> => {
  if (pc.connectionState === "closed") return null;
  if (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed") return 0;
  const stats = await pc.getStats();
  let pairId: string | undefined;
  stats.forEach((r) => {
    if (r.type === "transport" && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId;
  });
  let rtt: number | null = null;
  let remoteRtt: number | null = null;
  let lost = 0;
  let received = 0;
  stats.forEach((r) => {
    if (r.type === "candidate-pair" && (pairId ? r.id === pairId : r.nominated && r.state === "succeeded")) {
      if (typeof r.currentRoundTripTime === "number") rtt = r.currentRoundTripTime;
    } else if (r.type === "inbound-rtp") {
      lost += Math.max(0, Number(r.packetsLost) || 0);
      received += Number(r.packetsReceived) || 0;
    } else if (r.type === "remote-inbound-rtp" && typeof r.roundTripTime === "number") {
      remoteRtt = Math.max(remoteRtt ?? 0, r.roundTripTime);
    }
  });
  const before = prev.current;
  prev.current = { lost, received };
  if (!before) return null; // the first reading only sets the counters
  const gotNow = received - before.received;
  const lostNow = Math.max(0, lost - before.lost);
  if (gotNow <= 0) return 0;
  const loss = lostNow / (lostNow + gotNow);
  const trip: number = rtt ?? remoteRtt ?? 0;
  if (trip < 0.3 && loss < 0.03) return 3;
  if (trip < 0.6 && loss < 0.1) return 2;
  return 1;
};

const EVERY_MS = 2000;

/** The quality of each connection [getPcs] returns (by person id), while [active]. */
export const useConnectionQualities = (getPcs: () => Map<number, RTCPeerConnection>, active: boolean) => {
  const [levels, setLevels] = useState<Record<number, Quality>>({});
  const getRef = useRef(getPcs);
  getRef.current = getPcs;
  useEffect(() => {
    if (!active) {
      setLevels({});
      return;
    }
    const counters = new Map<RTCPeerConnection, { current: Counters | null }>();
    let stopped = false;
    const tick = async () => {
      const pcs = getRef.current();
      const next: Record<number, Quality> = {};
      await Promise.all(
        [...pcs].map(async ([id, pc]) => {
          let c = counters.get(pc);
          if (!c) counters.set(pc, (c = { current: null }));
          try {
            const q = await readQuality(pc, c);
            if (q !== null) next[id] = q;
          } catch {
            // a connection that just closed
          }
        })
      );
      if (stopped) return;
      setLevels((old) => {
        const keys = Object.keys(next);
        const same = keys.length === Object.keys(old).length && keys.every((k) => old[Number(k)] === next[Number(k)]);
        return same ? old : next;
      });
    };
    void tick();
    const t = window.setInterval(() => void tick(), EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [active]);
  return levels;
};

/** The quality of one connection (a one-to-one call), or null before the first reading. */
export const useConnectionQuality = (getPc: () => RTCPeerConnection | null, active: boolean): Quality | null => {
  const levels = useConnectionQualities(() => {
    const pc = getPc();
    return pc ? new Map([[0, pc]]) : new Map();
  }, active);
  return levels[0] ?? null;
};
