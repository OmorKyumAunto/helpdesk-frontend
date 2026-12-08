import { useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { openChatPanel } from "../chat/utils/openChat";
import { syncPush } from "./webPush";

let openedFromLink = false;

/** Opens what a tapped notification is about: a chat in the messenger, or a page. */
const useOpen = () => {
  const navigate = useNavigate();
  return useCallback(
    (url: string) => {
      const u = new URL(url, window.location.origin);
      const chat = Number(u.searchParams.get("chat"));
      if (chat) openChatPanel(chat);
      else navigate(u.pathname + u.search);
    },
    [navigate]
  );
};

/**
 * Notifications on the website, behind the scenes (no UI): keeps this browser registered for
 * pushes once the person is known, and opens what a tapped notification points at, both when
 * a DBL Connect window was already open (a message from public/push-sw.js) and when the tap
 * opened a new one (/?chat=<id>).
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
    };
    sw.addEventListener("message", onMessage);
    return () => sw.removeEventListener("message", onMessage);
  }, [open]);

  useEffect(() => {
    if (openedFromLink) return;
    const params = new URLSearchParams(window.location.search);
    const chat = Number(params.get("chat"));
    if (!chat) return;
    openedFromLink = true;
    params.delete("chat");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : ""));
    // the messenger starts listening once the layout is up
    setTimeout(() => openChatPanel(chat), 800);
  }, []);

  return null;
}
