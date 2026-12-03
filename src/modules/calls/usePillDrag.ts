import React, { useCallback, useEffect, useState } from "react";
import { useMotionValue } from "framer-motion";

/* Lets the call pill be dragged anywhere on screen (it starts at the top centre). A press counts as
   a drag only after the pointer moves a few pixels, so its buttons still work with a normal click, and
   the click that ends a drag doesn't press the button under the pointer. The pill never leaves the
   screen, also when it changes size (pill / small pill) or the browser window shrinks.

   `memory` keeps the position while the pill is swapped for the call window and back.
   As in DraggableStage, pointer movement is in screen pixels and the offset in page pixels, because the
   app zooms the page (html { zoom }). */

const MARGIN = 8; // screen pixels kept free around the pill
const THRESHOLD = 5; // pixels the pointer must move before a press becomes a drag

const pageZoom = () => parseFloat(getComputedStyle(document.documentElement).zoom || "1") || 1;
const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

export const usePillDrag = (memory: React.MutableRefObject<{ x: number; y: number }>) => {
  const x = useMotionValue(memory.current.x);
  const y = useMotionValue(memory.current.y);
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const offX = x.on("change", (v) => (memory.current.x = v));
    const offY = y.on("change", (v) => (memory.current.y = v));
    return () => {
      offX();
      offY();
    };
  }, [x, y, memory]);

  /** back to the top centre (a new call) */
  const reset = useCallback(() => {
    x.set(0);
    y.set(0);
  }, [x, y]);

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
        x.set(x.get() + dx / z);
        y.set(y.get() + dy / z);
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
  }, [node, x, y]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!node || e.button !== 0) return;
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
      x.set(start.x + clamp(dx, range.minX, range.maxX) / z);
      y.set(start.y + clamp(dy, range.minY, range.maxY) / z);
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

  return { ref: setNode, style: { x, y }, dragging, onPointerDown, reset };
};
