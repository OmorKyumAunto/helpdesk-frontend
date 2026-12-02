import React, { useState } from "react";
import { Button, Drawer, Dropdown, Input, Modal, Popconfirm, message } from "antd";
import type { MenuProps } from "antd";
import { Check, LogOut, MoreHorizontal, Pencil, Phone, UserPlus } from "lucide-react";
import ChatAvatar from "./ChatAvatar";
import ContactPicker from "./ContactPicker";
import {
  useAddChatGroupMembersMutation,
  useLeaveChatGroupMutation,
  useRemoveChatGroupMemberMutation,
  useRenameChatGroupMutation,
  useSetChatGroupAdminMutation,
} from "../api/chatEndPoints";
import { IChatPerson, IConversationDetails } from "../types/chatTypes";
import { useAppSelector } from "../../../app/store/store";
import { lastSeenText } from "../utils/format";

type Props = {
  open: boolean;
  onClose: () => void;
  conversation: IConversationDetails | undefined;
  myId: number | null;
  onLeft: () => void;
  onCall: () => void;
  onMessagePerson: (userId: number) => void;
};

const errorText = (e: unknown, fallback: string) =>
  (e as { data?: { message?: string } })?.data?.message || fallback;

const Row: React.FC<{ label: string; value?: string | null }> = ({ label, value }) =>
  value ? (
    <div className="hdchat-info-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  ) : null;

/* Details of a chat: the other person's profile, or a group's members with admin actions. */
const ChatInfoDrawer: React.FC<Props> = ({ open, onClose, conversation: c, myId, onLeft, onCall, onMessagePerson }) => {
  const [rename, { isLoading: renaming }] = useRenameChatGroupMutation();
  const [addMembers, { isLoading: adding }] = useAddChatGroupMembersMutation();
  const [removeMember] = useRemoveChatGroupMemberMutation();
  const [setAdmin] = useSetChatGroupAdminMutation();
  const [leave, { isLoading: leaving }] = useLeaveChatGroupMutation();
  const onlineMap = useAppSelector((s) => s.chat.onlineMap);
  const lastSeenMap = useAppSelector((s) => s.chat.lastSeenMap);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [picking, setPicking] = useState(false);
  const [toAdd, setToAdd] = useState<IChatPerson[]>([]);

  if (!c) return null;
  const isGroup = c.type === "group";
  const other = !isGroup ? c.participants.find((p) => p.id !== myId) : undefined;
  const canAdmin = isGroup && c.is_admin && c.is_member;

  const saveTitle = async () => {
    try {
      await rename({ id: c.id, title: title.trim() }).unwrap();
      setEditing(false);
    } catch (e) {
      message.error(errorText(e, "Couldn't rename the group."));
    }
  };

  const submitAdd = async () => {
    try {
      await addMembers({ id: c.id, user_ids: toAdd.map((p) => p.id) }).unwrap();
      setPicking(false);
      setToAdd([]);
    } catch (e) {
      message.error(errorText(e, "Couldn't add people."));
    }
  };

  const memberMenu = (userId: number, isAdmin: boolean): MenuProps => ({
    items: [
      { key: "msg", label: "Message" },
      ...(canAdmin
        ? [
            { key: "admin", label: isAdmin ? "Dismiss as admin" : "Make group admin" },
            { type: "divider" as const },
            { key: "remove", label: "Remove from group", danger: true },
          ]
        : []),
    ],
    onClick: async ({ key }) => {
      try {
        if (key === "msg") onMessagePerson(userId);
        if (key === "admin") await setAdmin({ id: c.id, userId, is_admin: !isAdmin }).unwrap();
        if (key === "remove") await removeMember({ id: c.id, userId }).unwrap();
      } catch (e) {
        message.error(errorText(e, "That didn't work. Try again."));
      }
    },
  });

  const doLeave = async () => {
    try {
      await leave(c.id).unwrap();
      onLeft();
    } catch (e) {
      message.error(errorText(e, "Couldn't leave the group."));
    }
  };

  const status = (id: number) =>
    onlineMap[id] ? "Online" : lastSeenText(lastSeenMap[id] ?? c.participants.find((p) => p.id === id)?.last_seen_at);

  return (
    <Drawer open={open} onClose={onClose} width={380} title={isGroup ? "Group info" : "Contact info"} className="hdchat-drawer">
      <div className="hdchat-info-head">
        <ChatAvatar name={c.title} group={isGroup} userId={other?.id} size={84} />
        {editing ? (
          <div className="hdchat-info-edit">
            <Input value={title} maxLength={120} autoFocus onChange={(e) => setTitle(e.target.value)} onPressEnter={saveTitle} />
            <Button type="primary" icon={<Check size={15} />} loading={renaming} onClick={saveTitle} aria-label="Save name" />
          </div>
        ) : (
          <h3>
            {c.title}
            {canAdmin && (
              <button
                type="button"
                className="hdchat-icon-btn is-small"
                aria-label="Rename group"
                onClick={() => {
                  setTitle(c.title);
                  setEditing(true);
                }}
              >
                <Pencil size={14} />
              </button>
            )}
          </h3>
        )}
        <p className="hdchat-muted">
          {isGroup ? `Group · ${c.participants.length} members` : other ? status(other.id) : ""}
        </p>
        {!isGroup && (
          <Button icon={<Phone size={15} />} onClick={onCall} className="hdchat-info-call">
            Voice call
          </Button>
        )}
      </div>

      {!isGroup && other && (
        <div className="hdchat-info-card">
          <Row label="Designation" value={other.designation} />
          <Row label="Department" value={other.department} />
          <Row label="Unit" value={other.unit_name} />
          <Row label="Employee ID" value={other.employee_id} />
        </div>
      )}

      {isGroup && (
        <div className="hdchat-info-card">
          <div className="hdchat-info-title">
            <span>{c.participants.length} members</span>
            {canAdmin && (
              <Button size="small" type="link" icon={<UserPlus size={14} />} onClick={() => setPicking(true)}>
                Add people
              </Button>
            )}
          </div>
          {c.participants.map((p) => (
            <div key={p.id} className="hdchat-member">
              <ChatAvatar name={p.name} userId={p.id} size={36} />
              <div className="hdchat-person-text">
                <span className="hdchat-person-name">
                  {p.id === myId ? "You" : p.name}
                  {p.is_admin && <em className="hdchat-role">Admin</em>}
                </span>
                <span className="hdchat-person-sub">{p.designation || p.unit_name || status(p.id)}</span>
              </div>
              {p.id !== myId && (
                <Dropdown menu={memberMenu(p.id, p.is_admin)} trigger={["click"]} placement="bottomRight">
                  <button type="button" className="hdchat-icon-btn is-small" aria-label={`Options for ${p.name}`}>
                    <MoreHorizontal size={16} />
                  </button>
                </Dropdown>
              )}
            </div>
          ))}
        </div>
      )}

      {isGroup && c.is_member && (
        <Popconfirm title="Leave this group?" description="You won't get its messages any more." okText="Leave" okButtonProps={{ danger: true }} onConfirm={doLeave}>
          <Button danger block icon={<LogOut size={15} />} loading={leaving} className="hdchat-leave">
            Leave group
          </Button>
        </Popconfirm>
      )}

      <Modal
        open={picking}
        title="Add people"
        onCancel={() => {
          setPicking(false);
          setToAdd([]);
        }}
        onOk={submitAdd}
        okText={toAdd.length ? `Add ${toAdd.length}` : "Add"}
        okButtonProps={{ disabled: !toAdd.length, loading: adding }}
        destroyOnClose
        width={480}
        className="hdchat-modal"
      >
        <ContactPicker
          mode="multi"
          selected={toAdd}
          onToggle={(p) => setToAdd((l) => (l.some((x) => x.id === p.id) ? l.filter((x) => x.id !== p.id) : [...l, p]))}
          exclude={c.participants.map((p) => p.id)}
          autoFocus
        />
      </Modal>
    </Drawer>
  );
};

export default ChatInfoDrawer;
