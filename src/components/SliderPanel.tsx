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
  { key: "noiseFrequency", label: "noise frequency", min: 0.1, max: 5.0, step: 0.1 },
  { key: "noiseOctaves", label: "noise octaves", min: 1, max: 6, step: 1 },
  { key: "noiseLacunarity", label: "lacunarity", min: 1.0, max: 4.0, step: 0.1 },
  { key: "noisePersistence", label: "persistence", min: 0.1, max: 0.9, step: 0.05 },
  { key: "lonLatRatio", label: "lon/lat ratio", min: 0.2, max: 5.0, step: 0.1 },
  { key: "rotationSmoothing", label: "smoothing", min: 0, max: 1.0, step: 0.05 },
  { key: "waveAmplitude", label: "wave amplitude", min: 0, max: 15, step: 0.5 },
  { key: "waveFrequency", label: "wave frequency", min: 0.5, max: 10.0, step: 0.5 },
  { key: "waveSpeed", label: "wave speed", min: 0, max: 1.0, step: 0.05 },
];

interface Props {
  params: MapParams;
  onChange: (key: NumericParamKey, value: number) => void;
  onToggleBool: (key: "showGraticule") => void;
  freeDrift: boolean;
  onToggleFreeDrift: () => void;
}

export default function SliderPanel({ params, onChange, onToggleBool, freeDrift, onToggleFreeDrift }: Props) {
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
          </div>
        ))}
      </div>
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
  );
}
