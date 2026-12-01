import * as d3 from "d3-geo";
import type { GeoContext, GeoProjection } from "d3-geo";
import { displacement, type WarpLoop } from "./noise";
import { makeGraticule } from "../data/projections";
import type { MapParams, ProjectionDef } from "../types";

const DEG2RAD = Math.PI / 180;

/**
 * Generate a GeoJSON MultiLineString of graticule lines
 * where each point is displaced by a coherent noise field on the sphere.
 */
export function wavyGraticule(
  step: number,
  amplitude: number,
  frequency: number,
  time: number,
  conic: boolean,
  loop?: WarpLoop
): GeoJSON.MultiLineString {
  const lines: number[][][] = [];
  const resolution = 2;

  const latMin = conic ? -80 : -90;
  const latMax = conic ? 84 : 90;

  // Displaced latitudes must stay within ±90° — beyond that is not a valid
  // spherical coordinate and projections emit NaN path segments.
  const clampLat = (lat: number) => Math.max(-89.99, Math.min(89.99, lat));

  for (let lon = -180; lon < 180; lon += step) {
    const coords: number[][] = [];
    for (let lat = latMin; lat <= latMax; lat += resolution) {
      const [dLon, dLat] = displacement(lon, lat, frequency, amplitude, time, loop);
      coords.push([lon + dLon, clampLat(lat + dLat)]);
    }
    lines.push(coords);
  }

  for (let lat = latMin; lat <= latMax; lat += step) {
    const coords: number[][] = [];
    for (let lon = -180; lon <= 180; lon += resolution) {
      const [dLon, dLat] = displacement(lon, lat, frequency, amplitude, time, loop);
      coords.push([lon + dLon, clampLat(lat + dLat)]);
    }
    lines.push(coords);
  }

  return {
    type: "MultiLineString",
    coordinates: lines,
  };
}

/** The graticule to draw this frame: wavy while warping, plain otherwise, or none. */
export function graticuleFor(
  p: MapParams,
  def: ProjectionDef,
  time: number,
  loop?: WarpLoop
): GeoJSON.MultiLineString | null {
  if (!p.showGraticule) return null;
  return p.waveAmplitude > 0
    ? wavyGraticule(p.graticuleStep, p.waveAmplitude, p.waveFrequency, time * p.waveSpeed, !!def.conic, loop)
    : makeGraticule(def, p.graticuleStep);
}

// ── Screen-space polygon warping ────────────────────────────────────────────
// Let D3 handle all spherical geometry (clipping, winding, antimeridian
// cutting, resampling) on the ORIGINAL polygon. Then displace each output
// screen-space point: invert → displace in geo space → re-project.
//
// Canvas fills the displaced 2D path with the nonzero winding rule, which
// fills solidly even when edges self-intersect — no flashing, no complement
// fills, no broken topology.

class CanvasWarpContext implements GeoContext {
  private ctx: CanvasRenderingContext2D;
  private proj: GeoProjection;
  private freq: number;
  private amp: number;
  private time: number;
  private loop?: WarpLoop;
  private maxDistSq: number;

  constructor(
    ctx: CanvasRenderingContext2D,
    proj: GeoProjection,
    amplitude: number,
    frequency: number,
    time: number,
    loop?: WarpLoop
  ) {
    this.ctx = ctx;
    this.loop = loop;
    this.proj = proj;
    this.amp = amplitude;
    this.freq = frequency;
    this.time = time;
    // Max screen-space displacement: adaptive to amplitude + projection scale.
    // Prevents cross-boundary jumps (lobe gaps, projection edges) while allowing
    // full warp within valid regions.
    const maxDist = amplitude * DEG2RAD * proj.scale() * 2;
    this.maxDistSq = maxDist * maxDist;
  }

  beginPath() {
    this.ctx.beginPath();
  }

  moveTo(x: number, y: number) {
    const [wx, wy] = this._warp(x, y);
    this.ctx.moveTo(wx, wy);
  }

  lineTo(x: number, y: number) {
    const [wx, wy] = this._warp(x, y);
    this.ctx.lineTo(wx, wy);
  }

  closePath() {
    this.ctx.closePath();
  }

  arc(x: number, y: number, r: number, a0: number, a1: number, ccw?: boolean) {
    this.ctx.arc(x, y, r, a0, a1, ccw);
  }

  private _warp(x: number, y: number): [number, number] {
    const geo = this.proj.invert!([x, y]);
    if (!geo || isNaN(geo[0]) || isNaN(geo[1])) return [x, y];
    const [lon, lat] = geo;
    const [dLon, dLat] = displacement(lon, lat, this.freq, this.amp, this.time, this.loop);
    const projected = this.proj([lon + dLon, Math.max(-89.99, Math.min(89.99, lat + dLat))]);
    if (!projected || isNaN(projected[0]) || isNaN(projected[1])) return [x, y];
    // Clamp: if the warped point moved too far in screen space (crossed a
    // lobe gap or projection boundary), scale the displacement down smoothly.
    const dx = projected[0] - x;
    const dy = projected[1] - y;
    const distSq = dx * dx + dy * dy;
    if (distSq > this.maxDistSq) {
      const scale = Math.sqrt(this.maxDistSq / distSq);
      return [x + dx * scale, y + dy * scale];
    }
    return [projected[0], projected[1]];
  }
}

/**
 * Render warped land features onto a Canvas context, filling each feature
 * separately (per-feature fill prevents artifacts on interrupted projections).
 * D3 handles spherical clipping + polygon topology on the original geometry,
 * then each output screen-space point is displaced. The warp context and path
 * generator are built once and shared across all features.
 */
export function warpedLandCanvas(
  features: GeoJSON.Feature[],
  amplitude: number,
  frequency: number,
  time: number,
  projection: GeoProjection,
  ctx: CanvasRenderingContext2D,
  loop?: WarpLoop
): void {
  const warpCtx = new CanvasWarpContext(ctx, projection, amplitude, frequency, time, loop);
  const pathGen = d3.geoPath(projection, warpCtx);
  for (const feat of features) {
    ctx.beginPath();
    pathGen(feat);
    ctx.fill();
  }
}
