import type { NumericParamKey } from "../types";

interface SliderDef {
  key: NumericParamKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const sliders: SliderDef[] = [
  { key: "wanderSpeed", label: "wander speed", min: 0.0, max: 2.0, step: 0.01 },
  { key: "wanderAmount", label: "wander amount", min: 0, max: 180, step: 1 },
  { key: "jitter", label: "jitter", min: 0, max: 1, step: 0.01 },
  { key: "lonLatRatio", label: "lon/lat ratio", min: 0.2, max: 5.0, step: 0.1 },
  { key: "waveAmplitude", label: "wave amplitude", min: 0, max: 15, step: 0.1 },
  { key: "waveFrequency", label: "wave frequency", min: 0.5, max: 10.0, step: 0.1 },
];

/** The range each number may have, also for values that come in through a link. */
export const PARAM_RANGE: Record<NumericParamKey, [min: number, max: number]> = {
  // No sliders for these two, only links. A tiny grid step would hang the page.
  graticuleStep: [5, 90],
  lineWidth: [0.25, 8],
  ...(Object.fromEntries(sliders.map((s) => [s.key, [s.min, s.max]])) as Record<Exclude<NumericParamKey, "graticuleStep" | "lineWidth">, [number, number]>),
};
