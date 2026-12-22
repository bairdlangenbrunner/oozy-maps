import type { GeoProjection } from "d3-geo";

export interface ProjectionDef {
  name: string;
  fn: () => GeoProjection;
  conic?: boolean;
  /** How many points a star-shaped map has. */
  star?: number;
}

export interface ProjectionGroup {
  label: string;
  projections: ProjectionDef[];
}

export interface MapParams {
  wanderSpeed: number;
  wanderAmount: number;
  /** 0 to 1; stands for the wander noise octaves and smoothing (see wanderShape). */
  jitter: number;
  lonLatRatio: number;
  graticuleStep: number;
  lineWidth: number;
  waveAmplitude: number;
  waveFrequency: number;
  showGraticule: boolean;
}

// Keys of MapParams whose values are numbers (i.e. slider-controllable)
export type NumericParamKey = {
  [K in keyof MapParams]: MapParams[K] extends number ? K : never;
}[keyof MapParams];

export type Theme = "light" | "dark";
