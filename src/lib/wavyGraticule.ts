import { createNoise4D } from "simplex-noise";
import * as d3 from "d3-geo";
import type { GeoProjection } from "d3-geo";

const noiseLon = createNoise4D();
const noiseLat = createNoise4D();

const DEG2RAD = Math.PI / 180;

/**
 * Sample displacement at a geographic point by converting to 3D cartesian
 * on the unit sphere, ensuring seamless wrapping at ±180° and poles.
 * Returns [dLon, dLat] displacement in degrees.
 */
function displacement(
  lon: number,
  lat: number,
  frequency: number,
  amplitude: number,
  time: number
): [number, number] {
  const λ = lon * DEG2RAD;
  const φ = lat * DEG2RAD;
  const cosφ = Math.cos(φ);
  const x = cosφ * Math.cos(λ) * frequency;
  const y = cosφ * Math.sin(λ) * frequency;
  const z = Math.sin(φ) * frequency;

  const dLon = noiseLon(x, y, z, time) * amplitude;
  const dLat = noiseLat(x, y, z, time) * amplitude;
  return [dLon, dLat];
}

/**
 * Generate a GeoJSON MultiLineString of graticule lines
 * where each point is displaced by a coherent noise field on the sphere.
 */
export function wavyGraticule(
  step: number,
  amplitude: number,
  frequency: number,
  time: number,
  conic: boolean
): GeoJSON.MultiLineString {
  const lines: number[][][] = [];
  const resolution = 2;

  const latMin = conic ? -80 : -90;
  const latMax = conic ? 84 : 90;

  for (let lon = -180; lon < 180; lon += step) {
    const coords: number[][] = [];
    for (let lat = latMin; lat <= latMax; lat += resolution) {
      const clampedLat = Math.min(lat, latMax);
      const [dLon, dLat] = displacement(lon, clampedLat, frequency, amplitude, time);
      coords.push([lon + dLon, clampedLat + dLat]);
    }
    lines.push(coords);
  }

  for (let lat = latMin; lat <= latMax; lat += step) {
    const coords: number[][] = [];
    for (let lon = -180; lon <= 180; lon += resolution) {
      const clampedLon = Math.min(lon, 180);
      const [dLon, dLat] = displacement(clampedLon, lat, frequency, amplitude, time);
      coords.push([clampedLon + dLon, lat + dLat]);
    }
    lines.push(coords);
  }

  return {
    type: "MultiLineString",
    coordinates: lines,
  };
}

// ── Screen-space warped path via D3 context interception ────────────────────
// Let D3 do all spherical clipping, antimeridian cutting, and resampling.
// Then nudge each output screen-space point by: invert → displace → re-project.
// This avoids all winding/fill issues because D3 already split the polygons correctly.

class WarpContext {
  private proj: GeoProjection;
  private freq: number;
  private amp: number;
  private time: number;
  private parts: string[] = [];

  constructor(proj: GeoProjection, amplitude: number, frequency: number, time: number) {
    this.proj = proj;
    this.amp = amplitude;
    this.freq = frequency;
    this.time = time;
  }

  beginPath() {
    this.parts = [];
  }

  moveTo(x: number, y: number) {
    const [wx, wy] = this._warp(x, y);
    this.parts.push(`M${wx.toFixed(1)},${wy.toFixed(1)}`);
  }

  lineTo(x: number, y: number) {
    const [wx, wy] = this._warp(x, y);
    this.parts.push(`L${wx.toFixed(1)},${wy.toFixed(1)}`);
  }

  closePath() {
    this.parts.push("Z");
  }

  // arc is called for point symbols — not needed for polygons
  arc() {}

  private _warp(x: number, y: number): [number, number] {
    const geo = this.proj.invert!([x, y]);
    if (!geo || isNaN(geo[0]) || isNaN(geo[1])) return [x, y];
    const [lon, lat] = geo;
    const [dLon, dLat] = displacement(lon, lat, this.freq, this.amp, this.time);
    const projected = this.proj([lon + dLon, Math.max(-89.99, Math.min(89.99, lat + dLat))]);
    if (!projected || isNaN(projected[0]) || isNaN(projected[1])) return [x, y];
    return [projected[0], projected[1]];
  }

  toString(): string {
    return this.parts.join("");
  }
}

/**
 * Render warped land by letting D3 handle all spherical geometry,
 * then displacing each output screen-space point.
 * Returns an SVG path string.
 */
export function warpedLandPath(
  geojson: any,
  amplitude: number,
  frequency: number,
  time: number,
  projection: GeoProjection
): string {
  const ctx = new WarpContext(projection, amplitude, frequency, time);
  const pathGen = d3.geoPath(projection).context(ctx as any);
  pathGen(geojson);
  return ctx.toString();
}
