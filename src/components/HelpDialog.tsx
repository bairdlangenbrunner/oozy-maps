import { useCallback, useRef } from "react";
import { useSwipeAway } from "../lib/useSwipeAway";

interface Entry {
  name: string;
  text: string;
}

const SECTIONS: { title: string; entries: Entry[] }[] = [
  {
    title: "the map",
    entries: [
      { name: "projection", text: "how the round globe is flattened onto the page. the button below the map opens a list of all 58, grouped by what they keep true: shape, area, distance, and so on. each shows a small drawing of its outline, as does the button, and the one in use is outlined." },
      { name: "graticule", text: "shows or hides the grid of latitude and longitude lines." },
      { name: "colors", text: "paints the map in a tie-dye pattern. the button below the map opens a list of color schemes, each with a swatch: the plain default, then smooth gradients, then flat stripes. the colors are attached to the globe, so they turn with it and bend with the waves." },
    ],
  },
  {
    title: "how the globe turns",
    entries: [
      { name: "wander speed", text: "how fast the globe turns. at 0 it holds still." },
      { name: "wander amount", text: "how far the globe swings from its starting view, in degrees. with free drift on, it sets how fast the globe travels instead." },
      { name: "jitter", text: "how much small wobble rides on the main swing. low is a slow, gliding drift. high is twitchy." },
      { name: "lon/lat ratio", text: "east-west turning versus north-south. above 1 favors east-west, below 1 favors north-south." },
      { name: "free drift", text: "lets the globe keep traveling in whatever direction it is heading, instead of swinging back and forth around its starting view." },
    ],
  },
  {
    title: "the waves",
    entries: [
      { name: "wave amplitude", text: "how far the waves push the land and lines around. at 0 there are no waves." },
      { name: "wave frequency", text: "how close together the waves are. low gives broad swells, high gives tight ripples. the waves stay put on screen while the globe turns through them." },
      { name: "padlock", text: "the small lock after each slider. a locked slider keeps its value when you press randomize." },
    ],
  },
  {
    title: "buttons",
    entries: [
      { name: "ooze controls", text: "on a phone, opens the sliders in a panel at the bottom of the screen. tap the map, tap ×, or swipe it away in any direction to close it." },
      { name: "pause / play", text: "stops and restarts the motion. if your system is set to reduce motion, the map starts paused." },
      { name: "reset", text: "puts every slider, the graticule, free drift, and the projection back to the defaults. the colors and the random pattern stay." },
      { name: "randomize", text: "picks a new projection, a new random pattern, and new values for every slider you haven't locked." },
      { name: "save gif / save mp4", text: "renders an 8 second loop of the current map as a square video, sized for instagram." },
      { name: "? and ☾ / ☀", text: "the two round buttons at the top right. ? opens this guide, and ☾ / ☀ switches between light and dark." },
      { name: "popups", text: "on a phone, swipe any popup away in any direction to close it." },
    ],
  },
];

export default function HelpDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  // Where the current drag started, or null when not dragging.
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  // Set when a drag moved the popup, so the click that ends it doesn't close it.
  const moved = useRef(false);
  const close = useCallback(() => ref.current?.close(), []);
  useSwipeAway(ref, close);

  const onPointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    const el = ref.current;
    // Buttons keep working, and a press on the backdrop (the dialog itself,
    // outside the box) is left to the close-on-click handler. Touch is left to
    // useSwipeAway, so a finger can scroll or swipe the popup away.
    if (!el || e.pointerType === "touch" || e.button !== 0 || e.target === el || (e.target as Element).closest("button")) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
    el.classList.add("dragging");
    el.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDialogElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !ref.current) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) moved.current = true;
    ref.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  // On release the popup glides back to the center (see .help-dialog's transition).
  const endDrag = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (!drag.current || drag.current.id !== e.pointerId || !ref.current) return;
    drag.current = null;
    ref.current.classList.remove("dragging");
    ref.current.style.transform = "";
  };

  return (
    <>
      <button className="help-toggle" onClick={() => ref.current?.showModal()} aria-label="what the controls do">
        ?
      </button>
      <dialog
        ref={ref}
        className="help-dialog"
        aria-labelledby="help-title"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={(e) => {
          if (moved.current) {
            moved.current = false;
            return;
          }
          // A click on the backdrop lands on the dialog itself; close then.
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <div className="help-body">
          <div className="help-header">
            <h2 id="help-title">what the controls do</h2>
            <button className="help-close" onClick={() => ref.current?.close()} aria-label="close">
              ×
            </button>
          </div>
          <p className="help-intro">
            a globe drawn in lines, turned by a wandering noise field and warped by waves. every setting is saved in
            the link, so sharing the url shares exactly this map.
          </p>
          {SECTIONS.map((s) => (
            <section key={s.title}>
              <h3>{s.title}</h3>
              <dl>
                {s.entries.map((e) => (
                  <div key={e.name} className="help-entry">
                    <dt>{e.name}</dt>
                    <dd>{e.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </dialog>
    </>
  );
}
