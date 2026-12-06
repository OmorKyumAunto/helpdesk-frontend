/** The window event the in-app messenger (ChatPanel) listens to. */
export const OPEN_CHAT_EVENT = "hdchat:open";

/** Opens the in-app messenger, optionally on a given chat. */
export const openChatPanel = (conversationId?: number) =>
  window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT, { detail: { conversationId } }));
