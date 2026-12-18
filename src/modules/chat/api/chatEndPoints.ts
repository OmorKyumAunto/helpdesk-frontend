import { api } from "../../../app/api/api";
import { HTTPResponse } from "../../../app/types/commonTypes";
import {
  ICallHistoryItem,
  IChatMessage,
  IChatPerson,
  IChatSearchPage,
  IConversation,
  IConversationDetails,
  IMediaPage,
  IMessageReceipts,
  IMessagesPage,
  MediaKind,
  IPin,
  IReaction,
  IReceipt,
  IUnreadCount,
} from "../types/chatTypes";
import { notePhotos, setMyId, setPhoto } from "../store/chatSlice";

/* /api/v1/chat/* — live updates arrive over the socket (see hooks/useChatRealtime.ts),
   which invalidates these tags. */
const convTag = (id: number) => [{ type: "chat_conversation" as const, id }];

/** How many chats one page of the list holds. */
export const INBOX_PAGE = 10;
export type InboxArgs = { limit: number; archived?: boolean; filter?: "unread" | "groups"; search?: string };
const inboxTags = ["chat_inbox" as const, "chat_unread" as const];

type Dispatch = (action: unknown) => unknown;
type PersonLike = { id: number; photo?: string | null; employee_id?: string | null };

/** Photos in the server's answers go to the shared photo maps, so every avatar of that person (or group)
 *  shows them; objects without a photo field leave what is known. */
const notePeople = (dispatch: Dispatch, people: Array<PersonLike | null | undefined>) => {
  const list = people.filter((p): p is PersonLike => !!p && "photo" in p);
  if (!list.length) return;
  dispatch(
    notePhotos({
      people: list.map((p) => ({ id: p.id, photo: p.photo })),
      employees: list.filter((p) => p.employee_id).map((p) => ({ code: p.employee_id, photo: p.photo })),
    })
  );
};
const noteConversations = (dispatch: Dispatch, list: IConversation[]) => {
  dispatch(notePhotos({ groups: list.filter((c) => c.type === "group" && "photo" in c).map((c) => ({ id: c.id, photo: c.photo })) }));
  notePeople(dispatch, list.map((c) => c.other_user as PersonLike | null));
};

export const chatEndPoint = api.injectEndpoints({
  endpoints: (build) => ({
    getChatMe: build.query<HTTPResponse<IChatPerson>, void>({
      query: () => ({ url: "/chat/me" }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (!data?.data) return;
          dispatch(setMyId(data.data.id));
          notePeople(dispatch, [data.data]);
        } catch {
          /* the avatars keep their initials */
        }
      },
    }),

    // The chat list: the first `limit` chats (10, and 10 more as the list is scrolled), filtered and
    // searched on the server; has_more tells whether there are more. A live update refetches only these.
    getChatInbox: build.query<HTTPResponse<IConversation[]> & { has_more?: boolean }, InboxArgs>({
      query: ({ archived, limit, filter, search }) => ({
        url: "/chat/conversations",
        params: { limit, ...(archived ? { archived: 1 } : {}), ...(filter ? { filter } : {}), ...(search ? { search } : {}) },
      }),
      providesTags: ["chat_inbox"],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          noteConversations(dispatch, data?.data || []);
        } catch {
          /* nothing to note */
        }
      },
    }),

    getChatUnread: build.query<HTTPResponse<IUnreadCount>, void>({
      query: () => ({ url: "/chat/unread-count" }),
      providesTags: ["chat_unread"],
    }),

    getChatConversation: build.query<HTTPResponse<IConversationDetails>, number>({
      query: (id) => ({ url: `/chat/conversations/${id}` }),
      providesTags: (_r, _e, id) => convTag(id),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (!data?.data) return;
          noteConversations(dispatch, [data.data]);
          notePeople(dispatch, data.data.participants || []);
        } catch {
          /* nothing to note */
        }
      },
    }),

    getChatContacts: build.query<HTTPResponse<IChatPerson[]>, { search?: string; limit?: number }>({
      query: ({ search = "", limit = 30 }) => ({ url: "/chat/contacts", params: { search, limit } }),
      keepUnusedDataFor: 30,
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          notePeople(dispatch, data?.data || []);
        } catch {
          /* nothing to note */
        }
      },
    }),

    // photos of people known only by user id or employee code (see utils/photos.ts); everyone asked
    // about is answered, null for "no photo"
    lookupPhotos: build.query<
      HTTPResponse<{ people: Record<string, string | null>; employees: Record<string, string | null> }>,
      { ids: number[]; employees: string[] }
    >({
      query: ({ ids, employees }) => ({
        url: "/photos/lookup",
        params: { ...(ids.length ? { ids: ids.join(",") } : {}), ...(employees.length ? { employees: employees.join(",") } : {}) },
      }),
      keepUnusedDataFor: 0,
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled; // a failure is handled by the caller (asked again later)
        dispatch(
          notePhotos({
            people: Object.entries(data?.data?.people || {}).map(([id, photo]) => ({ id: Number(id), photo })),
            employees: Object.entries(data?.data?.employees || {}).map(([code, photo]) => ({ code, photo })),
          })
        );
      },
    }),

    // my profile photo: a square JPEG from the crop window, in "photo"; answers its address
    setMyPhoto: build.mutation<HTTPResponse<{ photo: string | null }>, FormData>({
      query: (form) => ({ url: "/photos/me", method: "PUT", body: form }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled, getState }) {
        try {
          const { data } = await queryFulfilled;
          const me = (getState() as unknown as { chat: { myId: number | null } }).chat.myId;
          if (me) dispatch(setPhoto({ user_id: me, photo: data?.data?.photo || null }));
        } catch {
          /* the caller shows the error */
        }
      },
    }),

    removeMyPhoto: build.mutation<HTTPResponse<{ photo: null }>, void>({
      query: () => ({ url: "/photos/me", method: "DELETE" }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled, getState }) {
        try {
          await queryFulfilled;
          const me = (getState() as unknown as { chat: { myId: number | null } }).chat.myId;
          if (me) dispatch(setPhoto({ user_id: me, photo: null }));
        } catch {
          /* the caller shows the error */
        }
      },
    }),

    // someone else's photo (super admin, unit super admin: Address Book > Update Employee); the
    // employee code lets faces known only by it update too
    setUserPhoto: build.mutation<
      HTTPResponse<{ photo: string | null }>,
      { userId: number; employeeId?: string | null; form: FormData }
    >({
      query: ({ userId, form }) => ({ url: `/photos/users/${userId}`, method: "PUT", body: form }),
      async onQueryStarted({ userId, employeeId }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(setPhoto({ user_id: userId, employee_id: employeeId, photo: data?.data?.photo || null }));
        } catch {
          /* the caller shows the error */
        }
      },
    }),

    removeUserPhoto: build.mutation<HTTPResponse<{ photo: null }>, { userId: number; employeeId?: string | null }>({
      query: ({ userId }) => ({ url: `/photos/users/${userId}`, method: "DELETE" }),
      async onQueryStarted({ userId, employeeId }, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
          dispatch(setPhoto({ user_id: userId, employee_id: employeeId, photo: null }));
        } catch {
          /* the caller shows the error */
        }
      },
    }),

    // a group's photo (group admins); answers the chat with its new photo
    setChatGroupPhoto: build.mutation<HTTPResponse<IConversationDetails>, { id: number; form: FormData }>({
      query: ({ id, form }) => ({ url: `/chat/groups/${id}/photo`, method: "PUT", body: form }),
      invalidatesTags: (_r, _e, a) => [...inboxTags, ...convTag(a.id)],
      async onQueryStarted(a, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(notePhotos({ groups: [{ id: a.id, photo: data?.data?.photo ?? null }] }));
        } catch {
          /* the caller shows the error */
        }
      },
    }),

    removeChatGroupPhoto: build.mutation<HTTPResponse<IConversationDetails>, number>({
      query: (id) => ({ url: `/chat/groups/${id}/photo`, method: "DELETE" }),
      invalidatesTags: (_r, _e, id) => [...inboxTags, ...convTag(id)],
      async onQueryStarted(id, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
          dispatch(notePhotos({ groups: [{ id, photo: null }] }));
        } catch {
          /* the caller shows the error */
        }
      },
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

    // messages in all my chats containing q (newest first), each with its chat
    searchAllChats: build.query<HTTPResponse<IChatSearchPage>, { q: string; beforeId?: number }>({
      query: ({ q, beforeId }) => ({ url: "/chat/search", params: { q, limit: 20, ...(beforeId ? { before_id: beforeId } : {}) } }),
      keepUnusedDataFor: 0,
    }),

    // a chat's media, files or links (newest first; ?before_id= for more, counts on the first page)
    getChatMedia: build.query<HTTPResponse<IMediaPage>, { conversationId: number; type: MediaKind; beforeId?: number; limit?: number }>({
      query: ({ conversationId, type, beforeId, limit }) => ({
        url: `/chat/conversations/${conversationId}/media`,
        params: { type, ...(limit ? { limit } : {}), ...(beforeId ? { before_id: beforeId } : {}) },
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

    // mute a chat's notifications: for "8h", "1w" or "always"; "off" turns them back on
    muteChat: build.mutation<HTTPResponse<{ conversation_id: number; muted_until: string | null }>, { id: number; for: "8h" | "1w" | "always" | "off" }>({
      query: ({ id, for: forHow }) => ({ url: `/chat/conversations/${id}/mute`, method: "POST", body: { for: forHow } }),
      invalidatesTags: (_r, _e, a) => [...inboxTags, ...convTag(a.id)],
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
  useLazySearchAllChatsQuery,
  useGetChatMediaQuery,
  useLazyGetChatMediaQuery,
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
  useMuteChatMutation,
  useArchiveChatMutation,
  useDeleteChatForMeMutation,
  useDeleteChatMessageMutation,
  useSetMyPhotoMutation,
  useRemoveMyPhotoMutation,
  useSetUserPhotoMutation,
  useRemoveUserPhotoMutation,
  useSetChatGroupPhotoMutation,
  useRemoveChatGroupPhotoMutation,
} = chatEndPoint;
