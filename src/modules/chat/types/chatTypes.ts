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
  event: "created" | "renamed" | "added" | "removed" | "left";
  actor_id: number;
  target_ids?: number[];
  title?: string;
}

export interface IChatMessage {
  id: number;
  conversation_id: number;
  sender_id: number | null;
  sender_name: string | null;
  kind: "text" | "call" | "system";
  body: string | null;
  meta: ICallMeta | ISystemMeta | null;
  client_id: string | null;
  created_at: string;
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
  other_user: { id: number; name: string; employee_id: string | null; role_id: number | null; online: boolean } | null;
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
  members: { id: number; name: string }[];
  max: number;
}

export interface IConversationDetails extends IConversation {
  participants: IParticipant[];
  live_call: IGroupRoom | null;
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
