import type { GeoProjection } from "d3-geo";
import { dyeNoise4D, WAVE_SPEED, type WarpLoop } from "./noise";
import { Flow, inViewFrame, toVec, Turn, waveFlow, type Vec } from "./warp";
import type { MapParams, Theme } from "../types";

// Color schemes. "default" is the plain one-color ink. The others paint
// everything the map draws (land, graticule, outline) with a tie-dye field
// that lives on the globe, not the screen: stripes along the contours of a
// noise pattern on the sphere, so they turn with the projection, bend with the
// same wave warp as the land and lines, and slosh a little further on top of it.

export type ColorSchemeName = "default" | "earth" | "psychedelic" | "oil" | "blueprint" | "sunset" | "lava" | "moss" | "bruise" | "oldmap" | "magma" | "pastels" | "neapolitan" | "cmyk" | "rgb" | "gop" | "agate" | "topo";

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
    // Pastel rust, ochre, olive, and green, ending in a dusty sea blue. One set
    // for both themes so the map looks the same on light and dark paper.
    ramp: {
      light: { stops: ["#b87e64", "#ce946a", "#d9b072", "#b3b075", "#729f62", "#78988a", "#3b6594"] },
      dark: { stops: ["#b87e64", "#ce946a", "#d9b072", "#b3b075", "#729f62", "#78988a", "#3b6594"] },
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
        stops: ["#c59f00", "#d13955", "#931f82", "#1a73a6", "#17a18c"],
        cyclic: true,
      },
      dark: {
        stops: ["#d1b226", "#d13955", "#931f82", "#1a73a6", "#1eb8a2"],
        cyclic: true,
      },
    },
    stripes: 1.1,
  },
  {
    name: "oil",
    label: "oil slick",
    // The sheen of oil on water, blended all the way around: deep teal, violet,
    // magenta, bronze, green. Mid-dark and saturated, so one set reads on both
    // papers.
    ramp: {
      light: { stops: ["#0f6e7c", "#5b3fb0", "#b0308f", "#b07a2a", "#3f8f55"], cyclic: true },
      dark: { stops: ["#17909f", "#7557d4", "#cc3fa8", "#c4913a", "#4fae6a"], cyclic: true },
    },
    stripes: 1.1,
  },
  {
    name: "blueprint",
    label: "blueprint",
    // A cyanotype: navy through to cyan. Each theme drops the end that would
    // vanish into its paper.
    ramp: {
      light: { stops: ["#12284f", "#1b3f7a", "#2459a3", "#2f78c2", "#3a98cf"] },
      dark: { stops: ["#2a5fae", "#357fca", "#48a0dc", "#6fc0e8", "#a5def2"] },
    },
  },
  {
    name: "sunset",
    label: "sunset",
    // Indigo, plum, and coral up to a warm peach, deepened on light paper.
    ramp: {
      light: { stops: ["#2b2a6b", "#6a2f7d", "#a8386f", "#d2553f", "#d98a3d"] },
      dark: { stops: ["#4a48a8", "#8a45a0", "#c9508a", "#f0745c", "#f7b97c"] },
    },
  },
  {
    name: "lava",
    label: "lava lamp",
    // Hot orange, pink, and deep purple blobs, blended all the way around.
    ramp: {
      light: { stops: ["#e8590c", "#e0245e", "#8e1f9c", "#4a1a78", "#c2255c"], cyclic: true },
      dark: { stops: ["#ff7a1f", "#ff3d77", "#b13cc4", "#6a30b0", "#e83e7a"], cyclic: true },
    },
    stripes: 0.8,
  },
  {
    name: "moss",
    label: "moss",
    // Forest green through fern to a lichen yellow-green. Each theme drops the
    // end that would vanish into its paper.
    ramp: {
      light: { stops: ["#1f3d2a", "#2f5c36", "#4a7a3c", "#6f9440", "#93a544"] },
      dark: { stops: ["#3d7048", "#56904c", "#7aab52", "#a3c25c", "#cdd67a"] },
    },
  },
  {
    name: "bruise",
    label: "bruise",
    // Plum, slate blue, yellow-green, and mauve, blended all the way around.
    ramp: {
      light: { stops: ["#5a2a5e", "#48597f", "#8a8f3a", "#9a5f7a"], cyclic: true },
      dark: { stops: ["#8a4a90", "#6f86b3", "#b3b85a", "#c184a2"], cyclic: true },
    },
  },
  {
    name: "oldmap",
    label: "old map",
    // An antique atlas: sepia, tan, and faded teal.
    ramp: {
      light: { stops: ["#6b4a2b", "#9a7445", "#b89b62", "#7f9a8a", "#4f7f85"] },
      dark: { stops: ["#a87c4f", "#c9a574", "#dcc596", "#9dbdaa", "#6fa3a8"] },
    },
  },
  {
    name: "magma",
    label: "magma",
    // Each theme drops the end of magma that would vanish into its background.
    ramp: { light: { stops: MAGMA.slice(0, 8) }, dark: { stops: MAGMA.slice(2) } },
  },
  {
    name: "pastels",
    label: "pastels",
    // Pink, butter yellow, mint, lavender, and baby blue, blended all the way
    // around; a little deeper on light paper so they don't wash out.
    ramp: {
      light: { stops: ["#e79ab5", "#e6c95a", "#86c9a0", "#b39ad6", "#83b8de"], cyclic: true },
      dark: { stops: ["#f7b9cd", "#f7e59a", "#aee3c1", "#cdb8ee", "#a9d3f2"], cyclic: true },
    },
  },
  // Flat stripes. Every scheme from here on uses `bands`; the picker lists them
  // under their own heading.
  {
    name: "neapolitan",
    label: "neapolitan",
    // Chocolate, strawberry, and vanilla in flat stripes. The vanilla is
    // toasted on light paper so it doesn't vanish; the seam is the paper's
    // opposite, thin, like the line between scoops.
    ramp: {
      light: { stops: ["#5c3a28", "#d9728a", "#c9a66b"], bands: { seam: { color: "#3a2418", width: 0.04 } } },
      dark: { stops: ["#8a5a3e", "#f08ca4", "#f3e3bd"], bands: { seam: { color: "#3a2418", width: 0.04 } } },
    },
    stripes: 0.9,
  },
  {
    name: "cmyk",
    label: "cmyk",
    // The four printing inks. The black is charcoal on dark paper so it shows.
    ramp: {
      light: { stops: ["#00a3d7", "#d6247e", "#e3b900", "#1f1b16"], bands: { seam: { color: "#1c1b19", width: 0.04 } } },
      dark: { stops: ["#1fb8ee", "#ec3f97", "#ffe11f", "#5a554d"], bands: { seam: { color: "#1c1b19", width: 0.04 } } },
    },
    stripes: 0.9,
  },
  {
    name: "rgb",
    label: "rgb",
    // The three screen primaries.
    ramp: {
      light: { stops: ["#d62828", "#2e9e3f", "#2456c9"], bands: { seam: { color: "#1c1b19", width: 0.04 } } },
      dark: { stops: ["#f04444", "#3fc257", "#4f7dee"], bands: { seam: { color: "#1c1b19", width: 0.04 } } },
    },
    stripes: 0.9,
  },
  {
    name: "gop",
    label: "gop",
    // Green, orange, purple: the paint secondaries.
    ramp: {
      light: { stops: ["#2f9a48", "#e8730c", "#7b3aa8"], bands: { seam: { color: "#1c1b19", width: 0.04 } } },
      dark: { stops: ["#45b862", "#ff8f2e", "#a05fd0"], bands: { seam: { color: "#1c1b19", width: 0.04 } } },
    },
    stripes: 0.9,
  },
  {
    name: "agate",
    label: "agate",
    // A sliced stone: rust, cream, gray-blue, charcoal, and amber.
    ramp: {
      light: { stops: ["#a8502f", "#d6c29c", "#7d93a6", "#3b3a3d", "#c98a5a"], bands: { seam: { color: "#2a2422", width: 0.04 } } },
      dark: { stops: ["#c0633d", "#eadfc8", "#93abc0", "#5d5c63", "#dba070"], bands: { seam: { color: "#2a2422", width: 0.04 } } },
    },
    stripes: 0.9,
  },
  {
    name: "topo",
    label: "topo",
    // Elevation bands on a hiking map: greens, tans, browns, and snow, with the
    // seams as contour lines.
    ramp: {
      light: { stops: ["#3f7d4a", "#7fa35a", "#c2ae6c", "#a9805a", "#7a5a45", "#d6cdbb"], bands: { seam: { color: "#3a2f26", width: 0.04 } } },
      dark: { stops: ["#559a61", "#94b96d", "#d9c98c", "#bf9670", "#94705a", "#efe9df"], bands: { seam: { color: "#3a2f26", width: 0.04 } } },
    },
    stripes: 0.9,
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

// One lookup table is one full trip through the stripes: a wrapping ramp once
// around, any other ramp there and back.
const LUT_SIZE = 512;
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
    const t = i / LUT_SIZE;
    const x = (cyclic ? t : 1 - Math.abs(2 * t - 1)) * (rgb.length - 1);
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
// Where the projection squeezes the globe (the outer rim of the conics, where
// 20° of latitude is a few pixels deep), the field changes too fast for the
// coarse grid and the interpolation turns the stripes into beads. Where the
// field bends between grid points by more than this many stripes, it is worked
// out point by point at the tint image's resolution instead. (A steady climb,
// however steep, comes through the interpolation fine.)
const STEEP = 0.4;

/** An export's loop, so the colors come back to where they started. */
export interface DyeLoop {
  startTime: number;
  seconds: number;
}

/** Stripe position at point `i` of a set of screen points, NaN off the map. */
type Sampler = (at: ViewPoints, i: number) => number;

/**
 * Which point of the sphere lies under each pixel of an image laid over the
 * map, in the view's frame. That never changes while the globe turns, so each
 * one is worked out the first time it's needed and kept.
 */
class ViewPoints {
  private xyz: Float32Array;
  private key: string;
  private proj: GeoProjection;
  private w: number;
  private h: number;
  private width: number;
  private height: number;

  private constructor(proj: GeoProjection, key: string, w: number, h: number, width: number, height: number) {
    this.proj = proj;
    this.key = key;
    this.w = w;
    this.h = h;
    this.width = width;
    this.height = height;
    // Infinity means not worked out yet, NaN means off the map.
    this.xyz = new Float32Array(w * h * 3).fill(Infinity);
  }

  /** `old` if it still fits, or a fresh set. */
  static reuse(old: ViewPoints | null, proj: GeoProjection, w: number, h: number, width: number, height: number): ViewPoints {
    const key = [w, h, width, height, proj.scale(), proj.translate()].join();
    return old?.proj === proj && old.key === key ? old : new ViewPoints(proj, key, w, h, width, height);
  }

  /** Write point `i` to `out`; false if it is off the map. */
  get(i: number, out: Vec): boolean {
    const { xyz } = this;
    const k = i * 3;
    if (xyz[k] === Infinity) this.find(i);
    out[0] = xyz[k];
    out[1] = xyz[k + 1];
    out[2] = xyz[k + 2];
    return out[0] === out[0];
  }

  private find(i: number): void {
    const sx = (((i % this.w) + 0.5) / this.w) * this.width;
    const sy = ((Math.floor(i / this.w) + 0.5) / this.h) * this.height;
    const { proj } = this;
    const v = inViewFrame(proj, () => {
      const geo = proj.invert!([sx, sy]);
      // Off the map: no inverse, or one that doesn't project back here.
      const back = geo && Number.isFinite(geo[0]) && Number.isFinite(geo[1]) ? proj(geo) : null;
      if (!geo || !back || !(Math.abs(back[0] - sx) <= 1 && Math.abs(back[1] - sy) <= 1)) return null;
      return toVec(geo[0], geo[1]);
    });
    this.xyz.set(v ?? [NaN, NaN, NaN], i * 3);
  }
}

/**
 * Paints the tie-dye field for one frame and tints whatever is already drawn
 * on a canvas with it, keeping the drawing's shape and transparency.
 */
export class TieDye {
  private field = document.createElement("canvas");
  private image: ImageData | null = null;
  private grid = new Float32Array(0);
  private coarse: ViewPoints | null = null;
  private fine: ViewPoints | null = null;

  /**
   * Tint the opaque parts of `ctx` (width × height in the projection's units)
   * with the field at `time`. The canvas must have a transparent background.
   */
  tint(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    proj: GeoProjection,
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
    const sample = this.fillGrid(gw, gh, width, height, proj, p, time, scheme.stripes ?? DEFAULT_STRIPES, loop);

    const scale = ramp.bands ? BANDS_FIELD_SCALE : FIELD_SCALE;
    const fw = Math.max(8, Math.round(width * scale));
    const fh = Math.max(8, Math.round(height * scale));
    this.paint(fw, fh, gw, gh, width, height, sample, proj, getLUT(scheme, theme));

    ctx.save();
    ctx.globalCompositeOperation = "source-in";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.field, 0, 0, width, height);
    ctx.restore();
  }

  /**
   * Stripe position at each grid point, NaN where the point is off the map.
   * Returns the function that works out one point, for refining steep cells.
   */
  private fillGrid(gw: number, gh: number, width: number, height: number, proj: GeoProjection, p: MapParams, time: number, stripes: number, loop?: DyeLoop): Sampler {
    if (this.grid.length !== gw * gh) this.grid = new Float32Array(gw * gh);
    const grid = this.grid;
    const warpLoop: WarpLoop | undefined = loop && { start: loop.startTime * WAVE_SPEED, period: loop.seconds * WAVE_SPEED };
    const sloshLoop: WarpLoop | undefined = loop && { start: loop.startTime * SLOSH_SPEED + SLOSH_OFFSET, period: loop.seconds * SLOSH_SPEED };
    const slosh = new Flow(SLOSH_FREQ, SLOSH_AMPLITUDE, time * SLOSH_SPEED + SLOSH_OFFSET, sloshLoop);
    const turn = new Turn(proj.rotate());
    const waves = waveFlow(p, time, warpLoop);
    const u: Vec = [0, 0, 0];

    const sample = (at: ViewPoints, i: number): number => {
      if (!at.get(i, u)) return NaN;
      // What's drawn here was moved here by the land's waves; step back to
      // where it came from so the colors ride along with it.
      waves?.move(u, -1);
      turn.toGlobe(u);
      slosh.move(u);

      // Pattern noise sampled on the unit sphere, so it's seamless everywhere.
      const [ux, uy, uz] = u;
      const x = ux * PATTERN_FREQ;
      const y = uy * PATTERN_FREQ;
      const z = uz * PATTERN_FREQ;
      const n = dyeNoise4D(x, y, z, 0) + 0.25 * dyeNoise4D(x * 2.3 + 7, y * 2.3, z * 2.3, 3.1);
      const g = (ux * AXIS[0] + uy * AXIS[1] + uz * AXIS[2]) * GRADIENT;
      return (g + n) * stripes;
    };

    this.coarse = ViewPoints.reuse(this.coarse, proj, gw, gh, width, height);
    for (let i = 0; i < grid.length; i++) grid[i] = sample(this.coarse, i);
    this.markSteep(gw, gh);
    return sample;
  }

  private steep = new Uint8Array(0);

  /** Flag grid cells where the field changes abruptly between neighbors, and the cells around them. */
  private markSteep(gw: number, gh: number): void {
    if (this.steep.length !== gw * gh) this.steep = new Uint8Array(gw * gh);
    const grid = this.grid;
    const steep = this.steep;
    steep.fill(0);
    const mark = (gx: number, gy: number) => {
      for (let y = Math.max(0, gy - 1); y <= Math.min(gh - 1, gy + 1); y++) {
        for (let x = Math.max(0, gx - 1); x <= Math.min(gw - 1, gx + 1); x++) steep[y * gw + x] = 1;
      }
    };
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        const v = grid[i];
        // NaN compares false, so off-map neighbors never count. Next to them
        // there is nothing to compare a climb with, so any big step counts.
        const abrupt = (before: number, after: number) =>
          Math.abs(before + after - 2 * v) > STEEP || (before !== before && Math.abs(after - v) > STEEP) || (after !== after && Math.abs(before - v) > STEEP);
        if (abrupt(gx > 0 ? grid[i - 1] : NaN, gx + 1 < gw ? grid[i + 1] : NaN) || abrupt(gy > 0 ? grid[i - gw] : NaN, gy + 1 < gh ? grid[i + gw] : NaN)) mark(gx, gy);
      }
    }
  }

  private rows = new Float32Array(0);
  private values = new Float32Array(0);

  /**
   * Interpolate the grid up to the tint image with Catmull-Rom cubics (smooth
   * band edges, unlike bilinear, which kinks them at every grid cell), then
   * color it. Grid cells flagged steep are worked out point by point first.
   */
  private paint(fw: number, fh: number, gw: number, gh: number, width: number, height: number, sample: Sampler, proj: GeoProjection, lut: Uint8ClampedArray): void {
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

    // Steep cells: replace the interpolated value with the real one.
    const steep = this.steep;
    const fine = (this.fine = ViewPoints.reuse(this.fine, proj, fw, fh, width, height));
    for (let py = 0; py < fh; py++) {
      const row = Math.min(gh - 1, Math.floor(((py + 0.5) / fh) * gh)) * gw;
      const o = py * fw;
      for (let px = 0; px < fw; px++) {
        if (!steep[row + Math.min(gw - 1, Math.floor(((px + 0.5) / fw) * gw))]) continue;
        const v = sample(fine, o + px);
        if (v === v) vals[o + px] = v;
      }
    }

    const data = this.image.data;
    // Each pixel gets the ramp averaged over the stretch of stripes it covers.
    // That keeps hard band edges smooth, and where stripes are thinner than a
    // pixel (the squeezed rim of a conic) it blends them instead of sampling
    // one at random, which showed up as beads.
    const prefix = getPrefix(lut);
    let k = 0;
    for (let py = 0; py < fh; py++) {
      const o = py * fw;
      for (let px = 0; px < fw; px++) {
        const s = vals[o + px];
        const f = s - Math.floor(s);
        // How far the stripe position moves across this pixel.
        const dx = px + 1 < fw ? vals[o + px + 1] - s : s - vals[o + px - 1];
        const dy = py + 1 < fh ? vals[o + fw + px] - s : s - vals[o - fw + px];
        const w = Math.min(1, Math.abs(dx) + Math.abs(dy)) * LUT_SIZE;
        averageLUT(prefix, f * LUT_SIZE, w, data, k);
        k += 4;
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
