/* People were added to a 1:1 call: it carries on as a group call. CallProvider ends the 1:1 call and
   sends this window event; GroupCallProvider (inside it) joins the group call. */
export const CALL_UPGRADED_EVENT = "hd:call-upgraded";

export type CallUpgradedDetail = {
  callId: string;
  conversationId: number;
  title: string;
  media: "audio" | "video";
  muted: boolean;
  camera: boolean;
  /** when the 1:1 call connected: the group call's timer carries on from there */
  since: number | null;
};
