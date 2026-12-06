import React, { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { motion, useMotionValue } from "framer-motion";

/* The video call window: it opens in the middle of the screen and can be dragged anywhere, like
   Meet, without ever leaving the screen. Dragging starts anywhere on the window except its buttons.
   Full screen, and small screens (where the call fills the window), turn dragging off.

   The drag is done by hand rather than with framer-motion's: the app zooms the whole page
   (useAppScale sets html { zoom }), so a pointer movement of N screen pixels has to move the window
   by N / zoom page pixels, or the window slides out from under the cursor. */

const SMALL_SCREEN = "(max-width: 640px), (max-height: 600px)";
const MARGIN = 10; // screen pixels kept free around the window

const pageZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom || "1") || 1;
const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

type Props = {
  expanded: boolean;
  className: string;
  ariaLabel: string;
  children: React.ReactNode;
};

const DraggableStage = forwardRef<HTMLDivElement, Props>(({ expanded, className, ariaLabel, children }, forwarded) => {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const el = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [small, setSmall] = useState(() => typeof window !== "undefined" && window.matchMedia(SMALL_SCREEN).matches);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      el.current = node;
      if (typeof forwarded === "function") forwarded(node);
      else if (forwarded) forwarded.current = node;
    },
    [forwarded],
  );

  useEffect(() => {
    const mq = window.matchMedia(SMALL_SCREEN);
    const onChange = () => setSmall(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const canDrag = !expanded && !small;

  // while the call fills the screen, the corner buttons (AI Assistant, messenger) step aside
  // (CallOverlay.css hides them under body.hdcall-fills-screen)
  useEffect(() => {
    document.body.classList.toggle("hdcall-fills-screen", !canDrag);
    return () => document.body.classList.remove("hdcall-fills-screen");
  }, [canDrag]);

  // filling the screen: forget where it was dragged (it comes back to the middle)
  useEffect(() => {
    if (canDrag) return;
    x.set(0);
    y.set(0);
  }, [canDrag, x, y]);

  // the browser window got smaller: bring the call window back on screen
  useEffect(() => {
    if (!canDrag) return;
    const onResize = () => {
      const node = el.current;
      if (!node) return;
      const r = node.getBoundingClientRect();
      const dx = clamp(0, MARGIN - r.left, window.innerWidth - MARGIN - r.right);
      const dy = clamp(0, MARGIN - r.top, window.innerHeight - MARGIN - r.bottom);
      if (!dx && !dy) return;
      const z = pageZoom();
      x.set(x.get() + dx / z);
      y.set(y.get() + dy / z);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [canDrag, x, y]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const node = el.current;
    if (!node || !canDrag || e.button !== 0) return;
    if ((e.target as Element).closest("button, a, input, textarea, select, [role='menu'], [data-nodrag]")) return;
    e.preventDefault();
    const z = pageZoom();
    const r = node.getBoundingClientRect(); // screen pixels, like the pointer
    const start = { px: e.clientX, py: e.clientY, x: x.get(), y: y.get() };
    const range = {
      minX: MARGIN - r.left,
      maxX: window.innerWidth - MARGIN - r.right,
      minY: MARGIN - r.top,
      maxY: window.innerHeight - MARGIN - r.bottom,
    };
    const id = e.pointerId;
    node.setPointerCapture?.(id);
    setDragging(true);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = clamp(ev.clientX - start.px, range.minX, range.maxX);
      const dy = clamp(ev.clientY - start.py, range.minY, range.maxY);
      x.set(start.x + dx / z);
      y.set(start.y + dy / z);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      node.releasePointerCapture?.(id);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", end);
      node.removeEventListener("pointercancel", end);
      setDragging(false);
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", end);
    node.addEventListener("pointercancel", end);
  };

  return (
    <motion.div
      ref={setRef}
      className={`${className}${canDrag ? " is-draggable" : ""}${dragging ? " is-dragging" : ""}`}
      role="dialog"
      aria-label={ariaLabel}
      style={{ x, y }}
      onPointerDown={onPointerDown}
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
    >
      {children}
    </motion.div>
  );
});

DraggableStage.displayName = "DraggableStage";

export default DraggableStage;
