import { useEffect, useState } from "react";
import { socket } from "../../../hooks/socket";
import { useAppDispatch } from "../../../app/store/store";
import { setPresence } from "../store/chatSlice";

type PresenceAnswer = { ok?: boolean; online?: number[]; states?: Record<number, string>; last_seen?: Record<number, string | null> };

/** Asks the server who of these people is active, away or in a call right now (and when the others were last seen):
    when the list changes and after every reconnect. Live changes then arrive as presence:update. */
export const usePresence = (ids: (number | null | undefined)[]) => {
  const dispatch = useAppDispatch();
  const key = [...new Set(ids.filter((id): id is number => !!id))].sort((a, b) => a - b).join(",");

  useEffect(() => {
    if (!key) return;
    const asked = key.split(",").map(Number);
    const ask = () =>
      socket.emit("presence:query", { user_ids: asked }, (res: PresenceAnswer) => {
        if (res?.ok) dispatch(setPresence({ online: res.online || [], states: res.states || {}, last_seen: res.last_seen || {}, asked }));
      });
    if (socket.connected) ask();
    socket.on("connect", ask);
    return () => {
      socket.off("connect", ask);
    };
  }, [key, dispatch]);
};

/** Re-renders every `ms` so texts like "Last seen 4 min ago" stay current. */
export const useNow = (ms = 30000, enabled = true) => {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const t = window.setInterval(() => setNow((n) => n + 1), ms);
    return () => window.clearInterval(t);
  }, [ms, enabled]);
};
