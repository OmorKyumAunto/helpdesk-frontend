import { api } from "../../../app/api/api";
import { HTTPResponse } from "../../../app/types/commonTypes";
import {
  ICallHistoryItem,
  IChatMessage,
  IChatPerson,
  IConversation,
  IConversationDetails,
  IMessageReceipts,
  IMessagesPage,
  IPin,
  IReaction,
  IReceipt,
  IUnreadCount,
} from "../types/chatTypes";

/* /api/v1/chat/* — live updates arrive over the socket (see hooks/useChatRealtime.ts),
   which invalidates these tags. */
const convTag = (id: number) => [{ type: "chat_conversation" as const, id }];

/** How many chats one page of the list holds. */
export const INBOX_PAGE = 10;
export type InboxArgs = { limit: number; archived?: boolean; filter?: "unread" | "groups"; search?: string };
const inboxTags = ["chat_inbox" as const, "chat_unread" as const];

export const chatEndPoint = api.injectEndpoints({
  endpoints: (build) => ({
    getChatMe: build.query<HTTPResponse<IChatPerson>, void>({
      query: () => ({ url: "/chat/me" }),
    }),

    // The chat list: the first `limit` chats (10, and 10 more as the list is scrolled), filtered and
    // searched on the server; has_more tells whether there are more. A live update refetches only these.
    getChatInbox: build.query<HTTPResponse<IConversation[]> & { has_more?: boolean }, InboxArgs>({
      query: ({ archived, limit, filter, search }) => ({
        url: "/chat/conversations",
        params: { limit, ...(archived ? { archived: 1 } : {}), ...(filter ? { filter } : {}), ...(search ? { search } : {}) },
      }),
      providesTags: ["chat_inbox"],
    }),

    getChatUnread: build.query<HTTPResponse<IUnreadCount>, void>({
      query: () => ({ url: "/chat/unread-count" }),
      providesTags: ["chat_unread"],
    }),

    getChatConversation: build.query<HTTPResponse<IConversationDetails>, number>({
      query: (id) => ({ url: `/chat/conversations/${id}` }),
      providesTags: (_r, _e, id) => convTag(id),
    }),

    getChatContacts: build.query<HTTPResponse<IChatPerson[]>, { search?: string; limit?: number }>({
      query: ({ search = "", limit = 30 }) => ({ url: "/chat/contacts", params: { search, limit } }),
      keepUnusedDataFor: 30,
    }),

    // fromId: everything from that message up to beforeId (to jump to a pinned or found message)
    getChatMessages: build.query<
      HTTPResponse<IMessagesPage>,
      { conversationId: number; beforeId?: number; afterId?: number; fromId?: number; limit?: number }
    >({
      query: ({ conversationId, beforeId, afterId, fromId, limit = 30 }) => ({
        url: `/chat/conversations/${conversationId}/messages`,
        params: {
          limit,
          ...(beforeId ? { before_id: beforeId } : {}),
          ...(afterId ? { after_id: afterId } : {}),
          ...(fromId ? { from_id: fromId } : {}),
        },
      }),
      keepUnusedDataFor: 0,
    }),

    // texts in one chat containing q (newest first)
    searchChatMessages: build.query<HTTPResponse<IMessagesPage>, { conversationId: number; q: string; beforeId?: number }>({
      query: ({ conversationId, q, beforeId }) => ({
        url: `/chat/conversations/${conversationId}/search`,
        params: { q, limit: 30, ...(beforeId ? { before_id: beforeId } : {}) },
      }),
      keepUnusedDataFor: 0,
    }),

    // who has read / received one of my messages
    getChatReceipts: build.query<HTTPResponse<IMessageReceipts>, number>({
      query: (id) => ({ url: `/chat/messages/${id}/receipts` }),
      keepUnusedDataFor: 0,
    }),

    // my calls, newest first (filter "missed" for the ones I missed); beforeId for older ones
    getCallHistory: build.query<HTTPResponse<{ items: ICallHistoryItem[]; has_more: boolean }>, { filter?: "missed"; beforeId?: number }>({
      query: ({ filter, beforeId }) => ({
        url: "/chat/calls",
        params: { limit: 30, ...(filter ? { filter } : {}), ...(beforeId ? { before_id: beforeId } : {}) },
      }),
      providesTags: ["chat_calls"],
    }),

    // my own text, within a day of sending it
    editChatMessage: build.mutation<HTTPResponse<IChatMessage>, { id: number; body: string }>({
      query: ({ id, body }) => ({ url: `/chat/messages/${id}`, method: "PUT", body: { body } }),
      invalidatesTags: inboxTags,
    }),

    // pin (up to 3 per chat, the oldest goes) or unpin
    pinChatMessage: build.mutation<HTTPResponse<{ conversation_id: number; pins: IPin[] }>, { id: number; pinned: boolean }>({
      query: ({ id, pinned }) => ({ url: `/chat/messages/${id}/pin`, method: pinned ? "PUT" : "DELETE" }),
    }),

    // forward_of: the id of the message being forwarded (the server copies its text and marks it "Forwarded");
    // reply_to: the id of the message this one answers
    sendChatMessage: build.mutation<
      HTTPResponse<IChatMessage>,
      { conversationId: number; body: string; client_id?: string; forward_of?: number; reply_to?: number }
    >({
      query: ({ conversationId, ...body }) => ({ url: `/chat/conversations/${conversationId}/messages`, method: "POST", body }),
      invalidatesTags: inboxTags,
    }),

    // a recorded voice message: the recording in "file", with duration_ms, waveform, client_id and reply_to
    sendChatVoice: build.mutation<HTTPResponse<IChatMessage>, { conversationId: number; form: FormData }>({
      query: ({ conversationId, form }) => ({ url: `/chat/conversations/${conversationId}/voice`, method: "POST", body: form }),
      invalidatesTags: inboxTags,
    }),

    // my reaction: an emoji sets or replaces it, null takes it away
    reactChatMessage: build.mutation<HTTPResponse<{ message_id: number; reactions: IReaction[] }>, { id: number; emoji: string | null }>({
      query: ({ id, emoji }) =>
        emoji ? { url: `/chat/messages/${id}/reaction`, method: "PUT", body: { emoji } } : { url: `/chat/messages/${id}/reaction`, method: "DELETE" },
    }),

    openDirectChat: build.mutation<HTTPResponse<IConversationDetails>, number>({
      query: (userId) => ({ url: "/chat/direct", method: "POST", body: { user_id: userId } }),
    }),

    createChatGroup: build.mutation<HTTPResponse<IConversationDetails>, { title: string; member_ids: number[] }>({
      query: (body) => ({ url: "/chat/groups", method: "POST", body }),
      invalidatesTags: inboxTags,
    }),

    renameChatGroup: build.mutation<HTTPResponse<IConversationDetails>, { id: number; title: string }>({
      query: ({ id, title }) => ({ url: `/chat/groups/${id}`, method: "PUT", body: { title } }),
      invalidatesTags: (_r, _e, a) => [...inboxTags, ...convTag(a.id)],
    }),

    addChatGroupMembers: build.mutation<HTTPResponse<IConversationDetails>, { id: number; user_ids: number[] }>({
      query: ({ id, user_ids }) => ({ url: `/chat/groups/${id}/members`, method: "POST", body: { user_ids } }),
      invalidatesTags: (_r, _e, a) => [...inboxTags, ...convTag(a.id)],
    }),

    removeChatGroupMember: build.mutation<HTTPResponse<IConversationDetails>, { id: number; userId: number }>({
      query: ({ id, userId }) => ({ url: `/chat/groups/${id}/members/${userId}`, method: "DELETE" }),
      invalidatesTags: (_r, _e, a) => [...inboxTags, ...convTag(a.id)],
    }),

    setChatGroupAdmin: build.mutation<HTTPResponse<IConversationDetails>, { id: number; userId: number; is_admin: boolean }>({
      query: ({ id, userId, is_admin }) => ({ url: `/chat/groups/${id}/members/${userId}`, method: "PUT", body: { is_admin } }),
      invalidatesTags: (_r, _e, a) => convTag(a.id),
    }),

    leaveChatGroup: build.mutation<HTTPResponse<{ conversation_id: number }>, number>({
      query: (id) => ({ url: `/chat/groups/${id}/leave`, method: "POST" }),
      invalidatesTags: (_r, _e, id) => [...inboxTags, ...convTag(id)],
    }),

    markChatRead: build.mutation<HTTPResponse<IReceipt>, { id: number; lastReadMessageId?: number }>({
      query: ({ id, lastReadMessageId }) => ({
        url: `/chat/conversations/${id}/read`,
        method: "POST",
        body: lastReadMessageId ? { last_read_message_id: lastReadMessageId } : {},
      }),
      invalidatesTags: inboxTags,
    }),

    markChatUnread: build.mutation<HTTPResponse<unknown>, number>({
      query: (id) => ({ url: `/chat/conversations/${id}/unread`, method: "POST" }),
      invalidatesTags: inboxTags,
    }),

    archiveChat: build.mutation<HTTPResponse<unknown>, { id: number; archived: boolean }>({
      query: ({ id, archived }) => ({ url: `/chat/conversations/${id}/${archived ? "archive" : "unarchive"}`, method: "POST" }),
      invalidatesTags: inboxTags,
    }),

    deleteChatForMe: build.mutation<HTTPResponse<unknown>, number>({
      query: (id) => ({ url: `/chat/conversations/${id}`, method: "DELETE" }),
      invalidatesTags: inboxTags,
    }),

    deleteChatMessage: build.mutation<HTTPResponse<unknown>, number>({
      query: (id) => ({ url: `/chat/messages/${id}`, method: "DELETE" }),
      invalidatesTags: inboxTags,
    }),
  }),
});

export const {
  useGetChatMeQuery,
  useGetChatInboxQuery,
  useGetChatUnreadQuery,
  useGetChatConversationQuery,
  useLazyGetChatContactsQuery,
  useLazyGetChatMessagesQuery,
  useLazySearchChatMessagesQuery,
  useGetChatReceiptsQuery,
  useGetCallHistoryQuery,
  useLazyGetCallHistoryQuery,
  useEditChatMessageMutation,
  usePinChatMessageMutation,
  useSendChatMessageMutation,
  useSendChatVoiceMutation,
  useReactChatMessageMutation,
  useOpenDirectChatMutation,
  useCreateChatGroupMutation,
  useRenameChatGroupMutation,
  useAddChatGroupMembersMutation,
  useRemoveChatGroupMemberMutation,
  useSetChatGroupAdminMutation,
  useLeaveChatGroupMutation,
  useMarkChatReadMutation,
  useMarkChatUnreadMutation,
  useArchiveChatMutation,
  useDeleteChatForMeMutation,
  useDeleteChatMessageMutation,
} = chatEndPoint;
