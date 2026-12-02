import { createNoise4D, type NoiseFunction4D } from "simplex-noise";
import alea from "alea";
import type { GeoRotation } from "d3-geo";

const DEG2RAD = Math.PI / 180;

// All noise fields are seeded so a given (seed, params, time) is fully
// reproducible — this is what makes shared URLs show the same map.
let wanderNoise: NoiseFunction4D;
let displaceLonNoise: NoiseFunction4D;
let displaceLatNoise: NoiseFunction4D;
let dyeNoise: NoiseFunction4D;

export function setNoiseSeed(seed: number): void {
  wanderNoise = createNoise4D(alea(`wander:${seed}`));
  displaceLonNoise = createNoise4D(alea(`dlon:${seed}`));
  displaceLatNoise = createNoise4D(alea(`dlat:${seed}`));
  dyeNoise = createNoise4D(alea(`dye:${seed}`));
}

/** Seeded noise for the tie-dye color field (see colorSchemes.ts). */
export function dyeNoise4D(x: number, y: number, z: number, w: number): number {
  return dyeNoise(x, y, z, w);
}

setNoiseSeed(0);

/**
 * Makes the warp repeat: `period` warp-time units after `start`, the field is
 * back where it began. Used for looping gif exports.
 */
export interface WarpLoop {
  start: number;
  period: number;
}

/**
 * Sample displacement at a geographic point by converting to 3D cartesian
 * on the unit sphere, ensuring seamless wrapping at ±180° and poles.
 * Returns [dLon, dLat] displacement in degrees.
 */
export function displacement(
  lon: number,
  lat: number,
  frequency: number,
  amplitude: number,
  time: number,
  loop?: WarpLoop
): [number, number] {
  if (loop) {
    // Blend the field with itself one period earlier. At the start of the
    // loop it is all the current field, at the end all the earlier one, which
    // is the start again. Dividing by the blend's length keeps the waves from
    // flattening midway.
    const s = Math.min(Math.max((time - loop.start) / loop.period, 0), 1);
    const [aLon, aLat] = displacement(lon, lat, frequency, amplitude, time);
    const [bLon, bLat] = displacement(lon, lat, frequency, amplitude, time - loop.period);
    const norm = 1 / Math.hypot(1 - s, s);
    return [((1 - s) * aLon + s * bLon) * norm, ((1 - s) * aLat + s * bLat) * norm];
  }
  const λ = lon * DEG2RAD;
  const φ = lat * DEG2RAD;
  const cosφ = Math.cos(φ);
  const x = cosφ * Math.cos(λ) * frequency;
  const y = cosφ * Math.sin(λ) * frequency;
  const z = Math.sin(φ) * frequency;

  const dLon = displaceLonNoise(x, y, z, time) * amplitude;
  const dLat = displaceLatNoise(x, y, z, time) * amplitude;
  return [dLon, dLat];
}

const clampLat = (lat: number) => Math.max(-89.99, Math.min(89.99, lat));

/**
 * Warp a geographic point by a wave field fixed to the screen, not the globe:
 * the point is turned into the projection's rotated frame (which stays put on
 * screen), displaced there, and turned back. As the globe spins, land moves
 * through the waves instead of carrying them along. `sign` -1 steps back
 * (approximately undoes the warp), used by the color field.
 */
export function warpPoint(
  lon: number,
  lat: number,
  rotation: GeoRotation,
  frequency: number,
  amplitude: number,
  time: number,
  loop?: WarpLoop,
  sign = 1
): [number, number] {
  const [vLon, vLat] = rotation([lon, lat]);
  const [dLon, dLat] = displacement(vLon, vLat, frequency, amplitude, time, loop);
  return rotation.invert([vLon + sign * dLon, clampLat(vLat + sign * dLat)]);
}

/** How fast the wave pattern changes shape. Once a slider, now fixed. */
export const WAVE_SPEED = 0.3;

/** Wander noise settings and spring time constant that one jitter value stands for. */
export interface WanderShape {
  frequency: number;
  octaves: number;
  lacunarity: number;
  persistence: number;
  smoothing: number;
}

export const DEFAULT_JITTER = 0.25;

/**
 * The single "jitter" slider (0 to 1) drives what used to be four sliders.
 * Below DEFAULT_JITTER only the main swing plays (persistence 0 silences the
 * upper octaves) and the spring loosens toward 0.6 s. Above it, the smaller
 * wobbles fade in and the spring tightens toward 0.05 s. At DEFAULT_JITTER it
 * gives the old defaults exactly (one octave, 0.3 s), which the homepage map
 * copies.
 */
export function wanderShape(jitter: number): WanderShape {
  const j = Math.min(Math.max(jitter, 0), 1);
  const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
  if (j <= DEFAULT_JITTER) {
    const u = j / DEFAULT_JITTER;
    return { frequency: 1, octaves: 5, lacunarity: 2, persistence: 0, smoothing: lerp(0.6, 0.3, u) };
  }
  const u = (j - DEFAULT_JITTER) / (1 - DEFAULT_JITTER);
  return { frequency: 1, octaves: 5, lacunarity: 2, persistence: lerp(0, 0.7, u), smoothing: lerp(0.3, 0.05, u) };
}

// Wander time runs at this many noise units per second per unit of speed.
const TIME_SCALE = 0.05;

// Octaves that change faster than the display can show are pure aliasing:
// they read as a random kick every frame, not as texture. Each octave is
// weighted by how fast it moves through the noise (noise units per second),
// fading from full strength at FADE_START to nothing at FADE_END.
const FADE_START = 1.5;
const FADE_END = 3;

function octaveWeight(unitsPerSecond: number): number {
  if (unitsPerSecond <= FADE_START) return 1;
  if (unitsPerSecond >= FADE_END) return 0;
  const u = (FADE_END - unitsPerSecond) / (FADE_END - FADE_START);
  return u * u * (3 - 2 * u);
}

/**
 * Sample fBm noise at a 1D point with configurable octaves, lacunarity, persistence.
 * `rate` is how many noise units the sample point travels per second at
 * frequency 1; it decides which octaves are too fast to keep.
 */
function fbm1D(
  x: number,
  y: number,
  octaves: number,
  frequency: number,
  lacunarity: number,
  persistence: number,
  rate: number
): number {
  let value = 0;
  let amp = 1;
  let freq = frequency;
  let maxAmp = 0;
  for (let i = 0; i < octaves; i++) {
    // The first octave always counts, so the wander never fades out entirely.
    const weight = i === 0 ? 1 : octaveWeight(freq * rate);
    if (weight > 0) {
      value += amp * weight * wanderNoise(x * freq, y * freq, 0, 0);
      maxAmp += amp * weight;
    }
    amp *= persistence;
    freq *= lacunarity;
  }
  return value / maxAmp;
}

/**
 * Smooth position-based wander. Noise drives position directly.
 * lonLatRatio > 1 = more lon movement, < 1 = more lat movement.
 */
export function getWanderRotation(
  time: number,
  speed: number,
  amount: number,
  frequency: number,
  octaves: number,
  lacunarity: number,
  persistence: number,
  lonLatRatio: number
): [number, number] {
  const rate = Math.abs(speed) * TIME_SCALE;
  const t = time * speed * TIME_SCALE;
  const lonScale = Math.sqrt(lonLatRatio);
  const latScale = 1 / lonScale;
  const lonWander = fbm1D(t, 100, octaves, frequency, lacunarity, persistence, rate) * amount * lonScale;
  const latWander = fbm1D(200, t, octaves, frequency, lacunarity, persistence, rate) * amount * latScale;
  return [lonWander, latWander];
}

/**
 * Looping version of getWanderRotation for gif exports. Instead of walking a
 * straight line through the noise, it walks a circle that starts where the
 * straight walk is at `startTime` and covers the same distance in `period`
 * seconds, so the motion has the same character but comes back to the start.
 * `phase` runs from 0 to 1 around the loop.
 */
export function getLoopWanderRotation(
  phase: number,
  startTime: number,
  period: number,
  speed: number,
  amount: number,
  frequency: number,
  octaves: number,
  lacunarity: number,
  persistence: number,
  lonLatRatio: number
): [number, number] {
  const rate = Math.abs(speed) * TIME_SCALE;
  const t0 = startTime * speed * TIME_SCALE;
  const r = (rate * period) / (2 * Math.PI);
  const a = 2 * Math.PI * phase * Math.sign(speed || 1);
  const along = t0 - r + r * Math.cos(a);
  const across = r * Math.sin(a);
  const lonScale = Math.sqrt(lonLatRatio);
  const latScale = 1 / lonScale;
  const lonWander = fbm1D(along, 100 + across, octaves, frequency, lacunarity, persistence, rate) * amount * lonScale;
  const latWander = fbm1D(200 + across, along, octaves, frequency, lacunarity, persistence, rate) * amount * latScale;
  return [lonWander, latWander];
}

/**
 * Free-drift mode: noise drives velocity, position integrates over time.
 * Instance state (not module globals) so multiple maps don't interfere.
 */
export class DriftState {
  private lon = 0;
  private lat = 0;
  private lastTime = -1;
  private smoothLonVel = 0;
  private smoothLatVel = 0;

  rotation(
    time: number,
    speed: number,
    amount: number,
    frequency: number,
    octaves: number,
    lacunarity: number,
    persistence: number,
    lonLatRatio: number
  ): [number, number] {
    if (this.lastTime < 0) {
      this.lastTime = time;
      return [this.lon, this.lat];
    }

    const dt = Math.min(time - this.lastTime, 0.1);
    this.lastTime = time;

    const rate = Math.abs(speed) * TIME_SCALE;
    const t = time * speed * TIME_SCALE;
    const lonScale = Math.sqrt(lonLatRatio);
    const latScale = 1 / lonScale;
    const targetLonVel = fbm1D(t, 100, octaves, frequency, lacunarity, persistence, rate) * amount * lonScale;
    const targetLatVel = fbm1D(200, t, octaves, frequency, lacunarity, persistence, rate) * amount * latScale;

    const smoothing = 0.02;
    this.smoothLonVel += (targetLonVel - this.smoothLonVel) * smoothing;
    this.smoothLatVel += (targetLatVel - this.smoothLatVel) * smoothing;

    this.lon += this.smoothLonVel * dt;
    this.lat += this.smoothLatVel * dt;

    return [this.lon, this.lat];
  }

  reset(): void {
    this.lon = 0;
    this.lat = 0;
    this.smoothLonVel = 0;
    this.smoothLatVel = 0;
    this.lastTime = -1;
  }
}

/**
 * Critically damped spring between the noise-driven target rotation and the
 * rotation actually applied to the projection. Whatever the sliders ask for,
 * the globe eases toward it without overshoot. Stepped with the exact
 * solution, so it is stable and frame-rate independent for any dt.
 */
export class RotationSpring {
  private pos: [number, number] = [0, 0];
  private vel: [number, number] = [0, 0];
  private target: [number, number] | null = null;

  /** Advance by dt seconds toward target; tau is the smoothing time in seconds. */
  step(target: [number, number], dt: number, tau: number): [number, number] {
    if (this.target === null || tau <= 0) return this.snap(target);
    this.target = target;
    const w = 1 / tau;
    const decay = Math.exp(-w * dt);
    for (let i = 0; i < 2; i++) {
      const c1 = this.pos[i] - target[i];
      const c2 = this.vel[i] + w * c1;
      this.pos[i] = target[i] + (c1 + c2 * dt) * decay;
      this.vel[i] = (c2 - w * (c1 + c2 * dt)) * decay;
    }
    return [this.pos[0], this.pos[1]];
  }

  /**
   * For frames where time did not advance (paused). Stays put if the target
   * is unchanged, so pausing mid-glide does not jump; snaps if the target
   * moved (a slider changed), so paused edits show up immediately.
   */
  hold(target: [number, number]): [number, number] {
    const prev = this.target;
    if (prev !== null && prev[0] === target[0] && prev[1] === target[1]) {
      return [this.pos[0], this.pos[1]];
    }
    return this.snap(target);
  }

  /** Independent copy, so an export can run ahead without moving the live map. */
  clone(): RotationSpring {
    const c = new RotationSpring();
    c.pos = [this.pos[0], this.pos[1]];
    c.vel = [this.vel[0], this.vel[1]];
    c.target = this.target && [this.target[0], this.target[1]];
    return c;
  }

  snap(target: [number, number]): [number, number] {
    this.target = target;
    this.pos = [target[0], target[1]];
    this.vel = [0, 0];
    return [target[0], target[1]];
  }
}
