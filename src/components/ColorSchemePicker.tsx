import { useCallback, useRef } from "react";
import { useSwipeAway } from "../lib/useSwipeAway";
import { COLOR_SCHEMES, schemeGradient, type ColorScheme, type ColorSchemeName } from "../lib/colorSchemes";
import { PALETTE } from "../theme";
import type { Theme } from "../types";

interface Props {
  value: ColorSchemeName;
  theme: Theme;
  onChange: (name: ColorSchemeName) => void;
}

function Swatch({ scheme, theme }: { scheme: ColorScheme; theme: Theme }) {
  return (
    <span
      className="scheme-swatch"
      style={{ background: schemeGradient(scheme, theme, PALETTE[theme].fg) }}
      aria-hidden="true"
    />
  );
}

// The popup's sections: the plain ink on its own, then the blended schemes,
// then the flat-striped ones.
const groups: { label: string | null; schemes: ColorScheme[] }[] = [
  { label: null, schemes: COLOR_SCHEMES.filter((s) => !s.ramp) },
  { label: "gradients", schemes: COLOR_SCHEMES.filter((s) => s.ramp && !s.ramp.light.bands) },
  { label: "stripes", schemes: COLOR_SCHEMES.filter((s) => s.ramp?.light.bands) },
];

// A button showing the current color scheme; it opens a popup with every
// scheme as a button, the active one outlined, each with a swatch of its
// colors. Works like ProjectionPicker: picking one closes the popup, and on a
// phone it can also be swiped away.
export default function ColorSchemePicker({ value, theme, onChange }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => ref.current?.close(), []);
  useSwipeAway(ref, close);
  const current = COLOR_SCHEMES.find((s) => s.name === value);
  return (
    <div className="scheme-row">
      <span className="slider-label">colors</span>
      <button className="control-btn picker-option projection-btn" onClick={() => ref.current?.showModal()} aria-haspopup="dialog">
        {current && <Swatch scheme={current} theme={theme} />}
        <span className="projection-btn-label">{current?.label ?? value}</span>
      </button>
      <dialog
        ref={ref}
        className="help-dialog picker-dialog"
        aria-labelledby="colors-title"
        // A click on the backdrop lands on the dialog itself; close then.
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <div className="help-body">
          <div className="help-header">
            <h2 id="colors-title">colors</h2>
            <button className="help-close" onClick={() => ref.current?.close()} aria-label="close">
              ×
            </button>
          </div>
          {groups.map((g) => (
            <section key={g.label ?? "plain"}>
              {g.label && <h3>{g.label}</h3>}
              <div className="picker-options">
                {g.schemes.map((s) => (
                  <button
                    key={s.name}
                    className={`control-btn picker-option${s.name === value ? " on" : ""}`}
                    aria-pressed={s.name === value}
                    onClick={() => {
                      onChange(s.name);
                      ref.current?.close();
                    }}
                  >
                    <Swatch scheme={s} theme={theme} />
                    {s.label}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </dialog>
    </div>
  );
}
