/* Where each tile of a group call goes, like Google Meet's layouts (GroupVideoStage in GroupCallProvider).
   Tiles are placed absolutely inside one area, so switching layout slides them instead of rebuilding them.

     tiled      everyone the same size, in the grid that makes the tiles biggest for this window (16:9),
                the last row centred
     spotlight  only the main tile, as big as the window
     sidebar    the main tile big, everyone else in a column on the right (a strip along the bottom
                when the window is narrow); what doesn't fit becomes a "+N" tile

   Auto (the default choice) is sidebar while a screen is shared or a tile is pinned, otherwise tiled. */

export type LayoutChoice = "auto" | "tiled" | "spotlight" | "sidebar";
export type LayoutMode = "tiled" | "spotlight" | "sidebar";
export type Rect = { x: number; y: number; w: number; h: number };
export type Placement = {
  rects: Map<number, Rect>; // tiles not in the map are hidden
  more: { rect: Rect; count: number } | null; // the "+N" tile
};

export const LAYOUT_KEY = "dbl_call_layout";
const MAX_TILED = 16; // more than this: the rest go behind a "+N" tile
const RATIO = 16 / 9;

/** The grid (columns) that gives the biggest 16:9 tiles for n tiles in W × H. */
const bestGrid = (n: number, W: number, H: number, gap: number) => {
  let best = { cols: 1, rows: n, w: 0, h: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (W - gap * (cols - 1)) / cols;
    let h = (H - gap * (rows - 1)) / rows;
    if (w / h > RATIO) w = h * RATIO;
    else h = w / RATIO;
    if (w * h > best.w * best.h) best = { cols, rows, w, h };
  }
  return best;
};

const tiled = (ids: number[], W: number, H: number, gap: number): Placement => {
  const rects = new Map<number, Rect>();
  const over = ids.length > MAX_TILED;
  const shown = over ? ids.slice(0, MAX_TILED - 1) : ids;
  const n = shown.length + (over ? 1 : 0);
  if (!n) return { rects, more: null };
  // with only one or two people, tiles may grow taller than 16:9 to use the room (like Meet)
  const g = bestGrid(n, W, H, gap);
  const loose = n <= 2;
  const tw = loose ? (W - gap * (g.cols - 1)) / g.cols : g.w;
  const th = loose ? Math.min((H - gap * (g.rows - 1)) / g.rows, tw * 0.9) : g.h;
  const top = (H - (g.rows * th + gap * (g.rows - 1))) / 2;
  const slots: Rect[] = [];
  for (let r = 0; r < g.rows; r++) {
    const inRow = Math.min(g.cols, n - r * g.cols);
    const left = (W - (inRow * tw + gap * (inRow - 1))) / 2;
    for (let c = 0; c < inRow; c++) slots.push({ x: left + c * (tw + gap), y: top + r * (th + gap), w: tw, h: th });
  }
  shown.forEach((id, i) => rects.set(id, slots[i]));
  return { rects, more: over ? { rect: slots[n - 1], count: ids.length - shown.length } : null };
};

export function placeTiles(mode: LayoutMode, mainId: number | null, ids: number[], W: number, H: number, gap = 10): Placement {
  if (W <= 0 || H <= 0) return { rects: new Map(), more: null };
  const main = mainId !== null && ids.includes(mainId) ? mainId : ids[0];
  if (mode === "tiled" || ids.length <= 1 || main === undefined) return tiled(ids, W, H, gap);
  const rects = new Map<number, Rect>();
  if (mode === "spotlight") {
    rects.set(main, { x: 0, y: 0, w: W, h: H });
    return { rects, more: null };
  }
  const rest = ids.filter((id) => id !== main);
  const side = W >= 560 && W / H >= 1.05; // a column on the right; otherwise a strip along the bottom
  if (side) {
    const sw = Math.max(150, Math.min(300, W * 0.22));
    const th = sw / RATIO;
    rects.set(main, { x: 0, y: 0, w: W - sw - gap, h: H });
    const fit = Math.max(1, Math.floor((H + gap) / (th + gap)));
    const over = rest.length > fit;
    const shown = over ? rest.slice(0, fit - 1) : rest;
    const count = shown.length + (over ? 1 : 0);
    const top = (H - (count * th + gap * (count - 1))) / 2;
    const x = W - sw;
    shown.forEach((id, i) => rects.set(id, { x, y: top + i * (th + gap), w: sw, h: th }));
    return { rects, more: over ? { rect: { x, y: top + shown.length * (th + gap), w: sw, h: th }, count: rest.length - shown.length } : null };
  }
  const sh = Math.max(70, Math.min(130, H * 0.22));
  const tw = sh * RATIO;
  rects.set(main, { x: 0, y: 0, w: W, h: H - sh - gap });
  const fit = Math.max(1, Math.floor((W + gap) / (tw + gap)));
  const over = rest.length > fit;
  const shown = over ? rest.slice(0, fit - 1) : rest;
  const count = shown.length + (over ? 1 : 0);
  const left = (W - (count * tw + gap * (count - 1))) / 2;
  const y = H - sh;
  shown.forEach((id, i) => rects.set(id, { x: left + i * (tw + gap), y, w: tw, h: sh }));
  return { rects, more: over ? { rect: { x: left + shown.length * (tw + gap), y, w: tw, h: sh }, count: rest.length - shown.length } : null };
}

export const readLayoutChoice = (): LayoutChoice => {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    return v === "tiled" || v === "spotlight" || v === "sidebar" ? v : "auto";
  } catch {
    return "auto";
  }
};
