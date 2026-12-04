import { notification } from "antd";

type NoteTitle = "Microphone" | "Speaker";

/** A note during a call (no microphone, no speaker): in the top-right corner, so it never covers the
    call pill or the call window's buttons. One per title: a newer one replaces it. */
export const callNote = (title: NoteTitle, text: string) =>
  notification.warning({ key: `call-${title}`, message: title, description: text, placement: "topRight", duration: 8 });

/** Removes that note (the microphone works now). */
export const clearCallNote = (title: NoteTitle) => notification.destroy(`call-${title}`);
