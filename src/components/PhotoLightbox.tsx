import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

const MIN_SCALE = 1;
const MAX_SCALE = 5;

interface View {
  scale: number;
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Full-screen photo viewer for reading meter details.
 *
 * The app disables page-level zoom (so form inputs do not zoom on focus), so
 * this viewer implements its own pinch, wheel, double-tap and button zoom.
 */
export function PhotoLightbox({
  url,
  label,
  onClose,
}: {
  url: string;
  label?: string;
  onClose: () => void;
}) {
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [interacting, setInteracting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const viewRef = useRef(view);
  const stageRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const didDrag = useRef(false);
  const lastTap = useRef(0);
  const lastPointerType = useRef<string>("mouse");

  const apply = useCallback((next: View) => {
    const scale = clamp(next.scale, MIN_SCALE, MAX_SCALE);
    const stage = stageRef.current;
    const maxX = stage ? (stage.clientWidth * (scale - 1)) / 2 : 0;
    const maxY = stage ? (stage.clientHeight * (scale - 1)) / 2 : 0;
    const value: View =
      scale <= MIN_SCALE
        ? { scale: MIN_SCALE, x: 0, y: 0 }
        : {
            scale,
            x: clamp(next.x, -maxX, maxX),
            y: clamp(next.y, -maxY, maxY),
          };
    viewRef.current = value;
    setView(value);
  }, []);

  const reset = useCallback(() => apply({ scale: 1, x: 0, y: 0 }), [apply]);

  const toggleZoom = useCallback(() => {
    apply(
      viewRef.current.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 },
    );
  }, [apply]);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    reset();
    pointers.current.clear();
    drag.current = null;
    pinch.current = null;
  }, [url, reset]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const current = viewRef.current;
      apply({
        ...current,
        scale: current.scale * Math.exp(-event.deltaY * 0.0015),
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [apply]);

  const zoomBy = (delta: number) => {
    const current = viewRef.current;
    apply({ ...current, scale: current.scale + delta });
  };

  const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastPointerType.current = event.pointerType;
    setInteracting(true);
    didDrag.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      pinch.current = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        scale: viewRef.current.scale,
      };
      drag.current = null;
    } else if (pointers.current.size === 1) {
      drag.current = { x: event.clientX, y: event.clientY, view: viewRef.current };
      pinch.current = null;
    }
  };

  const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = Array.from(pointers.current.values());
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      apply({
        ...viewRef.current,
        scale: pinch.current.scale * (distance / pinch.current.distance),
      });
      didDrag.current = true;
      return;
    }

    if (pointers.current.size === 1 && drag.current) {
      const dx = event.clientX - drag.current.x;
      const dy = event.clientY - drag.current.y;
      if (Math.hypot(dx, dy) > 4) didDrag.current = true;
      apply({
        ...drag.current.view,
        x: drag.current.view.x + dx,
        y: drag.current.view.y + dy,
      });
    }
  };

  const pointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) {
      setInteracting(false);
      drag.current = null;
    } else {
      const [remaining] = Array.from(pointers.current.values());
      drag.current = { x: remaining.x, y: remaining.y, view: viewRef.current };
    }

    if (wasSingle && event.pointerType !== "mouse" && !didDrag.current) {
      const now = Date.now();
      if (now - lastTap.current < 320) {
        lastTap.current = 0;
        toggleZoom();
      } else {
        lastTap.current = now;
      }
    }
  };

  const cancel = () => {
    pointers.current.clear();
    pinch.current = null;
    drag.current = null;
    setInteracting(false);
  };

  const backdropClick = () => {
    if (didDrag.current) {
      didDrag.current = false;
      return;
    }
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[95] h-[100dvh] w-full overflow-hidden bg-black"
      role="dialog"
      aria-modal="true"
      aria-label={label ? `${label} viewer` : "Photo viewer"}
    >
      <div
        ref={stageRef}
        className="absolute inset-0 touch-none"
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={cancel}
        onDoubleClick={() => {
          if (lastPointerType.current === "mouse") toggleZoom();
        }}
      >
        <div
          className="absolute inset-0 flex items-center justify-center overflow-hidden"
          onClick={backdropClick}
        >
          {!loaded && !failed ? (
            <p className="absolute text-sm text-white/60">Loading photo…</p>
          ) : null}
          {failed ? (
            <p className="absolute px-6 text-center text-sm text-white/70">
              Could not load this photo. Close and try again.
            </p>
          ) : null}
          <img
            src={url}
            alt={label ?? "Photo"}
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => {
              setFailed(true);
              setLoaded(false);
            }}
            onClick={(event) => event.stopPropagation()}
            className={`max-h-full max-w-full select-none object-contain ${
              loaded ? "opacity-100" : "opacity-0"
            }`}
            style={{
              transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
              transformOrigin: "center center",
              transition: interacting ? "none" : "transform 120ms ease-out",
              willChange: "transform",
            }}
          />
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 bg-gradient-to-b from-black/80 to-transparent px-3 pb-8 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <div className="pointer-events-auto min-w-0">
          <p className="truncate text-sm font-semibold text-white">{label ?? "Photo"}</p>
          <p className="text-[10px] text-white/60">Pinch or scroll to zoom · drag to move</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close photo"
          className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white active:bg-white/25"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-center gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-10">
        <button
          type="button"
          onClick={() => zoomBy(-0.5)}
          disabled={view.scale <= MIN_SCALE}
          aria-label="Zoom out"
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-lg font-bold text-white active:bg-white/25 disabled:opacity-30"
        >
          −
        </button>
        <span className="min-w-[64px] text-center text-xs font-semibold tabular-nums text-white">
          {Math.round(view.scale * 100)}%
        </span>
        <button
          type="button"
          onClick={() => zoomBy(0.5)}
          disabled={view.scale >= MAX_SCALE}
          aria-label="Zoom in"
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-lg font-bold text-white active:bg-white/25 disabled:opacity-30"
        >
          +
        </button>
        <button
          type="button"
          onClick={reset}
          className="pointer-events-auto ml-1 rounded-full bg-white/15 px-3 py-2 text-[11px] font-semibold text-white active:bg-white/25"
        >
          Reset
        </button>
      </div>
    </div>,
    document.body,
  );
}
