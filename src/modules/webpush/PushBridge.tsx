import { useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { openChatPanel } from "../chat/utils/openChat";
import { pickUpCall } from "../calls/pickup";
import { syncPush } from "./webPush";

let openedFromLink = false;

/** Opens what a tapped notification is about: a call's answer screen, a chat, or a page. */
const useOpen = () => {
  const navigate = useNavigate();
  return useCallback(
    (url: string) => {
      const u = new URL(url, window.location.origin);
      const call = u.searchParams.get("call");
      const chat = Number(u.searchParams.get("chat"));
      if (call) pickUpCall(call, u.searchParams.get("answer") === "1");
      else if (chat) openChatPanel(chat);
      else navigate(u.pathname + u.search);
    },
    [navigate]
  );
};

/**
 * "… is calling you" notifications still on screen while DBL Connect is in front: take them away and
 * ring here instead (the call screen asks the server whether each call still rings). A browser that
 * opens later doesn't hear about a call that was already ringing, so this also catches opening the
 * app from its icon instead of from the notification.
 */
const adoptCallNotifications = async () => {
  if (document.visibilityState !== "visible") return;
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (!reg) return;
  const shown = await reg.getNotifications().catch(() => [] as Notification[]);
  shown
    .filter((n) => n.data?.kind === "call")
    .forEach((n) => {
      n.close();
      if (n.data.call_id && (!n.data.expires_at || n.data.expires_at > Date.now())) pickUpCall(String(n.data.call_id));
    });
};

/**
 * Notifications on the website, behind the scenes (no UI): keeps this browser registered for
 * pushes once the person is known, and opens what a tapped notification points at, both when
 * a DBL Connect window was already open (a message from public/push-sw.js) and when the tap
 * opened a new one (/?chat=<id>, /?call=<id>).
 */
export default function PushBridge({ employeeId }: { employeeId?: string }) {
  const open = useOpen();

  useEffect(() => {
    if (employeeId) syncPush(employeeId);
  }, [employeeId]);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "dbl-push-open" && typeof e.data.url === "string") open(e.data.url);
      if (e.data?.type === "dbl-push-shown" && e.data.kind === "call") void adoptCallNotifications();
    };
    const onVisible = () => void adoptCallNotifications();
    sw.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onVisible);
    const first = window.setTimeout(onVisible, 1500); // the call screens are listening by then
    return () => {
      sw.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearTimeout(first);
    };
  }, [open]);

  useEffect(() => {
    if (openedFromLink) return;
    const params = new URLSearchParams(window.location.search);
    const chat = Number(params.get("chat"));
    const call = params.get("call");
    if (!chat && !call) return;
    openedFromLink = true;
    const answer = params.get("answer") === "1";
    ["chat", "call", "answer"].forEach((k) => params.delete(k));
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : ""));
    // the messenger and the call screens start listening once the layout is up
    setTimeout(() => (call ? pickUpCall(call, answer) : openChatPanel(chat)), 800);
  }, []);

  return null;
}
