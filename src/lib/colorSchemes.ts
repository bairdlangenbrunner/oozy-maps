import type * as d3 from "d3-geo";
import { displacement, dyeNoise4D, type WarpLoop } from "./noise";
import type { MapParams, Theme } from "../types";

// Color schemes. "default" is the plain one-color ink. The others paint
// everything the map draws (land, graticule, outline) with a tie-dye field
// that lives on the globe, not the screen: stripes along the contours of a
// noise pattern on the sphere, so they turn with the projection, bend with the
// same wave warp as the land and lines, and slosh a little further on top of it.

export type ColorSchemeName = "default" | "earth" | "psychedelic" | "magma";

interface Ramp {
  stops: string[];
  /** Wrap around (last color flows into the first) instead of bouncing back. */
  cyclic?: boolean;
  /**
   * Flat, hard-edged bands of each color instead of a smooth blend, each
   * starting with a thin seam of `seam.color` (always wraps around).
   */
  bands?: { seam: { color: string; width: number } };
}

export interface ColorScheme {
  name: ColorSchemeName;
  label: string;
  /** null for the plain ink scheme. */
  ramp: Record<Theme, Ramp> | null;
  /** Trips through the ramp per unit of pattern noise; higher means thinner stripes. */
  stripes?: number;
}

// matplotlib's magma, sampled at ninths.
const MAGMA = ["#000004", "#1c1044", "#4f127b", "#812581", "#b5367a", "#e55064", "#fb8761", "#fec287", "#fcfdbf"];

export const COLOR_SCHEMES: ColorScheme[] = [
  { name: "default", label: "default", ramp: null },
  {
    name: "earth",
    label: "earth tones",
    ramp: {
      light: { stops: ["#7a3e22", "#a8572b", "#c4863a", "#8f8a3c", "#5f7342", "#3f5a4a"] },
      dark: { stops: ["#c26a3d", "#d9944e", "#e3bd6e", "#b5b15e", "#8fa56a", "#6f9483"] },
    },
  },
  {
    name: "psychedelic",
    label: "psychedelic",
    // A five-color tie-dye palette blended all the way around: sunflower,
    // watermelon, violet, cerulean, aqua. On light paper the yellow and aqua
    // are deepened so thin lines still show.
    ramp: {
      light: {
        stops: ["#f0c200", "#ff4668", "#b3269e", "#208cca", "#1cc4ab"],
        cyclic: true,
      },
      dark: {
        stops: ["#ffd92e", "#ff4668", "#b3269e", "#208cca", "#25e1c6"],
        cyclic: true,
      },
    },
    stripes: 1.1,
  },
  {
    name: "magma",
    label: "magma",
    // Each theme drops the end of magma that would vanish into its background.
    ramp: { light: { stops: MAGMA.slice(0, 8) }, dark: { stops: MAGMA.slice(2) } },
  },
];

export const DEFAULT_SCHEME: ColorSchemeName = "default";

export function getScheme(name: string): ColorScheme | undefined {
  return COLOR_SCHEMES.find((s) => s.name === name);
}

/** CSS gradient of a scheme's ramp, for swatches. */
export function schemeGradient(scheme: ColorScheme, theme: Theme, ink: string): string {
  if (!scheme.ramp) return ink;
  const { stops, cyclic, bands } = scheme.ramp[theme];
  if (bands) {
    const w = 100 / stops.length;
    return `linear-gradient(90deg, ${stops.map((c, i) => `${c} ${i * w}% ${(i + 1) * w}%`).join(", ")})`;
  }
  return `linear-gradient(90deg, ${[...stops, ...(cyclic ? [stops[0]] : [])].join(", ")})`;
}

// ── Lookup tables ───────────────────────────────────────────────────────────

const LUT_SIZE = 256;
const lutCache = new Map<string, Uint8ClampedArray>();

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function getLUT(scheme: ColorScheme, theme: Theme): Uint8ClampedArray {
  const key = `${scheme.name}:${theme}`;
  const cached = lutCache.get(key);
  if (cached) return cached;
  const { stops, cyclic, bands } = scheme.ramp![theme];
  const lut = new Uint8ClampedArray(LUT_SIZE * 3);
  if (bands) {
    const seam = hexToRgb(bands.seam.color);
    const flat = stops.map(hexToRgb);
    for (let i = 0; i < LUT_SIZE; i++) {
      const x = (i / LUT_SIZE) * flat.length;
      const j = Math.floor(x);
      const c = x - j < bands.seam.width ? seam : flat[j];
      lut.set(c, i * 3);
    }
    lutCache.set(key, lut);
    return lut;
  }
  const rgb = (cyclic ? [...stops, stops[0]] : stops).map(hexToRgb);
  for (let i = 0; i < LUT_SIZE; i++) {
    const x = (i / (LUT_SIZE - 1)) * (rgb.length - 1);
    const j = Math.min(Math.floor(x), rgb.length - 2);
    const f = x - j;
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = rgb[j][c] + (rgb[j + 1][c] - rgb[j][c]) * f;
  }
  lutCache.set(key, lut);
  return lut;
}

// ── Tie-dye field ───────────────────────────────────────────────────────────

// Pattern on the sphere: a gentle gradient along a tilted axis, bent by noise.
// The gradient's contours are long flowing bands (instead of the rings plain
// noise would give) and spread the values so every color gets used.
const PATTERN_FREQ = 1.3;
const GRADIENT = 1.6;
const AXIS = (() => {
  const v = [0.45, 0.3, 0.84];
  const m = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => c / m);
})();
const DEFAULT_STRIPES = 1.2;
// The slosh: the same kind of warp as the land's waves, slower and wider, so
// the colors wander on their own without smearing. Degrees, noise units, and
// noise units per second. The offset keeps it out of step with the land's waves.
const SLOSH_AMPLITUDE = 14;
const SLOSH_FREQ = 0.9;
const SLOSH_SPEED = 0.12;
const SLOSH_OFFSET = 50;
// The field is worked out on a coarse grid (it's smooth, and each point costs
// a projection invert and several noise samples) and interpolated up to the
// tint image, which is drawn below full size and smoothed up. Hard-edged
// bands get a finer tint image so their edges stay crisp.
const GRID_SCALE = 0.15;
const BANDS_GRID_SCALE = 0.22;
const FIELD_SCALE = 0.35;
const BANDS_FIELD_SCALE = 1;
// Off-map grid points get filled from their neighbors this many times before
// interpolating, so map edges aren't pulled toward a made-up value.
const FILL_PASSES = 3;

/** An export's loop, so the colors come back to where they started. */
export interface DyeLoop {
  startTime: number;
  seconds: number;
}

const clampLat = (lat: number) => Math.max(-89.99, Math.min(89.99, lat));

/**
 * Paints the tie-dye field for one frame and tints whatever is already drawn
 * on a canvas with it, keeping the drawing's shape and transparency.
 */
export class TieDye {
  private field = document.createElement("canvas");
  private image: ImageData | null = null;
  private grid = new Float32Array(0);

  /**
   * Tint the opaque parts of `ctx` (width × height in the projection's units)
   * with the field at `time`. The canvas must have a transparent background.
   */
  tint(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    proj: d3.GeoProjection,
    p: MapParams,
    time: number,
    scheme: ColorScheme,
    theme: Theme,
    loop?: DyeLoop
  ): void {
    if (!scheme.ramp) return;
    const ramp = scheme.ramp[theme];
    const gridScale = ramp.bands ? BANDS_GRID_SCALE : GRID_SCALE;
    const gw = Math.max(4, Math.round(width * gridScale));
    const gh = Math.max(4, Math.round(height * gridScale));
    this.fillGrid(gw, gh, width, height, proj, p, time, scheme.stripes ?? DEFAULT_STRIPES, loop);

    const scale = ramp.bands ? BANDS_FIELD_SCALE : FIELD_SCALE;
    const fw = Math.max(8, Math.round(width * scale));
    const fh = Math.max(8, Math.round(height * scale));
    this.paint(fw, fh, gw, gh, getLUT(scheme, theme), !!(ramp.cyclic || ramp.bands), !!ramp.bands);

    ctx.save();
    ctx.globalCompositeOperation = "source-in";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.field, 0, 0, width, height);
    ctx.restore();
  }

  /** Stripe position at each grid point, NaN where the point is off the map. */
  private fillGrid(gw: number, gh: number, width: number, height: number, proj: d3.GeoProjection, p: MapParams, time: number, stripes: number, loop?: DyeLoop): void {
    if (this.grid.length !== gw * gh) this.grid = new Float32Array(gw * gh);
    const grid = this.grid;
    const warping = p.waveAmplitude > 0;
    const warpLoop: WarpLoop | undefined = loop && { start: loop.startTime * p.waveSpeed, period: loop.seconds * p.waveSpeed };
    const sloshLoop: WarpLoop | undefined = loop && { start: loop.startTime * SLOSH_SPEED + SLOSH_OFFSET, period: loop.seconds * SLOSH_SPEED };
    const sloshTime = time * SLOSH_SPEED + SLOSH_OFFSET;
    const invert = proj.invert!.bind(proj);

    for (let gy = 0; gy < gh; gy++) {
      const sy = ((gy + 0.5) / gh) * height;
      for (let gx = 0; gx < gw; gx++) {
        const sx = ((gx + 0.5) / gw) * width;
        const i = gy * gw + gx;
        const geo = invert([sx, sy]);
        // Off the map: no inverse, or one that doesn't project back here.
        const back = geo && Number.isFinite(geo[0]) && Number.isFinite(geo[1]) ? proj(geo) : null;
        if (!geo || !back || Math.abs(back[0] - sx) > 1 || Math.abs(back[1] - sy) > 1) {
          grid[i] = NaN;
          continue;
        }
        let [lon, lat] = geo;
        // What's drawn here was moved here by the land's wave warp; step back
        // to where it came from so the colors ride along with it.
        if (warping) {
          const [dLon, dLat] = displacement(lon, lat, p.waveFrequency, p.waveAmplitude, time * p.waveSpeed, warpLoop);
          lon -= dLon;
          lat = clampLat(lat - dLat);
        }
        const [sLon, sLat] = displacement(lon, lat, SLOSH_FREQ, SLOSH_AMPLITUDE, sloshTime, sloshLoop);
        lon += sLon;
        lat = clampLat(lat + sLat);

        // Pattern noise sampled on the unit sphere, so it's seamless everywhere.
        const λ = (lon * Math.PI) / 180;
        const φ = (lat * Math.PI) / 180;
        const ux = Math.cos(φ) * Math.cos(λ);
        const uy = Math.cos(φ) * Math.sin(λ);
        const uz = Math.sin(φ);
        const x = ux * PATTERN_FREQ;
        const y = uy * PATTERN_FREQ;
        const z = uz * PATTERN_FREQ;
        const n = dyeNoise4D(x, y, z, 0) + 0.25 * dyeNoise4D(x * 2.3 + 7, y * 2.3, z * 2.3, 3.1);
        const g = (ux * AXIS[0] + uy * AXIS[1] + uz * AXIS[2]) * GRADIENT;
        grid[i] = (g + n) * stripes;
      }
    }
  }

  private rows = new Float32Array(0);
  private values = new Float32Array(0);

  /**
   * Interpolate the grid up to the tint image with Catmull-Rom cubics (smooth
   * band edges, unlike bilinear, which kinks them at every grid cell), then
   * color it. Hard-edged bands are anti-aliased by averaging the ramp over the
   * stretch each pixel covers.
   */
  private paint(fw: number, fh: number, gw: number, gh: number, lut: Uint8ClampedArray, cyclic: boolean, antialias: boolean): void {
    if (this.field.width !== fw || this.field.height !== fh || !this.image) {
      this.field.width = fw;
      this.field.height = fh;
      this.image = new ImageData(fw, fh);
    }
    const grid = this.grid;
    fillOffMap(grid, gw, gh);

    // Pass 1: along each grid row, out to the image's width.
    if (this.rows.length !== gh * fw) this.rows = new Float32Array(gh * fw);
    const rows = this.rows;
    const xs = cubicTaps(fw, gw);
    for (let gy = 0; gy < gh; gy++) {
      const g = gy * gw;
      const o = gy * fw;
      for (let px = 0; px < fw; px++) {
        const t = px * 8;
        rows[o + px] =
          grid[g + xs[t]] * xs[t + 4] + grid[g + xs[t + 1]] * xs[t + 5] +
          grid[g + xs[t + 2]] * xs[t + 6] + grid[g + xs[t + 3]] * xs[t + 7];
      }
    }
    // Pass 2: down each column.
    if (this.values.length !== fw * fh) this.values = new Float32Array(fw * fh);
    const vals = this.values;
    const ys = cubicTaps(fh, gh);
    for (let py = 0; py < fh; py++) {
      const t = py * 8;
      const r0 = ys[t] * fw, r1 = ys[t + 1] * fw, r2 = ys[t + 2] * fw, r3 = ys[t + 3] * fw;
      const w0 = ys[t + 4], w1 = ys[t + 5], w2 = ys[t + 6], w3 = ys[t + 7];
      const o = py * fw;
      for (let px = 0; px < fw; px++) {
        vals[o + px] = rows[r0 + px] * w0 + rows[r1 + px] * w1 + rows[r2 + px] * w2 + rows[r3 + px] * w3;
      }
    }

    const data = this.image.data;
    const prefix = antialias ? getPrefix(lut) : null;
    let k = 0;
    for (let py = 0; py < fh; py++) {
      const o = py * fw;
      for (let px = 0; px < fw; px++) {
        const s = vals[o + px];
        const f = s - Math.floor(s);
        if (prefix) {
          // How far the stripe position moves across this pixel.
          const dx = px + 1 < fw ? vals[o + px + 1] - s : s - vals[o + px - 1];
          const dy = py + 1 < fh ? vals[o + fw + px] - s : s - vals[o - fw + px];
          const w = Math.min(1, Math.abs(dx) + Math.abs(dy)) * LUT_SIZE;
          averageLUT(prefix, f * LUT_SIZE, w, data, k);
          k += 4;
          continue;
        }
        const v = cyclic ? f : 1 - Math.abs(2 * f - 1);
        const li = Math.min(LUT_SIZE - 1, Math.floor(v * LUT_SIZE)) * 3;
        data[k++] = lut[li];
        data[k++] = lut[li + 1];
        data[k++] = lut[li + 2];
        data[k++] = 255;
      }
    }
    this.field.getContext("2d")!.putImageData(this.image, 0, 0);
  }
}

/** Give off-map (NaN) grid points their on-map neighbors' average, a few rings deep. */
function fillOffMap(grid: Float32Array, gw: number, gh: number): void {
  for (let pass = 0; pass < FILL_PASSES; pass++) {
    let changed = false;
    const prev = grid.slice();
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (prev[i] === prev[i]) continue;
        let sum = 0, n = 0;
        if (gx > 0 && prev[i - 1] === prev[i - 1]) { sum += prev[i - 1]; n++; }
        if (gx < gw - 1 && prev[i + 1] === prev[i + 1]) { sum += prev[i + 1]; n++; }
        if (gy > 0 && prev[i - gw] === prev[i - gw]) { sum += prev[i - gw]; n++; }
        if (gy < gh - 1 && prev[i + gw] === prev[i + gw]) { sum += prev[i + gw]; n++; }
        if (n) { grid[i] = sum / n; changed = true; }
      }
    }
    if (!changed) break;
  }
  // Anything still unfilled is far from the map; any value will do.
  for (let i = 0; i < grid.length; i++) if (grid[i] !== grid[i]) grid[i] = 0;
}

const tapCache = new Map<string, Float32Array>();

/**
 * For each of `out` output pixels, the four grid indices (clamped at the
 * edges) and Catmull-Rom weights that interpolate an `n`-point grid row.
 * Grid point i sits at the center of its cell, like the output pixels.
 */
function cubicTaps(out: number, n: number): Float32Array {
  const key = `${out}:${n}`;
  const cached = tapCache.get(key);
  if (cached) return cached;
  const taps = new Float32Array(out * 8);
  const scale = n / out;
  for (let p = 0; p < out; p++) {
    const x = (p + 0.5) * scale - 0.5;
    const i = Math.floor(x);
    const t = x - i;
    const t2 = t * t, t3 = t2 * t;
    const o = p * 8;
    for (let j = 0; j < 4; j++) taps[o + j] = Math.min(n - 1, Math.max(0, i - 1 + j));
    taps[o + 4] = (-t3 + 2 * t2 - t) / 2;
    taps[o + 5] = (3 * t3 - 5 * t2 + 2) / 2;
    taps[o + 6] = (-3 * t3 + 4 * t2 + t) / 2;
    taps[o + 7] = (t3 - t2) / 2;
  }
  tapCache.set(key, taps);
  return taps;
}

const prefixCache = new WeakMap<Uint8ClampedArray, Float32Array>();

/** Running totals of a cyclic LUT laid out twice, for averaging any stretch of it. */
function getPrefix(lut: Uint8ClampedArray): Float32Array {
  const cached = prefixCache.get(lut);
  if (cached) return cached;
  const n = LUT_SIZE * 2;
  const prefix = new Float32Array((n + 1) * 3);
  for (let i = 0; i < n; i++) {
    const li = (i % LUT_SIZE) * 3;
    for (let c = 0; c < 3; c++) prefix[(i + 1) * 3 + c] = prefix[i * 3 + c] + lut[li + c];
  }
  prefixCache.set(lut, prefix);
  return prefix;
}

/** Running total up to a fractional LUT position x, in [0, 2 × LUT_SIZE]. */
function prefixAt(prefix: Float32Array, x: number, c: number): number {
  const i = Math.floor(x);
  const lo = prefix[i * 3 + c];
  // The total grows by LUT entry i between i and i + 1.
  return lo + (x - i) * (prefix[(i + 1) * 3 + c] - lo);
}

/** Average color of the cyclic LUT over a stretch `width` wide centered at `center`. */
function averageLUT(prefix: Float32Array, center: number, width: number, out: Uint8ClampedArray, k: number): void {
  const w = Math.max(width, 0.5);
  let a = center - w / 2;
  if (a < 0) a += LUT_SIZE;
  const b = Math.min(a + w, LUT_SIZE * 2 - 1e-6);
  const span = b - a;
  for (let c = 0; c < 3; c++) {
    out[k + c] = (prefixAt(prefix, b, c) - prefixAt(prefix, a, c)) / span;
  }
  out[k + 3] = 255;
}
