export type ChatKind = "direct" | "group";

export interface IChatPerson {
  id: number;
  name: string;
  employee_id: string | null;
  role_id: number | null;
  designation?: string | null;
  department?: string | null;
  unit_name?: string | null;
  email?: string | null;
  /** the profile photo's address on the API server ("/api/v1/photos/…"); null shows initials */
  photo?: string | null;
  online?: boolean;
  /** available | away | busy | offline (see utils/presence.ts) */
  presence?: string;
}

export interface ICallMeta {
  call_id: string;
  call_type: "direct" | "group";
  media?: "audio" | "video";
  outcome: "completed" | "missed" | "declined" | "failed";
  duration_sec: number;
  people: number | null;
}

export interface ISystemMeta {
  event: "created" | "renamed" | "added" | "removed" | "left" | "pinned" | "photo";
  actor_id: number;
  target_ids?: number[];
  title?: string;
  /** "pinned": the message that was pinned */
  message_id?: number;
}

/** A pinned message (up to 3 per chat, newest first). */
export interface IPin {
  message_id: number;
  pinned_by: number;
  pinned_by_name: string | null;
  pinned_at: string;
  sender_id: number | null;
  sender_name: string | null;
  kind: "text" | "voice" | "file";
  text: string;
  created_at: string;
}

/** Who has seen one of my messages ("seen by"). */
export interface IMessageReceipts {
  message_id: number;
  read: IChatPerson[];
  delivered: IChatPerson[];
  waiting: IChatPerson[];
}

/** One call in my call history, as it went for me. */
export interface ICallHistoryItem {
  id: number;
  call_id: string;
  conversation_id: number;
  conversation_type: ChatKind;
  title: string;
  /** the other person (one-to-one calls) */
  person: { id: number; name: string } | null;
  caller: { id: number; name: string } | null;
  call_type: "direct" | "group";
  media: "audio" | "video";
  outcome: "completed" | "missed" | "declined" | "failed";
  duration_sec: number;
  people: number | null;
  direction: "outgoing" | "incoming";
  missed: boolean;
  created_at: string;
}

/** On a text that was forwarded from another chat. */
export interface IForwardMeta {
  forwarded: true;
}

/** What a reply shows of the message it answers (copied when it was sent; cleared if that one is deleted). */
export interface IReplyRef {
  id: number;
  sender_id: number | null;
  sender_name: string | null;
  kind: "text" | "voice" | "file";
  text: string;
  deleted?: boolean;
  /** a quoted photo or file: its kind and tiny preview */
  file?: { category: FileCategory; preview?: string };
}

/** A text's details: forwarded and/or a reply. */
export interface ITextMeta {
  forwarded?: true;
  reply_to?: IReplyRef;
}

/** A voice message: its length and loudness bars (0-100). local_url: my recording while it is being sent. */
export interface IVoiceMeta {
  voice: { mime?: string; duration_ms: number; size?: number; waveform?: number[]; local_url?: string };
  reply_to?: IReplyRef;
}

export type FileCategory = "image" | "video" | "audio" | "document" | "archive";

/**
 * A photo, video or file. The server sends what to show (never where it is stored); state says when the
 * file expired or was removed. The local_ fields only exist on my own message while it is being sent.
 */
export interface IFileInfo {
  /** the file's id ("" until the server has given one) */
  id: string;
  name: string;
  size: number;
  mime: string;
  category: FileCategory;
  width?: number;
  height?: number;
  duration_ms?: number;
  /** a tiny blurred JPEG (base64), shown while the real picture loads */
  preview?: string;
  state?: "expired" | "removed" | "viewed";
  /** a view-once photo (one-to-one chats): the other person can open it once, then it is deleted */
  view_once?: boolean;
  /** local only: my file while it uploads */
  local_url?: string;
  /** local only: 0..1 while uploading */
  progress?: number;
  /** local only: what is happening to my file */
  phase?: "preparing" | "uploading" | "waiting" | "checking";
  /** local only: why the server refused it (no retry then) */
  refused?: string;
}

export interface IFileMeta {
  file: IFileInfo;
  caption?: string;
  forwarded?: true;
  reply_to?: IReplyRef;
}

/** One emoji on a message and who chose it (one reaction per person). */
export interface IReaction {
  emoji: string;
  count: number;
  user_ids: number[];
}

export interface IChatMessage {
  id: number;
  conversation_id: number;
  sender_id: number | null;
  sender_name: string | null;
  kind: "text" | "voice" | "file" | "call" | "system";
  body: string | null;
  meta: ICallMeta | ISystemMeta | IForwardMeta | ITextMeta | IVoiceMeta | IFileMeta | null;
  /** everyone's reactions (texts and voice messages) */
  reactions?: IReaction[];
  client_id: string | null;
  created_at: string;
  /** set once the sender has edited the text */
  edited_at?: string | null;
  deleted: boolean;
  /** local only: sent but not confirmed by the server yet */
  pending?: boolean;
  /** local only: could not be sent */
  failed?: boolean;
}

export interface IConversation {
  id: number;
  type: ChatKind;
  title: string;
  /** false for a group without its own name: its title is made from the members' names */
  named?: boolean;
  other_user: {
    id: number;
    name: string;
    employee_id: string | null;
    role_id: number | null;
    photo?: string | null;
    online: boolean;
    presence?: string;
  } | null;
  /** the group's photo, or the other person's; null shows initials */
  photo?: string | null;
  member_count: number;
  is_member: boolean;
  is_admin: boolean;
  created_by: number;
  created_at: string;
  archived: boolean;
  marked_unread: boolean;
  /** no notifications from this chat until then ("always" = the year 2099); null when not muted */
  muted_until?: string | null;
  unread_count: number;
  last_read_message_id: number;
  last_message: IChatMessage | null;
  last_activity_at: string;
}

export interface IParticipant extends IChatPerson {
  is_admin: boolean;
  joined_at: string;
  last_read_message_id: number;
  last_delivered_message_id: number;
  last_seen_at: string | null;
}

export interface IGroupRoom {
  call_id: string;
  conversation_id: number;
  call_type?: "group";
  group_name?: string;
  started_by: { id: number; name: string };
  started_at: number;
  members: { id: number; name: string; hand?: boolean }[];
  max: number;
}

export interface IConversationDetails extends IConversation {
  participants: IParticipant[];
  live_call: IGroupRoom | null;
  pins?: IPin[];
}

export interface IMessagesPage {
  messages: IChatMessage[];
  has_more: boolean;
}

/** One result of the search across all chats: the message and the chat it is in. */
export interface IChatSearchHit {
  message: IChatMessage;
  conversation: {
    id: number;
    type: "direct" | "group";
    title: string;
    photo?: string | null;
    other_user: { id: number; name: string; photo?: string | null } | null;
  };
}

export interface IChatSearchPage {
  results: IChatSearchHit[];
  has_more: boolean;
}

/** A chat's photos and videos, other files, or texts with a web address (newest first). */
export type MediaKind = "media" | "files" | "links";
export interface IMediaPage {
  type: MediaKind;
  items: IChatMessage[];
  has_more: boolean;
  /** how many of each there are (first page only) */
  counts?: Record<MediaKind, number>;
}

export interface IUnreadCount {
  unread_messages: number;
  unread_conversations: number;
  /** the chats I muted (they add nothing to the counts and play no ping) */
  muted_ids?: number[];
}

export interface IReceipt {
  conversation_id: number;
  user_id: number;
  last_read_message_id?: number;
  last_delivered_message_id?: number;
}
