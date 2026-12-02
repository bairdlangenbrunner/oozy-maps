import { useCallback, useRef } from "react";
import { useSwipeAway } from "../lib/useSwipeAway";
import { allProjections, outlineThumb, projectionGroups, THUMB_H, THUMB_W } from "../data/projections";
import type { ProjectionDef } from "../types";

// The projection's outline alone, so its shape shows at a glance.
function OutlineThumb({ def }: { def: ProjectionDef }) {
  return (
    <svg className="outline-thumb" width={THUMB_W} height={THUMB_H} aria-hidden="true">
      <path d={outlineThumb(def)} />
    </svg>
  );
}

interface Props {
  value: string;
  onChange: (name: string) => void;
}

// A button showing the current projection; it opens a popup with every
// projection as a button, grouped by category, the active one outlined like
// the active color scheme, each with a tiny drawing of its outline. Picking one closes the popup; on a phone it can
// also be swiped away.
export default function ProjectionPicker({ value, onChange }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => ref.current?.close(), []);
  useSwipeAway(ref, close);
  const current = allProjections.find((p) => p.name === value);
  return (
    <>
      <button className="control-btn picker-option projection-btn" onClick={() => ref.current?.showModal()} aria-haspopup="dialog">
        {current && <OutlineThumb def={current} />}
        <span className="projection-btn-label">{value}</span>
      </button>
      <dialog
        ref={ref}
        className="help-dialog picker-dialog"
        aria-labelledby="projection-title"
        // A click on the backdrop lands on the dialog itself; close then.
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <div className="help-body">
          <div className="help-header">
            <h2 id="projection-title">projection</h2>
            <button className="help-close" onClick={() => ref.current?.close()} aria-label="close">
              ×
            </button>
          </div>
          {projectionGroups.map((group) => (
            <section key={group.label}>
              <h3>{group.label}</h3>
              <div className="picker-options">
                {group.projections.map((p) => (
                  <button
                    key={p.name}
                    className={`control-btn picker-option${p.name === value ? " on" : ""}`}
                    aria-pressed={p.name === value}
                    onClick={() => {
                      onChange(p.name);
                      ref.current?.close();
                    }}
                  >
                    <OutlineThumb def={p} />
                    {p.name}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </dialog>
    </>
  );
}
