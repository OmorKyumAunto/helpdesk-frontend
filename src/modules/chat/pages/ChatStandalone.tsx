import { useEffect } from "react";
import ChatPage from "./ChatPage";
import ChatProviders from "../ChatProviders";
import { useGetChatUnreadQuery } from "../api/chatEndPoints";

/* Full-screen messenger tab (no app sidebar), opened from the header. */
function UnreadTitle() {
  const { data } = useGetChatUnreadQuery();
  const unread = data?.data?.unread_conversations || 0;
  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) Messages · DBL Helpdesk` : "Messages · DBL Helpdesk";
  }, [unread]);
  useEffect(
    () => () => {
      document.title = "DBL IT Connect";
    },
    []
  );
  return null;
}

export default function ChatStandalone() {
  return (
    <ChatProviders>
      <UnreadTitle />
      {/* --app-vh: the real screen height under the app-wide zoom (hooks/useAppScale.ts) */}
      <div style={{ width: "100%", height: "var(--app-vh, 100dvh)", overflow: "hidden" }}>
        <ChatPage />
      </div>
    </ChatProviders>
  );
}
