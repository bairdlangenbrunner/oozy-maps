import type { GeoProjection } from "d3-geo";

export interface ProjectionDef {
  name: string;
  fn: () => GeoProjection;
  conic?: boolean;
}

export interface ProjectionGroup {
  label: string;
  projections: ProjectionDef[];
}

export interface MapParams {
  wanderSpeed: number;
  wanderAmount: number;
  noiseFrequency: number;
  noiseOctaves: number;
  noiseLacunarity: number;
  noisePersistence: number;
  lonLatRatio: number;
  rotationSmoothing: number;
  graticuleStep: number;
  lineWidth: number;
  waveAmplitude: number;
  waveFrequency: number;
  waveSpeed: number;
  showGraticule: boolean;
}

// Keys of MapParams whose values are numbers (i.e. slider-controllable)
export type NumericParamKey = {
  [K in keyof MapParams]: MapParams[K] extends number ? K : never;
}[keyof MapParams];

export type Theme = "light" | "dark";
