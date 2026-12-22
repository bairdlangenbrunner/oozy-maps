import type { GeoProjection } from "d3-geo";
import { toVec, type Flow, type Turn, type Vec } from "./warp";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// ── How much the projection enlarges each part of the view ──────────────────

const CELL = 5;
const COLS = 360 / CELL;
const ROWS = 180 / CELL;
// Some projections stretch without limit toward an edge or a pole.
const MAX_STRETCH = 8;
// How much detail to keep on the part of the globe that is facing away.
const HIDDEN_STRETCH = 0.2;

/**
 * Pixels per radian around each part of the view, in the direction stretched
 * most. It decides how much coastline detail can be seen there.
 */
export class StretchMap {
  private cells = new Float32Array(COLS * ROWS);

  /** `proj` must be unturned (see inViewFrame). */
  constructor(proj: GeoProjection) {
    const scale = proj.scale();
    const e = 0.01;
    // Unclipped projections report a clip angle of 0 or NaN.
    const visible = Math.cos(Math.min(180, (proj.clipAngle() || 180) + CELL) * DEG2RAD);
    for (let row = 0; row < ROWS; row++) {
      const lat = -90 + (row + 0.5) * CELL;
      for (let col = 0; col < COLS; col++) {
        const lon = -180 + (col + 0.5) * CELL;
        const o = proj([lon, lat]);
        const a = proj([lon + e / Math.cos(lat * DEG2RAD), lat]);
        const b = proj([lon, lat + e]);
        let stretch = NaN;
        if (o && a && b) {
          const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1];
          const sum = ax * ax + ay * ay + bx * bx + by * by;
          const area = ax * by - ay * bx;
          // The longer axis of the ellipse a tiny circle turns into.
          stretch = Math.sqrt((sum + Math.sqrt(Math.max(0, sum * sum - 4 * area * area))) / 2) / (e * DEG2RAD);
        }
        if (!Number.isFinite(stretch)) stretch = scale;
        const hidden = Math.cos(lat * DEG2RAD) * Math.cos(lon * DEG2RAD) < visible;
        this.cells[row * COLS + col] = hidden ? scale * HIDDEN_STRETCH : Math.min(stretch, scale * MAX_STRETCH);
      }
    }
  }

  at(p: Vec): number {
    const col = Math.min(COLS - 1, Math.floor((Math.atan2(p[1], p[0]) * RAD2DEG + 180) / CELL));
    const row = Math.min(ROWS - 1, Math.max(0, Math.floor((Math.asin(Math.max(-1, Math.min(1, p[2]))) * RAD2DEG + 90) / CELL)));
    return this.cells[row * COLS + col];
  }
}

// ── Paths ───────────────────────────────────────────────────────────────────

interface Path {
  /** The path's points on the globe, three numbers each. */
  xyz: Float64Array;
  /** How far off the path would be, in radians, if a point were left out. Infinity keeps it always. */
  weight: Float64Array;
  /** Where the path is split into short pieces: indexes of the first point, the last, and those between. */
  ends: Int32Array;
  /** How far along the path each point is, in degrees. */
  dist: Float64Array;
  /** 1 for points that stay whenever waves are on, close enough together to draw a bent line smoothly. */
  keep: Uint8Array;
  /** How wide the whole path is, in radians. */
  size: number;
  /** Which way round a small ring runs, or 0 for lines and big rings. */
  turn: number;
}

function segmentDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = dx * dx + dy * dy + dz * dz;
  const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / len));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy, p[2] - a[2] - t * dz);
}

/**
 * Douglas-Peucker, but instead of dropping points it notes the tolerance at
 * which each one would go, so any level of detail can be picked later.
 * Distances are in 3D, so the poles and the ±180° seam need no special care.
 */
function weigh(v: Vec[], closed: boolean): { weight: Float64Array; size: number } {
  const last = v.length - 1;
  const weight = new Float64Array(v.length);
  weight[0] = weight[last] = Infinity;
  const farthest = (a: number, b: number): [number, number] => {
    let best = -1, dist = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDist(v[i], v[a], v[b]);
      if (d > dist) [best, dist] = [i, d];
    }
    return [best, dist];
  };
  const stack: [number, number, number][] = [];
  let size = Infinity;
  if (closed) {
    // A ring starts and ends on one point, so split it at the point farthest
    // from there, and keep one more so there is always a triangle.
    const [far, dist] = farthest(0, last);
    size = dist;
    const [a, da] = farthest(0, far);
    const [b, db] = farthest(far, last);
    weight[far] = Infinity;
    weight[da > db ? a : b] = Infinity;
    stack.push(...(da > db ? [[0, a, Infinity], [a, far, Infinity], [far, last, Infinity]] : [[0, far, Infinity], [far, b, Infinity], [b, last, Infinity]]) as typeof stack);
  } else stack.push([0, last, Infinity]);
  while (stack.length) {
    const [a, b, parent] = stack.pop()!;
    const [i, d] = farthest(a, b);
    if (i < 0) continue;
    // Never more than the point that split this stretch, so picking by weight
    // gives the same points as running the simplification.
    weight[i] = Math.min(d, parent);
    stack.push([a, i, weight[i]], [i, b, weight[i]]);
  }
  return { weight, size };
}

// Rings that fit in a cap this wide are checked for turning inside out.
const SMALL_RING_COS = Math.cos(20 * DEG2RAD);
// Smaller than this (twice the area, in steradians) a ring is too thin to have a clear direction.
const MIN_TURN = 1e-9;

/** Twice the signed area of a small closed ring, positive when it runs counterclockwise. */
function ringTurn(p: ArrayLike<number>, n: number): number {
  const fx = p[0], fy = p[1], fz = p[2];
  let ax = 0, ay = 0, az = 0, nx = 0, ny = 0, nz = 0;
  for (let i = 3; i < n * 3; i += 3) {
    // Measured from the first point, so tiny areas don't drown in rounding.
    const bx = p[i] - fx, by = p[i + 1] - fy, bz = p[i + 2] - fz;
    nx += ay * bz - az * by;
    ny += az * bx - ax * bz;
    nz += ax * by - ay * bx;
    ax = bx;
    ay = by;
    az = bz;
  }
  return nx * fx + ny * fy + nz * fz;
}

// Points kept along each piece, so the curve between its ends shows.
const KEEP_PER_LINE_PIECE = 3;
const KEEP_PER_COAST_PIECE = 2;

/** Set a path up for drawing. Pieces are at most `piece` degrees long, with points added where the path has none. */
function preparePath(line: GeoJSON.Position[], piece: number, closed: boolean): Path {
  const perPiece = closed ? KEEP_PER_COAST_PIECE : KEEP_PER_LINE_PIECE;
  const source = line.map(([lon, lat]) => toVec(lon, lat));
  const v: Vec[] = [];
  const angle = (a: Vec, b: Vec) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2)) * RAD2DEG;
  source.forEach((p, i) => {
    if (i > 0) {
      const q = source[i - 1];
      const n = Math.ceil((angle(p, q) / piece) * perPiece - 1e-9);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const m: Vec = [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t, q[2] + (p[2] - q[2]) * t];
        const len = Math.hypot(...m);
        v.push([m[0] / len, m[1] / len, m[2] / len]);
      }
    }
    v.push(p);
  });

  const n = v.length;
  const dist = new Float64Array(n);
  for (let i = 1; i < n; i++) dist[i] = dist[i - 1] + angle(v[i - 1], v[i]);
  // Points picked so that no two in a row are more than `gap` apart.
  const spaced = (gap: number): number[] => {
    const picked = [0];
    for (let i = 1; i < n; i++) {
      const from = picked[picked.length - 1];
      if (dist[i] - dist[from] > gap + 1e-9 && i - 1 > from) picked.push(i - 1);
    }
    if (n > 1) picked.push(n - 1);
    return picked;
  };
  const ends = spaced(piece);
  const keep = new Uint8Array(n);
  for (const i of [...ends, ...spaced(piece / perPiece)]) keep[i] = 1;

  const xyz = Float64Array.from(v.flat());
  const small = closed && v.every((p) => p[0] * v[0][0] + p[1] * v[0][1] + p[2] * v[0][2] > SMALL_RING_COS);
  return { xyz, ends: Int32Array.from(ends), dist, keep, ...weigh(v, closed), turn: small ? Math.sign(ringTurn(xyz, n)) : 0 };
}

/** Longest piece whose points can share the waves worked out at its two ends. Tight waves need shorter ones. */
function pieceLength(frequency: number): number {
  return frequency > 5 ? 1.25 : frequency > 3 ? 1.6 : 2.4;
}

/**
 * Land or grid lines set up once, then turned, warped, and thinned to what can
 * be seen at every frame. Results are lon/lat in the view's frame.
 */
export class ShapeSet {
  private source: GeoJSON.Position[][][];
  private closed: boolean;
  private prepared: { piece: number; shapes: Path[][] } | null = null;
  private moved = new Float64Array(3 * 1024);
  private shift = new Float64Array(3 * 256);
  private slope = new Float64Array(3 * 256);

  /** Each shape is a list of paths: a polygon's rings, or any group of lines. */
  constructor(source: GeoJSON.Position[][][], closed: boolean) {
    this.source = source;
    this.closed = closed;
  }

  eachPolygon(turn: Turn, flow: Flow | null, frequency: number, stretch: StretchMap, detail: number, draw: (polygon: GeoJSON.Polygon) => void): void {
    for (const [outer, ...holes] of this.shapes(flow ? frequency : 0)) {
      const ring = this.place(outer, turn, flow, stretch, detail);
      if (!ring) continue;
      const coordinates = [ring];
      for (const hole of holes) {
        const r = this.place(hole, turn, flow, stretch, detail);
        if (r) coordinates.push(r);
      }
      draw({ type: "Polygon", coordinates });
    }
  }

  lines(turn: Turn, flow: Flow | null, frequency: number, stretch: StretchMap, detail: number): GeoJSON.MultiLineString {
    const coordinates = this.shapes(flow ? frequency : 0).flat().map((path) => this.place(path, turn, flow, stretch, detail)!);
    return { type: "MultiLineString", coordinates };
  }

  private shapes(frequency: number): Path[][] {
    const piece = pieceLength(frequency);
    if (this.prepared?.piece !== piece) {
      this.prepared = { piece, shapes: this.source.map((paths) => paths.map((line) => preparePath(line, piece, this.closed))) };
    }
    return this.prepared.shapes;
  }

  private p: Vec = [0, 0, 0];

  /**
   * Work out how far the waves move each end of a path's pieces (`shift`), and
   * how fast that changes along the path there (`slope`). place() runs a smooth
   * curve through them, so a line bends instead of turning a corner at each end.
   */
  private feelWaves({ xyz, ends, dist }: Path, turn: Turn, flow: Flow): void {
    const count = ends.length;
    if (this.shift.length < count * 3) {
      this.shift = new Float64Array(count * 3);
      this.slope = new Float64Array(count * 3);
    }
    const { p, shift, slope, closed } = this;
    const last = count - 1;
    for (let e = 0; e < count; e++) {
      if (closed && e === last) {
        // A ring ends where it starts.
        for (let k = 0; k < 3; k++) shift[e * 3 + k] = shift[k];
        break;
      }
      turn.toView(xyz, ends[e], p);
      const [x, y, z] = p;
      flow.move(p);
      shift[e * 3] = p[0] - x;
      shift[e * 3 + 1] = p[1] - y;
      shift[e * 3 + 2] = p[2] - z;
    }
    const around = closed && last > 1;
    for (let e = 0; e < count; e++) {
      const before = e > 0 ? e - 1 : around ? last - 1 : 0;
      const after = e < last ? e + 1 : around ? 1 : last;
      let length = dist[ends[after]] - dist[ends[before]];
      if (around && (e === 0 || e === last)) length += dist[ends[last]];
      for (let k = 0; k < 3; k++) slope[e * 3 + k] = length > 0 ? (shift[after * 3 + k] - shift[before * 3 + k]) / length : 0;
    }
  }

  /** Where a path is this frame, or null for a ring too small to see or turned inside out by the waves. */
  private place(path: Path, turn: Turn, flow: Flow | null, stretch: StretchMap, detail: number): GeoJSON.Position[] | null {
    const { xyz, weight, ends, dist, keep } = path;
    const p = this.p;
    const total = weight.length;
    if (this.moved.length < total * 3) this.moved = new Float64Array(total * 3);
    const moved = this.moved;

    turn.toView(xyz, 0, p);
    let limit = detail / stretch.at(p);
    if (path.size < limit) return null;
    if (flow) this.feelWaves(path, turn, flow);
    const { shift, slope } = this;

    let n = 0;
    for (let e = 1; e < ends.length; e++) {
      const from = ends[e - 1], to = ends[e];
      turn.toView(xyz, to, p);
      const next = detail / stretch.at(p);
      const tolerance = Math.min(limit, next);
      const start = dist[from], length = dist[to] - start;
      const s0 = (e - 1) * 3, s1 = e * 3;
      // Pieces meet at their ends, which belong to the piece that starts there.
      const stop = e < ends.length - 1 ? to - 1 : to;
      for (let i = from; i <= stop; i++) {
        if (weight[i] < tolerance && !(flow && keep[i])) continue;
        turn.toView(xyz, i, p);
        if (flow) {
          // A cubic curve that matches the shift and its slope at both ends.
          const t = length > 0 ? (dist[i] - start) / length : 0;
          const u = 1 - t;
          const h0 = u * u * (1 + 2 * t), h1 = t * t * (1 + 2 * u);
          const g0 = t * u * u * length, g1 = -t * t * u * length;
          const x = p[0] + h0 * shift[s0] + h1 * shift[s1] + g0 * slope[s0] + g1 * slope[s1];
          const y = p[1] + h0 * shift[s0 + 1] + h1 * shift[s1 + 1] + g0 * slope[s0 + 1] + g1 * slope[s1 + 1];
          const z = p[2] + h0 * shift[s0 + 2] + h1 * shift[s1 + 2] + g0 * slope[s0 + 2] + g1 * slope[s1 + 2];
          const k = 1 / Math.sqrt(x * x + y * y + z * z);
          p[0] = x * k; p[1] = y * k; p[2] = z * k;
        }
        moved[n * 3] = p[0];
        moved[n * 3 + 1] = p[1];
        moved[n * 3 + 2] = p[2];
        n++;
      }
      limit = next;
    }

    // A ring that runs the wrong way can be read as the whole globe minus that
    // ring, so one flipped islet would flood the map with ink.
    if (path.turn !== 0 && path.turn * ringTurn(moved, n) < MIN_TURN) return null;

    const coords: GeoJSON.Position[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const z = moved[i * 3 + 2];
      coords[i] = [Math.atan2(moved[i * 3 + 1], moved[i * 3]) * RAD2DEG, Math.asin(z > 1 ? 1 : z < -1 ? -1 : z) * RAD2DEG];
    }
    return coords;
  }
}
