import { api } from "../../../app/api/api";
import { HTTPResponse } from "../../../app/types/commonTypes";
import {
  IChatMessage,
  IChatPerson,
  IConversation,
  IConversationDetails,
  IMessagesPage,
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

    getChatMessages: build.query<
      HTTPResponse<IMessagesPage>,
      { conversationId: number; beforeId?: number; afterId?: number; limit?: number }
    >({
      query: ({ conversationId, beforeId, afterId, limit = 30 }) => ({
        url: `/chat/conversations/${conversationId}/messages`,
        params: { limit, ...(beforeId ? { before_id: beforeId } : {}), ...(afterId ? { after_id: afterId } : {}) },
      }),
      keepUnusedDataFor: 0,
    }),

    sendChatMessage: build.mutation<HTTPResponse<IChatMessage>, { conversationId: number; body: string; client_id?: string }>({
      query: ({ conversationId, ...body }) => ({ url: `/chat/conversations/${conversationId}/messages`, method: "POST", body }),
      invalidatesTags: inboxTags,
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
  useSendChatMessageMutation,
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
