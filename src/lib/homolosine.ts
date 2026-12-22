import type { GeoProjection, GeoRawProjection } from "d3-geo";
import { geoHomolosineRaw } from "d3-geo-projection";
import { geoInterrupt } from "d3-geo-polygon";

// Goode's homolosine is sinusoidal near the equator and Mollweide past this
// latitude (radians), with the Mollweide part shifted by Y_SHIFT to meet it.
const PHI = 0.7109889596207567;
const Y_SHIFT = 0.0528035274542;
const CX = Math.SQRT2 / (Math.PI / 2);

const TABLE_SIZE = 4096;
const TABLE_STEP = Math.PI / 2 / TABLE_SIZE;

/** Newton's method for Mollweide's t + sin t = pi sin(phi), to the same precision as d3. */
function solve(phi: number, start: number): number {
  const target = Math.PI * Math.sin(phi);
  let t = start;
  for (let i = 0; i < 30; i++) {
    const slope = 1 + Math.cos(t);
    // At a pole t is pi and the slope is 0; dividing would give NaN and blank the map.
    if (slope < 1e-12) break;
    const delta = (t + Math.sin(t) - target) / slope;
    t -= delta;
    if (Math.abs(delta) <= 1e-6) break;
  }
  return t;
}

const table = Float64Array.from({ length: TABLE_SIZE + 1 }, (_, i) =>
  i === TABLE_SIZE ? Math.PI : solve(i * TABLE_STEP, i * TABLE_STEP)
);

const raw = ((lambda: number, phi: number): [number, number] => {
  const a = Math.abs(phi);
  if (a <= PHI) return [lambda * Math.cos(phi), phi];
  // Starting from the table, one or two steps are enough; d3 starts from phi
  // and needs many, which was the largest cost of drawing the map.
  const u = Math.min(a / TABLE_STEP, TABLE_SIZE);
  const i = Math.min(Math.floor(u), TABLE_SIZE - 1);
  const theta = solve(a, table[i] + (table[i + 1] - table[i]) * (u - i)) / 2;
  return [CX * lambda * Math.cos(theta), Math.sign(phi) * (Math.SQRT2 * Math.sin(theta) - Y_SHIFT)];
}) as GeoRawProjection;
raw.invert = geoHomolosineRaw.invert;

const LOBES = [
  [[[-180, 0], [-100, 90], [-40, 0]], [[-40, 0], [30, 90], [180, 0]]],
  [[[-180, 0], [-160, -90], [-100, 0]], [[-100, 0], [-60, -90], [-20, 0]], [[-20, 0], [20, -90], [80, 0]], [[80, 0], [140, -90], [180, 0]]],
];

/** Same map as d3-geo-polygon's geoInterruptedHomolosine, quicker to draw. */
export function fastInterruptedHomolosine(): GeoProjection {
  return geoInterrupt(raw, LOBES).scale(152.63);
}
