import React, { useState } from "react";
import { Button, Input, Modal, message } from "antd";
import { X } from "lucide-react";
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

  return (
    <Modal
      open={open}
      onCancel={close}
      title={mode === "direct" ? "New chat" : "New group"}
      footer={
        mode === "group" ? (
          <Button type="primary" loading={creating} disabled={!title.trim() || !members.length} onClick={submitGroup}>
            Create group{members.length ? ` · ${members.length + 1} people` : ""}
          </Button>
        ) : null
      }
      destroyOnClose
      width={480}
      className="hdchat-modal"
    >
      {mode === "group" && (
        <>
          <Input
            autoFocus
            maxLength={120}
            placeholder="Group name, e.g. IT Support · Unit 2"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="hdchat-group-name"
          />
          {members.length > 0 && (
            <div className="hdchat-chips" aria-label="People in the new group">
              {members.map((m) => (
                <span key={m.id} className="hdchat-chip">
                  {m.name}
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
