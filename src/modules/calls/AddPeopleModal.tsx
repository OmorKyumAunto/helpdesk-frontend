import React, { useState } from "react";
import { Modal, message } from "antd";
import ContactPicker from "../chat/components/ContactPicker";
import { IChatPerson } from "../chat/types/chatTypes";
import "../chat/chat.css";

/* Adding people to a 1:1 call: the call carries on as a group call, in the group chat of exactly
   these people (the one they already have, or a new one). */
type Props = {
  open: boolean;
  /** already in the call */
  exclude: number[];
  /** how many can still be added (a call has up to 8 people) */
  room: number;
  onClose: () => void;
  /** resolves to a message for the person when they couldn't be added */
  onAdd: (ids: number[]) => Promise<string | null>;
  /** the line under the title (the 1:1 call's text when left out) */
  note?: string;
};

const AddPeopleModal: React.FC<Props> = ({ open, exclude, room, onClose, onAdd, note }) => {
  const [chosen, setChosen] = useState<IChatPerson[]>([]);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setChosen([]);
    onClose();
  };

  const toggle = (p: IChatPerson) =>
    setChosen((list) => {
      if (list.some((x) => x.id === p.id)) return list.filter((x) => x.id !== p.id);
      if (list.length >= room) {
        message.info(`A call can have up to ${room + exclude.length} people.`);
        return list;
      }
      return [...list, p];
    });

  const submit = async () => {
    setBusy(true);
    const problem = await onAdd(chosen.map((p) => p.id));
    setBusy(false);
    if (problem) return void message.error(problem);
    close();
  };

  return (
    <Modal
      open={open}
      title="Add people to the call"
      onCancel={close}
      onOk={submit}
      okText={chosen.length ? `Add ${chosen.length}` : "Add"}
      okButtonProps={{ disabled: !chosen.length, loading: busy }}
      destroyOnClose
      width={480}
      zIndex={1400}
      className="hdchat-modal"
    >
      <p className="hdchat-muted" style={{ margin: "-6px 0 12px", fontSize: 13 }}>
        {note || "The call becomes a group call, in a group chat with all of you."}
      </p>
      <ContactPicker mode="multi" selected={chosen} onToggle={toggle} exclude={exclude} autoFocus />
    </Modal>
  );
};

export default AddPeopleModal;
