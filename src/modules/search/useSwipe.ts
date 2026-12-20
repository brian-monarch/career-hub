import { useRef, useState, type PointerEvent } from "react";

/** How far a row must travel before letting go triggers its action. */
export const SWIPE_THRESHOLD = 96;
/** Touches this close to the screen edge belong to the browser's back and forward gestures. */
const EDGE = 24;
/** Movement before we decide whether the finger is scrolling or swiping. */
const SLOP = 10;

type Drag = { id: number; x: number; y: number; engaged: boolean; dx: number };

/**
 * Horizontal swipe on touch screens, like a mail app. Vertical movement is left to the
 * page so scrolling still works; mouse and pen are ignored so desktop clicks and text
 * selection behave as before.
 */
export function useSwipe({ enabled, onLeft, onRight }: { enabled: boolean; onLeft?: () => void; onRight?: () => void }) {
  const [dx, setDx] = useState(0);
  const drag = useRef<Drag | null>(null);
  const justSwiped = useRef(false);

  const reset = () => {
    drag.current = null;
    setDx(0);
  };

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!enabled || e.pointerType !== "touch") return;
      if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, engaged: false, dx: 0 };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      let mx = e.clientX - d.x;
      const my = e.clientY - d.y;
      if (!d.engaged) {
        if (Math.abs(mx) < SLOP && Math.abs(my) < SLOP) return;
        if (Math.abs(my) >= Math.abs(mx)) {
          drag.current = null; // a scroll, not a swipe
          return;
        }
        d.engaged = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      // Only travel in directions that do something, with resistance past the threshold.
      if ((mx > 0 && !onRight) || (mx < 0 && !onLeft)) mx = 0;
      const over = Math.abs(mx) - SWIPE_THRESHOLD;
      if (over > 0) mx = Math.sign(mx) * (SWIPE_THRESHOLD + over * 0.35);
      d.dx = mx;
      setDx(mx);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      if (d.engaged) {
        justSwiped.current = true;
        setTimeout(() => (justSwiped.current = false), 400);
        if (d.dx >= SWIPE_THRESHOLD) onRight?.();
        else if (d.dx <= -SWIPE_THRESHOLD) onLeft?.();
      }
      reset();
    },
    onPointerCancel: reset,
  };

  return {
    dx,
    dragging: drag.current?.engaged ?? false,
    handlers,
    /** True once after a swipe, so the row's tap-to-expand can ignore the click that follows. */
    consumeSwipe: () => {
      const was = justSwiped.current;
      justSwiped.current = false;
      return was;
    },
  };
}
