import React, { useEffect, useRef } from "react";
import { socket } from "../../hooks/socket";
import { useAppDispatch, useAppSelector } from "../../app/store/store";
import { CallProvider } from "../calls/CallProvider";
import { useGetChatMeQuery } from "./api/chatEndPoints";
import { useChatRealtime } from "./hooks/useChatRealtime";
import { resetChat } from "./store/chatSlice";
import { resetPhotoLookups } from "./utils/photos";
import { resetFileState } from "./utils/files";
import ChatPanel from "./ChatPanel";

/* Opens the live connection while someone is signed in, keeps chat state in sync and mounts the
   call cards, so messages and incoming calls reach every page of the app (and the chat tab). */
const ChatProviders: React.FC<{ children: React.ReactNode; launcher?: boolean }> = ({ children, launcher = false }) => {
  const dispatch = useAppDispatch();
  const token = useAppSelector((s) => s.userSlice.token);
  const { data: meRes } = useGetChatMeQuery(undefined, { skip: !token });

  useChatRealtime(meRes?.data?.id ?? null);

  // the sign-in this page last ran with: a different one (signed out, or someone else signed in) stops the
  // files still on their way and forgets the file links and local copies of the one before
  const lastToken = useRef(token);
  useEffect(() => {
    if (lastToken.current && lastToken.current !== token) resetFileState();
    lastToken.current = token;
  }, [token]);

  useEffect(() => {
    if (!token) {
      socket.disconnect();
      dispatch(resetChat());
      resetPhotoLookups();
      return;
    }
    // a new login replaces the old connection
    if (socket.connected) socket.disconnect();
    socket.connect();
    // a refused login is left to the API's own session check (it signs the user out);
    // anything else (server restarting, network) is retried
    let retry: number | null = null;
    const onConnectError = (err: Error) => {
      if (err.message === "not_signed_in") return;
      if (retry) window.clearTimeout(retry);
      retry = window.setTimeout(() => {
        if (!socket.connected) socket.connect();
      }, 5000);
    };
    socket.on("connect_error", onConnectError);
    return () => {
      if (retry) window.clearTimeout(retry);
      socket.off("connect_error", onConnectError);
    };
  }, [token, dispatch]);

  return (
    <CallProvider>
      {children}
      {launcher && token && <ChatPanel />}
    </CallProvider>
  );
};

export default ChatProviders;
