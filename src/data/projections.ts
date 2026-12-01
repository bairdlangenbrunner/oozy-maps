import * as d3 from "d3-geo";
import * as d3Proj from "d3-geo-projection";
import { geoInterruptedHomolosine } from "d3-geo-polygon";
import type { MapParams, ProjectionDef, ProjectionGroup } from "../types";

export const projectionGroups: ProjectionGroup[] = [
  {
    label: "conformal",
    projections: [
      { name: "mercator", fn: () => d3.geoMercator().precision(0.1) },
      {
        name: "transverse mercator",
        fn: () => d3.geoTransverseMercator().precision(0.1),
      },
      {
        name: "stereographic",
        fn: () => d3.geoStereographic().precision(0.1).clipAngle(140),
      },
      {
        name: "lambert conformal conic",
        fn: () =>
          d3.geoConicConformal().precision(0.1).parallels([30, 60]),
        conic: true,
      },
    ],
  },
  {
    label: "equal-area",
    projections: [
      { name: "mollweide", fn: () => d3Proj.geoMollweide().precision(0.1) },
      { name: "hammer", fn: () => d3Proj.geoHammer().precision(0.1) },
      { name: "sinusoidal", fn: () => d3Proj.geoSinusoidal().precision(0.1) },
      { name: "eckert IV", fn: () => d3Proj.geoEckert4().precision(0.1) },
      {
        name: "boggs eumorphic",
        fn: () => d3Proj.geoBoggs().precision(0.1),
      },
      { name: "eckert VI", fn: () => d3Proj.geoEckert6().precision(0.1) },
      {
        name: "conic equal-area",
        fn: () =>
          d3.geoConicEqualArea().precision(0.1).parallels([20, 60]),
        conic: true,
      },
      {
        name: "azimuthal equal-area",
        fn: () => d3.geoAzimuthalEqualArea().precision(0.1),
      },
      {
        name: "interrupted goode homolosine",
        fn: () => geoInterruptedHomolosine().precision(0.1),
      },
    ],
  },
  {
    label: "compromise",
    projections: [
      { name: "robinson", fn: () => d3Proj.geoRobinson().precision(0.1) },
      { name: "winkel tripel", fn: () => d3Proj.geoWinkel3().precision(0.1) },
      {
        name: "natural earth",
        fn: () => d3.geoNaturalEarth1().precision(0.1),
      },
      { name: "aitoff", fn: () => d3Proj.geoAitoff().precision(0.1) },
      {
        name: "kavrayskiy VII",
        fn: () => d3Proj.geoKavrayskiy7().precision(0.1),
      },
      { name: "patterson", fn: () => d3Proj.geoPatterson().precision(0.1) },
    ],
  },
  {
    label: "equidistant",
    projections: [
      {
        name: "equirectangular",
        fn: () => d3.geoEquirectangular().precision(0.1),
      },
      {
        name: "conic equidistant",
        fn: () =>
          d3.geoConicEquidistant().precision(0.1).parallels([20, 60]),
        conic: true,
      },
    ],
  },
  {
    label: "azimuthal",
    projections: [
      {
        name: "orthographic",
        fn: () => d3.geoOrthographic().precision(0.1).clipAngle(90),
      },
      {
        name: "gnomonic",
        fn: () => d3.geoGnomonic().precision(0.1).clipAngle(60),
      },
    ],
  },
  {
    label: "other",
    projections: [
      {
        name: "van der grinten",
        fn: () => d3Proj.geoVanDerGrinten().precision(0.1),
      },
      { name: "baker", fn: () => d3Proj.geoBaker().precision(0.1) },
      { name: "lagrange", fn: () => d3Proj.geoLagrange().precision(0.1) },
      { name: "august", fn: () => d3Proj.geoAugust().precision(0.1) },
      { name: "armadillo", fn: () => d3Proj.geoArmadillo().precision(0.1) },
      { name: "collignon", fn: () => d3Proj.geoCollignon().precision(0.1) },
      { name: "eisenlohr", fn: () => d3Proj.geoEisenlohr().precision(0.1) },
      { name: "gingery", fn: () => d3Proj.geoGingery().precision(0.1) },
      {
        name: "peirce quincuncial",
        fn: () => d3Proj.geoPeirceQuincuncial().precision(0.1),
      },
      {
        name: "berghaus star",
        fn: () => d3Proj.geoBerghaus().precision(0.1),
      },
      { name: "loximuthal", fn: () => d3Proj.geoLoximuthal().precision(0.1) },
      { name: "polyconic", fn: () => d3Proj.geoPolyconic().precision(0.1) },
      { name: "bottomley", fn: () => d3Proj.geoBottomley().precision(0.1) },
    ],
  },
];

export const allProjections: ProjectionDef[] = projectionGroups.flatMap(
  (g) => g.projections
);

export const defaultProjectionName = "interrupted goode homolosine";

// Conic projections can't fit/outline the full sphere — use a bounded
// graticule outline instead (matches the explicit clipExtent handling).
export const CONIC_EXTENT: [[number, number], [number, number]] = [
  [-180, -80],
  [180, 84],
];

export function getFitObject(def: ProjectionDef): d3.GeoPermissibleObjects {
  return def.conic
    ? d3.geoGraticule().extent(CONIC_EXTENT).outline()
    : ({ type: "Sphere" } as d3.GeoPermissibleObjects);
}

const zoomCache = new WeakMap<ProjectionDef, number>();

/**
 * How zoomed in a projection is compared with a whole-world map: the square
 * root of the share of the globe it leaves out. Orthographic (one hemisphere)
 * is about 1.41 and gnomonic (a 120° cap) 2; whole-world maps are 1.
 */
export function warpZoom(def: ProjectionDef): number {
  const cached = zoomCache.get(def);
  if (cached !== undefined) return cached;
  // Unclipped projections report a clip angle of 0 (or NaN); 179.999 is d3's "whole sphere".
  const angle = def.fn().clipAngle() || 180;
  const solid = def.conic
    ? d3.geoArea(getFitObject(def))
    : angle < 179 ? 2 * Math.PI * (1 - Math.cos((angle * Math.PI) / 180)) : 4 * Math.PI;
  const zoom = Math.sqrt((4 * Math.PI) / solid);
  zoomCache.set(def, zoom);
  return zoom;
}

/**
 * Wave params scaled to what the projection shows, so zoomed-in projections
 * get waves the same size on screen as a world map, with the same bend: finer
 * by `warpZoom`, and smaller in degrees by the same amount.
 */
export function scaleWaves(p: MapParams, def: ProjectionDef): MapParams {
  const z = warpZoom(def);
  return z === 1 ? p : { ...p, waveFrequency: p.waveFrequency * z, waveAmplitude: p.waveAmplitude / z };
}

// Pixel height a projection needs when drawn at width `w` (fit plus margin).
export function mapHeight(def: ProjectionDef, w: number): number {
  const proj = def.fn();
  const fitObject = getFitObject(def);
  proj.fitWidth(w, fitObject);
  const bounds = d3.geoPath(proj).bounds(fitObject);
  return Math.max(Math.ceil(bounds[1][1] - bounds[0][1]) + MAP_HEIGHT_PAD, 100);
}

const MAP_HEIGHT_PAD = 8;
const MIN_MAP_WIDTH = 200;

/**
 * Widest map that fits in maxW x maxH. Height grows linearly with width, so
 * one sample at a reference width gives the projection's aspect ratio.
 */
export function fitMapWidth(def: ProjectionDef, maxW: number, maxH: number): number {
  const ref = 1000;
  const k = (mapHeight(def, ref) - MAP_HEIGHT_PAD) / ref;
  const w = Math.floor((maxH - MAP_HEIGHT_PAD) / k);
  return Math.min(maxW, Math.max(w, MIN_MAP_WIDTH));
}

export function makeGraticule(def: ProjectionDef, step: number): GeoJSON.MultiLineString {
  const g = d3.geoGraticule().step([step, step]);
  if (def.conic) g.extent(CONIC_EXTENT);
  return g();
}
