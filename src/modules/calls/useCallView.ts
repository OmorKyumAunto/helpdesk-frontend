import { useEffect, useRef } from "react";

/** How a live call is shown: a small pill (face, time, hang up), the pill with every control, or the
    big movable window (video, or the faces large in a voice call). */
export type CallView = "mini" | "pill" | "window";

/**
 * Opens the call window when a camera comes on while the call is shown as the pill, and goes back to
 * the pill once the cameras are off again in a voice call, if the window opened for that reason.
 * A minimised call stays minimised. Returns a function to call when the person picks a size
 * themselves, so their choice is kept.
 */
export const useAutoWindow = (live: boolean, hasVideo: boolean, view: CallView, voiceCall: boolean, setView: (view: CallView) => void) => {
  const openedForVideo = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const setViewRef = useRef(setView);
  setViewRef.current = setView;

  useEffect(() => {
    if (!live) {
      openedForVideo.current = false;
      return;
    }
    if (hasVideo && viewRef.current === "pill") {
      openedForVideo.current = true;
      setViewRef.current("window");
    } else if (!hasVideo && openedForVideo.current) {
      openedForVideo.current = false;
      if (voiceCall && viewRef.current === "window") setViewRef.current("pill");
    }
    // only a camera coming on or going off (or the call starting/ending) changes the size
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, hasVideo]);

  return () => {
    openedForVideo.current = false;
  };
};
