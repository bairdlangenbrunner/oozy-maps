import { useId } from "react";
import type { MapParams, NumericParamKey } from "../types";

interface SliderDef {
  key: NumericParamKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

const sliders: SliderDef[] = [
  { key: "wanderSpeed", label: "wander speed", min: 0.0, max: 2.0, step: 0.01 },
  { key: "wanderAmount", label: "wander amount", min: 0, max: 180, step: 1 },
  { key: "jitter", label: "jitter", min: 0, max: 1, step: 0.01 },
  { key: "lonLatRatio", label: "lon/lat ratio", min: 0.2, max: 5.0, step: 0.1 },
  { key: "waveAmplitude", label: "wave amplitude", min: 0, max: 15, step: 0.5 },
  { key: "waveFrequency", label: "wave frequency", min: 0.5, max: 10.0, step: 0.5 },
];

interface Props {
  params: MapParams;
  onChange: (key: NumericParamKey, value: number) => void;
  onToggleBool: (key: "showGraticule") => void;
  freeDrift: boolean;
  onToggleFreeDrift: () => void;
  /** Sliders that randomize leaves alone. */
  locked: ReadonlySet<NumericParamKey>;
  onToggleLock: (key: NumericParamKey) => void;
}

/** A small padlock, shut when locked and open otherwise. */
function LockIcon({ shut }: { shut: boolean }) {
  return (
    <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true">
      <rect x="1" y="6" width="10" height="7.5" rx="1.5" fill={shut ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" />
      <path d={shut ? "M3.2 6V4.2a2.8 2.8 0 0 1 5.6 0V6" : "M3.2 6V4.2a2.8 2.8 0 0 1 5.5-.8"} fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export default function SliderPanel({ params, onChange, onToggleBool, freeDrift, onToggleFreeDrift, locked, onToggleLock }: Props) {
  const idPrefix = useId();
  return (
    <div className="slider-panel">
      <div className="slider-grid">
        {sliders.map((s) => (
          <div key={s.key} className="slider-row">
            <label className="slider-label" htmlFor={`${idPrefix}-${s.key}`}>
              {s.label}
            </label>
            <input
              id={`${idPrefix}-${s.key}`}
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={params[s.key]}
              onChange={(e) => onChange(s.key, parseFloat(e.target.value))}
            />
            <span className="slider-value">
              {s.step >= 1
                ? params[s.key]
                : params[s.key].toFixed(s.step < 0.1 ? 2 : 1)}
            </span>
            <button
              className={`lock-btn${locked.has(s.key) ? " on" : ""}`}
              onClick={() => onToggleLock(s.key)}
              aria-pressed={locked.has(s.key)}
              aria-label={`lock ${s.label} so randomize keeps it`}
              title={locked.has(s.key) ? "locked: randomize keeps this" : "lock so randomize keeps this"}
            >
              <LockIcon shut={locked.has(s.key)} />
            </button>
          </div>
        ))}
      </div>
      {/* Same two columns as the sliders, so free drift lines up with the right column. */}
      <div className="slider-grid toggle-grid">
        <div className="toggle-row">
          <label className="slider-label">graticule</label>
          <button
            className={`slide-toggle${params.showGraticule ? " on" : ""}`}
            onClick={() => onToggleBool("showGraticule")}
            role="switch"
            aria-checked={params.showGraticule}
          >
            <span className="slide-toggle-knob" />
          </button>
        </div>
        <div className="toggle-row">
          <label className="slider-label">free drift</label>
          <button
            className={`slide-toggle${freeDrift ? " on" : ""}`}
            onClick={onToggleFreeDrift}
            role="switch"
            aria-checked={freeDrift}
          >
            <span className="slide-toggle-knob" />
          </button>
        </div>
      </div>
    </div>
  );
}
