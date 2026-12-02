import { useEffect, type RefObject } from "react";

/** How far (px) or how fast (px per ms) a swipe must go to dismiss. */
const DISTANCE = 80;
const SPEED = 0.5;
/** Movement (px) before a touch counts as a swipe or a scroll. */
const SLOP = 8;

/**
 * Lets a touch user swipe a popup away. The popup follows the finger; let go
 * past DISTANCE (or with a quick flick) and `close` runs, otherwise it springs
 * back. The element is also its own scroll container, so a vertical swipe only
 * moves it when its content is already scrolled to that end: drag down from
 * the top, or up from the bottom. Otherwise the touch scrolls as usual.
 *
 * A swipe works in any direction: sideways always, and up or down when the
 * content is at that end (or doesn't scroll at all). The popup flies out the
 * way it was thrown, then `close` runs.
 *
 * Touch only: mouse dragging of the help popup is handled in HelpDialog.
 */
export function useSwipeAway(ref: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number; t: number; top: boolean; bottom: boolean } | null = null;
    // Null until the gesture is decided; then "swipe" or "scroll".
    let mode: "swipe" | "scroll" | null = null;
    let dx = 0;
    let dy = 0;

    const reset = () => {
      el.classList.remove("dragging");
      el.style.transform = "";
      el.style.opacity = "";
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      start = {
        x: t.clientX,
        y: t.clientY,
        t: e.timeStamp,
        top: el.scrollTop <= 0,
        bottom: el.scrollTop + el.clientHeight >= el.scrollHeight - 1,
      };
      mode = null;
      dx = dy = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!start || mode === "scroll") return;
      const t = e.touches[0];
      const x = t.clientX - start.x;
      const y = t.clientY - start.y;
      if (mode === null) {
        if (Math.abs(x) < SLOP && Math.abs(y) < SLOP) return;
        const sideways = Math.abs(x) > Math.abs(y);
        const ok = sideways || (y > 0 && start.top) || (y < 0 && start.bottom);
        mode = ok ? "swipe" : "scroll";
        if (mode === "scroll") return;
        el.classList.add("dragging");
      }
      e.preventDefault();
      dx = x;
      dy = y;
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      el.style.opacity = String(Math.max(0.3, 1 - Math.hypot(dx, dy) / 400));
    };

    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const swiped = mode === "swipe";
      const dist = Math.hypot(dx, dy);
      const speed = dist / Math.max(1, e.timeStamp - start.t);
      start = null;
      mode = null;
      if (!swiped) return;
      if (dist < DISTANCE && speed < SPEED) {
        reset(); // the CSS transition springs it back
        return;
      }
      // Fly out along the swipe, then close and put it back for next time.
      const k = Math.max(window.innerWidth, window.innerHeight) / dist;
      el.classList.remove("dragging");
      el.style.transition = "transform 0.2s ease-in, opacity 0.2s ease-in";
      el.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      el.style.opacity = "0";
      window.setTimeout(() => {
        close();
        // Put it back only once it's hidden (the sheet hides through a React
        // state change, a moment later), with no transition so it doesn't
        // visibly glide home.
        window.setTimeout(() => {
          el.style.transition = "none";
          reset();
          void el.offsetHeight;
          el.style.transition = "";
        }, 300);
      }, 200);
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [ref, close]);
}
