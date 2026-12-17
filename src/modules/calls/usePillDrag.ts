import React, { useCallback, useEffect, useRef, useState } from "react";

/* Lets the call pill be dragged anywhere on screen (it starts at the top centre). A press counts as
   a drag only after the pointer moves a few pixels, so its buttons still work with a normal click, and
   the click that ends a drag doesn't press the button under the pointer. The pill never leaves the
   screen, also when it changes size (pill / small pill) or the browser window shrinks.

   `memory` keeps the position while the pill is swapped for the call window and back.
   As in DraggableStage, pointer movement is in screen pixels and the offset in page pixels, because the
   app zooms the page (html { zoom }).

   The offset is written to the wrapper's own CSS `translate`, on a plain element. It must not be a
   framer-motion transform: the pill inside animates its size with framer's `layout`, which works out
   where the pill "really" is by subtracting its ancestors' motion transforms from what it measures on
   screen. Under the page zoom those two are in different units (page and screen pixels), so every
   time the pill was drawn again (the call clock, once a second) it looked moved by
   (1 - zoom) x the drag offset and was animated back from there: on a laptop the dragged pill jumped
   away from the pointer and twitched once a second wherever it was dropped. */

const MARGIN = 8; // screen pixels kept free around the pill
const THRESHOLD = 5; // pixels the pointer must move before a press becomes a drag

const pageZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom || "1") || 1;
const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

export const usePillDrag = (memory: React.MutableRefObject<{ x: number; y: number }>) => {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  /** puts the pill at an offset from the top centre, in page pixels */
  const place = useCallback(
    (x: number, y: number) => {
      memory.current.x = x;
      memory.current.y = y;
      const el = nodeRef.current;
      if (el) el.style.translate = x || y ? `${x}px ${y}px` : "";
    },
    [memory],
  );

  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      nodeRef.current = el;
      if (el) place(memory.current.x, memory.current.y); // back where it was left
      setNode(el);
    },
    [memory, place],
  );

  /** back to the top centre (a new call) */
  const reset = useCallback(() => place(0, 0), [place]);

  // keep it on screen when the pill or the browser window changes size (after the size animation)
  useEffect(() => {
    if (!node) return;
    let timer = 0;
    const fit = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const r = node.getBoundingClientRect();
        if (!r.width) return;
        const dx = clamp(0, MARGIN - r.left, window.innerWidth - MARGIN - r.right);
        const dy = clamp(0, MARGIN - r.top, window.innerHeight - MARGIN - r.bottom);
        if (!dx && !dy) return;
        const z = pageZoom();
        place(memory.current.x + dx / z, memory.current.y + dy / z);
      }, 380);
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    ro?.observe(node);
    window.addEventListener("resize", fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", fit);
      window.clearTimeout(timer);
    };
  }, [node, memory, place]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!node || e.button !== 0) return;
    const z = pageZoom();
    const r = node.getBoundingClientRect(); // screen pixels, like the pointer
    const start = { px: e.clientX, py: e.clientY, x: memory.current.x, y: memory.current.y };
    const range = {
      minX: MARGIN - r.left,
      maxX: window.innerWidth - MARGIN - r.right,
      minY: MARGIN - r.top,
      maxY: window.innerHeight - MARGIN - r.bottom,
    };
    const id = e.pointerId;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - start.px;
      const dy = ev.clientY - start.py;
      if (!moved) {
        if (Math.hypot(dx, dy) < THRESHOLD) return;
        moved = true;
        setDragging(true);
      }
      ev.preventDefault();
      place(start.x + clamp(dx, range.minX, range.maxX) / z, start.y + clamp(dy, range.minY, range.maxY) / z);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!moved) return;
      setDragging(false);
      // the click that follows a drag isn't a press of the button it ended on
      const swallow = (ce: MouseEvent) => {
        ce.stopPropagation();
        ce.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return { ref, dragging, onPointerDown, reset };
};
