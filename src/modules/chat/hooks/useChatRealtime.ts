import { useEffect, useRef } from "react";
import { socket } from "../../../hooks/socket";
import { useAppDispatch } from "../../../app/store/store";
import { store } from "../../../app/store/store";
import { chatEndPoint } from "../api/chatEndPoints";
import {
  applyReceipt,
  messageDeleted,
  messageEdited,
  setConnected,
  setPhoto,
  setReactions,
  setTyping,
  updatePresence,
  upsertMessage,
} from "../store/chatSlice";
import { IChatMessage, IPin, IReaction, IReceipt } from "../types/chatTypes";
import { playMessagePing } from "../utils/chatSound";
import { isChatMuted } from "../utils/mute";

/* Listens to the live chat events once per tab and keeps the Redux state and the RTK Query
   caches (inbox, unread count, open conversation) up to date. */
export const useChatRealtime = (myId: number | null) => {
  const dispatch = useAppDispatch();
  const myIdRef = useRef(myId);
  myIdRef.current = myId;

  useEffect(() => {
    let inboxTimer: number | null = null;
    const refreshInbox = () => {
      if (inboxTimer) window.clearTimeout(inboxTimer);
      inboxTimer = window.setTimeout(() => {
        dispatch(chatEndPoint.util.invalidateTags(["chat_inbox", "chat_unread"]));
      }, 250);
    };

    const onMessage = ({ message }: { message: IChatMessage }) => {
      dispatch(upsertMessage({ message, onlyIfLoaded: true }));
      if (message.sender_id) dispatch(setTyping({ conversation_id: message.conversation_id, user_id: message.sender_id, name: "", typing: false }));
      refreshInbox();
      if (message.kind === "system") {
        dispatch(chatEndPoint.util.invalidateTags([{ type: "chat_conversation", id: message.conversation_id }]));
      }
      if (message.kind === "call") dispatch(chatEndPoint.util.invalidateTags(["chat_calls"]));
      const mine = message.sender_id === myIdRef.current;
      const looking = store.getState().chat.activeConversationId === message.conversation_id && document.visibilityState === "visible";
      const isMessage = message.kind === "text" || message.kind === "voice" || message.kind === "file";
      // (a chat I muted makes no sound)
      if (!mine && isMessage && !looking && !isChatMuted(message.conversation_id)) playMessagePing();
    };

    const onReceipt = (r: IReceipt) => {
      dispatch(applyReceipt(r));
      if (r.user_id === myIdRef.current) refreshInbox(); // read on another tab or device
    };
    const onTyping = (p: { conversation_id: number; user_id: number; name: string; typing: boolean }) => dispatch(setTyping(p));
    const onDeleted = (p: { conversation_id: number; message_id: number }) => {
      dispatch(messageDeleted(p));
      refreshInbox();
    };
    const onReaction = (p: { conversation_id: number; message_id: number; reactions: IReaction[] }) => dispatch(setReactions(p));
    const onEdited = (p: { conversation_id: number; message: IChatMessage }) => {
      dispatch(messageEdited(p.message));
      refreshInbox();
    };
    // the pinned bar of an open chat follows at once
    const onPins = (p: { conversation_id: number; pins: IPin[] }) =>
      dispatch(
        chatEndPoint.util.updateQueryData("getChatConversation", p.conversation_id, (draft) => {
          if (draft.data) draft.data.pins = p.pins;
        })
      );
    const onChanged = (p: { conversation_id: number }) => {
      refreshInbox();
      dispatch(chatEndPoint.util.invalidateTags([{ type: "chat_conversation", id: p.conversation_id }]));
    };
    const onPresence = (p: { user_id: number; online: boolean; state?: string; last_seen_at?: string | null }) => dispatch(updatePresence(p));
    // someone changed or removed their photo: their face updates wherever it is on screen
    const onPhoto = (p: { user_id: number; employee_id?: string | null; photo: string | null }) => {
      if (p && p.user_id) dispatch(setPhoto({ user_id: Number(p.user_id), photo: p.photo || null, employee_id: p.employee_id ?? null }));
    };
    const onConnect = () => {
      dispatch(setConnected(true));
      refreshInbox();
      const active = store.getState().chat.activeConversationId;
      if (active) dispatch(chatEndPoint.util.invalidateTags([{ type: "chat_conversation", id: active }]));
    };
    const onDisconnect = () => dispatch(setConnected(false));

    socket.on("chat:message", onMessage);
    socket.on("chat:receipt", onReceipt);
    socket.on("chat:typing", onTyping);
    socket.on("chat:message-deleted", onDeleted);
    socket.on("chat:reaction", onReaction);
    socket.on("chat:message-edited", onEdited);
    socket.on("chat:pins", onPins);
    socket.on("chat:conversation-changed", onChanged);
    socket.on("presence:update", onPresence);
    socket.on("chat:photo", onPhoto);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) dispatch(setConnected(true));
    return () => {
      if (inboxTimer) window.clearTimeout(inboxTimer);
      socket.off("chat:message", onMessage);
      socket.off("chat:receipt", onReceipt);
      socket.off("chat:typing", onTyping);
      socket.off("chat:message-deleted", onDeleted);
      socket.off("chat:reaction", onReaction);
      socket.off("chat:message-edited", onEdited);
      socket.off("chat:pins", onPins);
      socket.off("chat:conversation-changed", onChanged);
      socket.off("presence:update", onPresence);
      socket.off("chat:photo", onPhoto);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [dispatch]);
};
