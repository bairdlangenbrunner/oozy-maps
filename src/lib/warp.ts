import { geoRotation, type GeoProjection, type GeoStream } from "d3-geo";
import { waveNoise3, WAVE_SPEED, type WarpLoop } from "./noise";
import type { MapParams } from "../types";

const DEG2RAD = Math.PI / 180;

type GeoClip = (stream: GeoStream) => GeoStream;

export type Vec = [number, number, number];

export function toVec(lon: number, lat: number): Vec {
  const c = Math.cos(lat * DEG2RAD);
  return [c * Math.cos(lon * DEG2RAD), c * Math.sin(lon * DEG2RAD), Math.sin(lat * DEG2RAD)];
}

// ── The flow ────────────────────────────────────────────────────────────────

// One step may move neighboring points no more than this far relative to their
// distance apart, or they could swap places and fold the map over itself.
const STEP_LIMIT = 0.47;
// Bend is strength times fineness. Past about this much, more strength only
// churns the coastlines without looking any wavier, so it levels off here.
const MAX_BEND = 1.8;

/**
 * A smooth current over the unit sphere. Points are carried along it in small
 * steps, so nearby points stay in order: land bends but never tears or folds.
 * It works on 3D points, so the poles and the ±180° seam are nothing special.
 */
export class Flow {
  private steps: number;
  private size: number;
  private freq: number;
  private time: number;
  private loop?: WarpLoop;
  private v: Vec = [0, 0, 0];
  private mid: Vec = [0, 0, 0];

  /** `amplitude` is in degrees; `time` and `loop` are in noise units. */
  constructor(frequency: number, amplitude: number, time: number, loop?: WarpLoop) {
    const bend = MAX_BEND * Math.tanh((amplitude * DEG2RAD * frequency) / MAX_BEND);
    this.freq = frequency;
    this.time = time;
    this.loop = loop;
    this.steps = Math.max(1, Math.ceil(bend / STEP_LIMIT));
    this.size = bend / frequency / this.steps;
  }

  /** Carry `p` along the current in place; `sign` -1 goes against it, back to where it came from. */
  move(p: Vec, sign = 1): void {
    const h = this.size * sign;
    const mid = this.mid;
    for (let i = 0; i < this.steps; i++) {
      // Feel the current half a step ahead, then take the whole step with it.
      // That follows curves far better than reading it where the step starts.
      this.push(p, p, h / 2, mid);
      this.push(mid, p, h, p);
    }
  }

  /** Move `from` by `h` along the current as it is at `at`, into `out`, staying on the sphere. */
  private push(at: Vec, from: Vec, h: number, out: Vec): void {
    const v = this.v;
    const f = this.freq;
    waveNoise3(at[0] * f, at[1] * f, at[2] * f, this.time, v, this.loop);
    // Only the part of the push that runs along the surface counts.
    const up = v[0] * at[0] + v[1] * at[1] + v[2] * at[2];
    const x = from[0] + h * (v[0] - up * at[0]);
    const y = from[1] + h * (v[1] - up * at[1]);
    const z = from[2] + h * (v[2] - up * at[2]);
    const k = 1 / Math.sqrt(x * x + y * y + z * z);
    out[0] = x * k;
    out[1] = y * k;
    out[2] = z * k;
  }
}

/**
 * Turns globe points into the view's frame and back. The view's frame stays
 * put on screen while the globe turns, and so do the waves, which live in it.
 */
export class Turn {
  private m: [Vec, Vec, Vec];

  constructor(rotation: [number, number, number]) {
    const r = geoRotation(rotation);
    const axis = (lon: number, lat: number) => toVec(...r([lon, lat]));
    this.m = [axis(0, 0), axis(90, 0), axis(0, 90)];
  }

  /** Point number `i` of a flat list of globe points, in the view's frame. */
  toView(xyz: Float64Array, i: number, out: Vec): void {
    const [a, b, c] = this.m;
    const x = xyz[i * 3], y = xyz[i * 3 + 1], z = xyz[i * 3 + 2];
    out[0] = a[0] * x + b[0] * y + c[0] * z;
    out[1] = a[1] * x + b[1] * y + c[1] * z;
    out[2] = a[2] * x + b[2] * y + c[2] * z;
  }

  /** A point of the view's frame back onto the globe, in place. */
  toGlobe(p: Vec): void {
    const [a, b, c] = this.m;
    const [x, y, z] = p;
    p[0] = a[0] * x + a[1] * y + a[2] * z;
    p[1] = b[0] * x + b[1] * y + b[2] * z;
    p[2] = c[0] * x + c[1] * y + c[2] * z;
  }
}

/** The waves for one frame, or null when they are off. */
export function waveFlow(p: MapParams, time: number, loop?: WarpLoop): Flow | null {
  return p.waveAmplitude > 0 ? new Flow(p.waveFrequency, p.waveAmplitude, time * WAVE_SPEED, loop) : null;
}

/**
 * Run `draw` with the projection unturned, for shapes already in the view's
 * frame, and with `clip` (if given) in place of the projection's own cutting.
 * That also turns off d3's trim to a rectangle (mercator and the conics have
 * one), which now and then fills the whole map with ink. What `clip` lets
 * through must be trimmed by the canvas.
 */
export function inViewFrame<T>(proj: GeoProjection, draw: () => T, clip?: GeoClip | null): T {
  const rotation = proj.rotate();
  const preclip = proj.preclip();
  const postclip = proj.postclip();
  proj.rotate([0, 0, 0]);
  if (clip) proj.preclip(clip).postclip((stream) => stream);
  try {
    return draw();
  } finally {
    if (clip) proj.preclip(preclip).postclip(postclip);
    proj.rotate(rotation);
  }
}
