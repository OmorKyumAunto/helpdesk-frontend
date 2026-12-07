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
  kind: "text" | "voice";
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
  kind: "text" | "voice";
  text: string;
  deleted?: boolean;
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
  kind: "text" | "voice" | "call" | "system";
  body: string | null;
  meta: ICallMeta | ISystemMeta | IForwardMeta | ITextMeta | IVoiceMeta | null;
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

export interface IUnreadCount {
  unread_messages: number;
  unread_conversations: number;
}

export interface IReceipt {
  conversation_id: number;
  user_id: number;
  last_read_message_id?: number;
  last_delivered_message_id?: number;
}
