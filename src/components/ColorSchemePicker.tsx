import { COLOR_SCHEMES, schemeGradient, type ColorSchemeName } from "../lib/colorSchemes";
import { PALETTE } from "../theme";
import type { Theme } from "../types";

interface Props {
  value: ColorSchemeName;
  theme: Theme;
  onChange: (name: ColorSchemeName) => void;
}

export default function ColorSchemePicker({ value, theme, onChange }: Props) {
  return (
    <div className="scheme-row" role="radiogroup" aria-label="colors">
      <span className="slider-label">colors</span>
      <div className="scheme-options">
        {COLOR_SCHEMES.map((s) => (
          <button
            key={s.name}
            role="radio"
            aria-checked={s.name === value}
            className={`scheme-option${s.name === value ? " on" : ""}`}
            onClick={() => onChange(s.name)}
          >
            <span
              className="scheme-swatch"
              style={{ background: schemeGradient(s, theme, PALETTE[theme].fg) }}
              aria-hidden="true"
            />
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
