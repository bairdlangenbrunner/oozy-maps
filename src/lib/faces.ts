import type { GeoProjection, GeoStream } from "d3-geo";
import { toVec, type Vec } from "./warp";

/**
 * A part of the globe that the projection draws in one piece: everything on
 * the inner side of a few planes through the globe's center. At most half the
 * globe wide, so it bulges outward everywhere.
 */
type Face = Vec[];

type Clip = (stream: GeoStream) => GeoStream;

// Faces are drawn in by this much (radians, far less than a pixel), so a point
// on the line between two of them is never projected with the wrong one.
const INSET = 1e-8;

/** The plane through the poles and `lon`, with the inner side to its east (or west). */
function meridian(lon: number, side: "east" | "west"): Vec {
  return toVec(side === "east" ? lon + 90 : lon - 90, 0);
}

const NORTH: Vec = [0, 0, 1];
const SOUTH: Vec = [0, 0, -1];

/** The faces of a map, or null for maps cut along a circle, which d3 does well. */
function facesOf(proj: GeoProjection): Face[] | null {
  const { lobes, tree } = proj as GeoProjection & { lobes?: () => number[][][][] | number; tree?: unknown };
  const cuts = lobes?.();
  if (Array.isArray(cuts)) {
    // Interrupted maps. Lobes can be wider than half the globe, so each is split at its middle.
    return cuts.flatMap((row, i) =>
      row.flatMap(([[west], [middle], [east]]) => [
        [meridian(west, "east"), meridian(middle, "west"), i === 0 ? NORTH : SOUTH],
        [meridian(middle, "east"), meridian(east, "west"), i === 0 ? NORTH : SOUTH],
      ])
    );
  }
  const quarters = [-180, -90, 0, 90].map((lon): Face => [meridian(lon, "east"), meridian(lon + 90, "west")]);
  // The butterfly's faces are the eight sides of an octahedron.
  if (tree) return quarters.flatMap((q) => [[...q, NORTH], [...q, SOUTH]]);
  // Everything else is either cut at a circle or along the 180° meridian.
  return proj.clipAngle() ? null : quarters;
}

/** Berghaus' star: the front half of the globe, and the back half split into points like an orange. */
export function starFaces(points: number): Face[] {
  const faces: Face[] = [[[1, 0, 0]]];
  const half = Math.PI / points;
  for (let i = 0; i < points; i++) {
    const a = Math.PI / 2 + i * 2 * half;
    faces.push([[-1, 0, 0], [0, -Math.sin(a - half), Math.cos(a - half)], [0, Math.sin(a + half), -Math.cos(a + half)]]);
  }
  return faces;
}

let depth = new Float64Array(1024);

/** The part of a ring on the inner side of a plane, closed along the plane. */
function cut(ring: Vec[], plane: Vec): Vec[] {
  const [a, b, c] = plane;
  if (depth.length < ring.length) depth = new Float64Array(ring.length * 2);
  let inside = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    depth[i] = a * p[0] + b * p[1] + c * p[2] - INSET;
    if (depth[i] > 0) inside++;
  }
  if (inside === ring.length) return ring;
  if (inside === 0) return [];
  const out: Vec[] = [];
  for (let i = 0; i < ring.length; i++) {
    const j = i === 0 ? ring.length - 1 : i - 1;
    const d = depth[i], e = depth[j];
    if (d > 0 !== e > 0) {
      const p = ring[i], q = ring[j], t = e / (e - d);
      const x = q[0] + (p[0] - q[0]) * t, y = q[1] + (p[1] - q[1]) * t, z = q[2] + (p[2] - q[2]) * t;
      const k = 1 / Math.sqrt(x * x + y * y + z * z);
      out.push([x * k, y * k, z * k]);
    }
    if (d > 0) out.push(ring[i]);
  }
  return out;
}

// How far apart points on a cut are, in radians.
const CUT_STEP = Math.PI / 180;

/**
 * Add points along the edges that run on a cut, at fixed places. The faces on
 * both sides of it then bend their shared edge at the same points. Left to d3,
 * each side rounds the curve its own way and a dotted line shows between them.
 */
function alongCuts(ring: Vec[], face: Face): Vec[] {
  const on = ring.map((p) => face.map(([a, b, c]) => Math.abs(a * p[0] + b * p[1] + c * p[2] - INSET) < 1e-12));
  const out: Vec[] = [];
  ring.forEach((p, i) => {
    out.push(p);
    const j = (i + 1) % ring.length;
    const plane = face.find((_, k) => on[i][k] && on[j][k]);
    if (!plane) return;
    // Two axes on the cut, the same line for the faces on either side of it.
    const [a, b, c] = plane;
    const flat = Math.hypot(a, b);
    const u: Vec = flat < 1e-9 ? [1, 0, 0] : [b / flat, -a / flat, 0];
    const v: Vec = [b * u[2] - c * u[1], c * u[0] - a * u[2], a * u[1] - b * u[0]];
    const angle = (q: Vec) => Math.atan2(q[0] * v[0] + q[1] * v[1] + q[2] * v[2], q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) / CUT_STEP;
    const from = angle(p);
    let to = angle(ring[j]);
    const turn = (2 * Math.PI) / CUT_STEP;
    if (to - from > turn / 2) to -= turn;
    else if (from - to > turn / 2) to += turn;
    const add = (k: number) => {
      const cos = Math.cos(k * CUT_STEP), sin = Math.sin(k * CUT_STEP);
      out.push([u[0] * cos + v[0] * sin + a * INSET, u[1] * cos + v[1] * sin + b * INSET, u[2] * cos + v[2] * sin + c * INSET]);
    };
    const gap = 1e-3;
    if (to > from) for (let k = Math.ceil(from + gap); k < to - gap; k++) add(k);
    else for (let k = Math.floor(from - gap); k > to + gap; k--) add(k);
  });
  return out;
}

// Just short of the pole itself, which mercator puts infinitely far away.
// Canvas drops a point like that, and the land then fills the wrong side.
const NEAR_POLE = Math.PI / 2 - 1e-6;

/** Pass a ring on to d3 as longitudes and latitudes. */
function sendRing(ring: Vec[], stream: GeoStream): void {
  const atPole = ([x, y]: Vec) => x * x + y * y < 1e-12;
  const lon = ([x, y]: Vec) => Math.atan2(y, x);
  ring.forEach((p, i) => {
    if (atPole(p)) {
      // Every longitude meets here, and many maps draw the pole as a line. So
      // come in along the last point's longitude and leave along the next one's.
      const phi = p[2] > 0 ? NEAR_POLE : -NEAR_POLE;
      const before = ring[(i + ring.length - 1) % ring.length], after = ring[(i + 1) % ring.length];
      if (!atPole(before)) stream.point(lon(before), phi);
      if (!atPole(after)) stream.point(lon(after), phi);
    } else {
      // From x, y, and z together, which stays exact next to the poles.
      stream.point(lon(p), Math.atan2(p[2], Math.sqrt(p[0] * p[0] + p[1] * p[1])));
    }
  });
}

/**
 * Cuts land into the faces of a map, one plane at a time. d3's own cutting
 * follows the map's edge from one crossing to the next, which goes wrong when
 * a coastline crosses itself right at the edge (thinning and waves both do
 * that): it then follows the edge all the way round and fills the whole map
 * with ink. Here a ring can only ever get smaller. For filled land only:
 * lines and the outline still use d3's.
 */
export function landClip(proj: GeoProjection, faces = facesOf(proj)): Clip | null {
  if (!faces) return null;
  return (stream) => {
    let ring: Vec[] = [];
    return {
      point(lambda, phi) {
        const c = Math.cos(phi);
        ring.push([c * Math.cos(lambda), c * Math.sin(lambda), Math.sin(phi)]);
      },
      lineStart() {
        ring = [];
      },
      lineEnd() {
        if (ring.length < 3) return;
        // Most rings are small and sit well inside one face. Knowing how far
        // the ring reaches from its first point settles those without cutting.
        const [cx, cy, cz] = ring[0];
        let reach = 0;
        for (const [x, y, z] of ring) reach = Math.max(reach, (x - cx) * (x - cx) + (y - cy) * (y - cy) + (z - cz) * (z - cz));
        reach = Math.sqrt(reach) + 2 * INSET;
        const away = (plane: Vec) => plane[0] * cx + plane[1] * cy + plane[2] * cz;
        for (const face of faces) {
          if (face.some((plane) => away(plane) < -reach)) continue;
          let piece = ring;
          for (const plane of face) {
            if (away(plane) > reach) continue;
            piece = cut(piece, plane);
            if (piece.length < 3) break;
          }
          if (piece.length < 3) continue;
          stream.lineStart();
          sendRing(alongCuts(piece, face), stream);
          stream.lineEnd();
        }
      },
      polygonStart() {
        stream.polygonStart();
      },
      polygonEnd() {
        stream.polygonEnd();
      },
    };
  };
}
