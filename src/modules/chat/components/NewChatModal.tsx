import React, { useState } from "react";
import { Button, Input, Modal, message } from "antd";
import { MessageCirclePlus, Users, X } from "lucide-react";
import ChatAvatar from "./ChatAvatar";
import ContactPicker from "./ContactPicker";
import { useCreateChatGroupMutation, useOpenDirectChatMutation } from "../api/chatEndPoints";
import { IChatPerson } from "../types/chatTypes";

type Props = {
  open: boolean;
  mode: "direct" | "group";
  onClose: () => void;
  onOpened: (conversationId: number) => void;
};

const errorText = (e: unknown, fallback: string) =>
  (e as { data?: { message?: string } })?.data?.message || fallback;

/* "New chat" (pick one person) and "New group" (name + several people). */
const NewChatModal: React.FC<Props> = ({ open, mode, onClose, onOpened }) => {
  const [openDirect, { isLoading: opening }] = useOpenDirectChatMutation();
  const [createGroup, { isLoading: creating }] = useCreateChatGroupMutation();
  const [title, setTitle] = useState("");
  const [members, setMembers] = useState<IChatPerson[]>([]);

  const reset = () => {
    setTitle("");
    setMembers([]);
  };
  const close = () => {
    reset();
    onClose();
  };

  const pickPerson = async (p: IChatPerson) => {
    try {
      const res = await openDirect(p.id).unwrap();
      if (res.data) onOpened(res.data.id);
      close();
    } catch (e) {
      message.error(errorText(e, "Couldn't open the chat. Try again."));
    }
  };

  const toggle = (p: IChatPerson) =>
    setMembers((list) => (list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : [...list, p]));

  const submitGroup = async () => {
    try {
      const res = await createGroup({ title: title.trim(), member_ids: members.map((m) => m.id) }).unwrap();
      if (res.data) onOpened(res.data.id);
      close();
    } catch (e) {
      message.error(errorText(e, "Couldn't create the group. Try again."));
    }
  };

  const isGroup = mode === "group";
  // no name: the group shows its members' names, like Messenger (same short names as the server)
  const shortName = (name: string) => {
    const parts = name.trim().split(/\s+/);
    const skip = (p: string) =>
      /^(md|mohd|mohammad|mohammed|muhammad|mst|mrs|mr|ms|dr|engr|sk|sheikh)\.?$/i.test(p) ||
      /^[A-Za-z]\.?$/.test(p) ||
      /^([A-Za-z]\.){2,}[A-Za-z]?\.?$/.test(p) ||
      /^[A-Z]{2,3}$/.test(p);
    return (parts.find((p) => !skip(p)) || parts[0] || "").replace(/[.,]+$/, "");
  };
  const names = members.map((m) => shortName(m.name));
  const autoName =
    names.length <= 1 ? names.join("") : names.length <= 3 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;
  const hint = !members.length
    ? "Add at least one person"
    : `${members.length + 1} people, including you`;

  return (
    <Modal
      open={open}
      onCancel={close}
      title={
        <div className="hdchat-modal-head">
          <span className="hdchat-modal-icon" aria-hidden="true">
            {isGroup ? <Users size={19} /> : <MessageCirclePlus size={19} />}
          </span>
          <span>
            <strong>{isGroup ? "New group" : "New chat"}</strong>
            <small>{isGroup ? "Pick the people, and give it a name if you like" : "Pick someone to message or call"}</small>
          </span>
        </div>
      }
      footer={
        isGroup ? (
          <div className="hdchat-modal-foot">
            <span className="hdchat-modal-hint" aria-live="polite">
              {hint}
            </span>
            <Button onClick={close}>Cancel</Button>
            <Button type="primary" loading={creating} disabled={!members.length} onClick={submitGroup}>
              Create group
            </Button>
          </div>
        ) : null
      }
      destroyOnClose
      width={500}
      className="hdchat-modal"
    >
      {isGroup && (
        <>
          <div className="hdchat-group-head">
            <ChatAvatar name={title.trim() || autoName || "New group"} group size={48} />
            <Input
              autoFocus
              maxLength={120}
              placeholder={autoName ? `Group name (optional): ${autoName}` : "Group name (optional)"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="hdchat-group-name"
              aria-label="Group name"
            />
          </div>
          {members.length > 0 && (
            <div className="hdchat-chips" aria-label="People in the new group">
              {members.map((m) => (
                <span key={m.id} className="hdchat-chip">
                  <ChatAvatar name={m.name} userId={m.id} size={24} />
                  <span className="hdchat-chip-name">{m.name}</span>
                  <button type="button" aria-label={`Remove ${m.name}`} onClick={() => toggle(m)}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </>
      )}
      <div className={opening ? "hdchat-busy" : undefined}>
        <ContactPicker
          mode={mode === "direct" ? "single" : "multi"}
          onPick={pickPerson}
          selected={members}
          onToggle={toggle}
          autoFocus={mode === "direct"}
        />
      </div>
    </Modal>
  );
};

export default NewChatModal;
