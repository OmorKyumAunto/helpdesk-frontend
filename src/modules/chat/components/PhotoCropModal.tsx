import React, { useCallback, useEffect, useRef, useState } from "react";
import { Modal, Slider } from "antd";
import { ZoomIn, ZoomOut } from "lucide-react";
import "./photoChanger.css";

/* "Move and zoom": the picked picture under a round guide; drag (or the arrow keys) to move it, the slider
   (or the wheel, + and -) to zoom. "Use photo" gives a 400 x 400 JPEG of what is inside the square, the
   same as the phone app makes. */

const VIEW = 300; // the square shown, in CSS pixels
const OUT = 400; // the saved photo's side
const MAX_ZOOM = 5;

type Props = {
  file: File | null;
  title?: string;
  saving?: boolean;
  onCancel: () => void;
  onDone: (jpeg: Blob) => void;
};

const PhotoCropModal: React.FC<Props> = ({ file, title = "Move and zoom", saving = false, onCancel, onDone }) => {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);

  // the picture, read in the browser (it is uploaded only after cropping)
  useEffect(() => {
    setImg(null);
    setFailed(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    if (!file) return;
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => setImg(el);
    el.onerror = () => setFailed(true);
    el.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // the smallest scale that still covers the square, times the zoom
  const base = img ? Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight) : 1;
  const scale = base * zoom;
  const w = img ? img.naturalWidth * scale : VIEW;
  const h = img ? img.naturalHeight * scale : VIEW;

  /** Keeps the picture covering the whole square. */
  const clamp = useCallback(
    (o: { x: number; y: number }, ww = w, hh = h) => ({
      x: Math.min((ww - VIEW) / 2, Math.max((VIEW - ww) / 2, o.x)),
      y: Math.min((hh - VIEW) / 2, Math.max((VIEW - hh) / 2, o.y)),
    }),
    [w, h]
  );

  const setZoomKeep = (z: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, z));
    if (!img) return setZoom(next);
    const ratio = next / zoom;
    const nw = img.naturalWidth * base * next;
    const nh = img.naturalHeight * base * next;
    setZoom(next);
    setOffset((o) => clamp({ x: o.x * ratio, y: o.y * ratio }, nw, nh));
  };

  const left = (VIEW - w) / 2 + offset.x;
  const top = (VIEW - h) / 2 + offset.y;

  const crop = () => {
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff"; // a transparent PNG gets a white background, as a JPEG has no transparency
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, -left / scale, -top / scale, VIEW / scale, VIEW / scale, 0, 0, OUT, OUT);
    canvas.toBlob((blob) => blob && onDone(blob), "image/jpeg", 0.85);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 30 : 10;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setOffset((o) => clamp({ x: o.x + dx, y: o.y + dy }));
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setZoomKeep(zoom + 0.2);
    } else if (e.key === "-") {
      e.preventDefault();
      setZoomKeep(zoom - 0.2);
    }
  };

  return (
    <Modal
      open={!!file}
      title={title}
      centered
      width={380}
      okText="Use photo"
      cancelText="Cancel"
      onOk={crop}
      onCancel={onCancel}
      okButtonProps={{ disabled: !img, loading: saving }}
      cancelButtonProps={{ disabled: saving }}
      maskClosable={!saving}
      closable={!saving}
      destroyOnClose
    >
      <div className="phx-crop">
        <div
          className="phx-crop-view"
          style={{ width: VIEW, height: VIEW }}
          tabIndex={0}
          role="application"
          aria-label="Photo position. Drag or use the arrow keys to move it, plus and minus to zoom."
          onKeyDown={onKey}
          onWheel={(e) => setZoomKeep(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
          onPointerDown={(e) => {
            if (!img) return;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            setOffset(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }));
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          {img && (
            <img
              src={img.src}
              alt=""
              draggable={false}
              className="phx-crop-img"
              style={{ width: w, height: h, transform: `translate(${left}px, ${top}px)` }}
            />
          )}
          {!img && <div className="phx-crop-wait">{failed ? "That picture couldn't be opened. Try another one." : "Opening…"}</div>}
          <div className="phx-crop-ring" aria-hidden="true" />
        </div>
        <div className="phx-crop-zoom">
          <button type="button" aria-label="Zoom out" onClick={() => setZoomKeep(zoom - 0.25)} disabled={!img || zoom <= 1}>
            <ZoomOut size={16} />
          </button>
          <Slider min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={(v) => setZoomKeep(Number(v))} disabled={!img} tooltip={{ open: false }} aria-label="Zoom" />
          <button type="button" aria-label="Zoom in" onClick={() => setZoomKeep(zoom + 0.25)} disabled={!img || zoom >= MAX_ZOOM}>
            <ZoomIn size={16} />
          </button>
        </div>
        <p className="phx-crop-hint">Drag to move · scroll or use the slider to zoom</p>
      </div>
    </Modal>
  );
};

export default PhotoCropModal;
