import React, { useEffect, useMemo, useRef, useState } from "react";
import { Input, Spin, Empty } from "antd";
import { Check, Search } from "lucide-react";
import { useLazyGetChatContactsQuery } from "../api/chatEndPoints";
import { IChatPerson } from "../types/chatTypes";
import ChatAvatar from "./ChatAvatar";
import { usePresence } from "../hooks/usePresence";
import { useAppSelector } from "../../../app/store/store";
import { presenceRank } from "../utils/presence";

/* Searchable people list. Single mode calls onPick on click; multi mode toggles a selection.
   Fetched fresh each time it opens; people online come first, then IT staff, then by name - and the
   order follows live presence, so someone who goes offline moves down without a reload. */
type Props = {
  mode: "single" | "multi";
  onPick?: (person: IChatPerson) => void;
  selected?: IChatPerson[];
  onToggle?: (person: IChatPerson) => void;
  exclude?: number[];
  autoFocus?: boolean;
};

const ROLE_TAG: Record<number, string> = { 1: "IT Super Admin", 2: "IT Admin", 4: "Unit IT Admin" };
const IT_STAFF = [1, 2, 4];

const ContactPicker: React.FC<Props> = ({ mode, onPick, selected = [], onToggle, exclude = [], autoFocus }) => {
  const [search, setSearch] = useState("");
  const [fetchContacts, { data, isFetching }] = useLazyGetChatContactsQuery();
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    // always fresh (not the cached list from the last time the picker was open)
    timer.current = window.setTimeout(() => fetchContacts({ search: search.trim(), limit: 40 }), search ? 250 : 0);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [search, fetchContacts]);

  const presenceMap = useAppSelector((s) => s.chat.presenceMap);
  const listed = useMemo(() => (data?.data || []).filter((p) => !exclude.includes(p.id)), [data, exclude]);
  usePresence(listed.map((p) => p.id));
  // the same order as the server, with live presence
  const people = useMemo(
    () =>
      [...listed].sort(
        (a, b) =>
          presenceRank(presenceMap[b.id]) - presenceRank(presenceMap[a.id]) ||
          Number(IT_STAFF.includes(b.role_id || 0)) - Number(IT_STAFF.includes(a.role_id || 0)) ||
          a.name.localeCompare(b.name),
      ),
    [listed, presenceMap],
  );
  const isSelected = (id: number) => selected.some((p) => p.id === id);

  return (
    <div className="hdchat-picker">
      <Input
        allowClear
        autoFocus={autoFocus}
        prefix={<Search size={15} className="hdchat-muted" />}
        placeholder="Search by name, ID, designation, department or email"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="hdchat-picker-search"
      />
      <div className="hdchat-picker-list" role="listbox" aria-multiselectable={mode === "multi"}>
        {isFetching && !people.length ? (
          <div className="hdchat-center"><Spin /></div>
        ) : !people.length ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={search ? "No one matches that search" : "No people found"} />
        ) : (
          people.map((p) => {
            const chosen = isSelected(p.id);
            return (
              <button
                type="button"
                key={p.id}
                role="option"
                aria-selected={chosen}
                className={`hdchat-person${chosen ? " is-chosen" : ""}`}
                onClick={() => (mode === "single" ? onPick?.(p) : onToggle?.(p))}
              >
                <ChatAvatar name={p.name} userId={p.id} size={38} />
                <span className="hdchat-person-text">
                  <span className="hdchat-person-name">
                    {p.name}
                    {p.role_id && ROLE_TAG[p.role_id] && <em className="hdchat-role">{ROLE_TAG[p.role_id]}</em>}
                  </span>
                  <span className="hdchat-person-sub">
                    {[p.designation, p.department, p.email, p.employee_id].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {mode === "multi" && <span className={`hdchat-check${chosen ? " is-on" : ""}`}>{chosen && <Check size={13} strokeWidth={3} />}</span>}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

export default ContactPicker;
