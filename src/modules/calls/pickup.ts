/** The window event the call screens (CallProvider, GroupCallProvider) listen to. */
export const CALL_PICKUP_EVENT = "hdcall:pickup";

/**
 * A tapped "… is calling you" notification (src/modules/webpush): the call screen asks the server
 * whether that call still rings for this person and shows its answer screen, or answers it at once
 * (the Answer button on a computer's notification). Group calls have ids starting with "g-".
 */
export const pickUpCall = (callId: string, answer = false) =>
  window.dispatchEvent(new CustomEvent(CALL_PICKUP_EVENT, { detail: { callId, answer } }));

export type PickupDetail = { callId?: string; answer?: boolean };
