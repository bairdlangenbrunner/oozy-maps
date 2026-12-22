import alea from "alea";

/** Writes a push (x, y, z) for one point in space and time. */
export type WaveField = (x: number, y: number, z: number, w: number, out: [number, number, number]) => void;

const WAVES = 10;
// The usual size of the push matches simplex noise, which the map used before,
// so the sliders mean what they did.
const STRENGTH = 0.2975;
// How many waves fit in one unit of space (and time), about.
const FINENESS = 1.2;

/**
 * A push that changes smoothly from place to place: plain sine waves running
 * in random directions, added up. Simplex noise is patched together from small
 * cells, and carrying a map along it shows their corners as kinks in the
 * coastlines and grid. Sines have no cells. Each wave pushes sideways to the
 * way it runs, like an S-wave, so it bends the land without squashing it.
 */
export function createWaveField(seed: string): WaveField {
  const random = alea(seed);
  // A random direction in `n` dimensions, evenly spread.
  const direction = (n: number): number[] => {
    const v = Array.from({ length: n }, () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()));
    const len = Math.hypot(...v);
    return v.map((c) => c / len);
  };
  const waves = new Float64Array(WAVES * 8);
  const height = STRENGTH * Math.sqrt(6 / WAVES);
  for (let i = 0; i < WAVES; i++) {
    // Time is the fourth dimension, so each wave drifts at its own pace.
    // Lengths are spread out so the pattern never visibly repeats.
    const size = FINENESS * (0.8 + (0.4 * (i + 0.5)) / WAVES);
    const [kx, ky, kz, kw] = direction(4).map((c) => c * size);
    const a = direction(3);
    const along = (a[0] * kx + a[1] * ky + a[2] * kz) / (kx * kx + ky * ky + kz * kz);
    const side = [a[0] - along * kx, a[1] - along * ky, a[2] - along * kz];
    const len = Math.hypot(...side) / height;
    waves.set([kx, ky, kz, kw, random(), side[0] / len, side[1] / len, side[2] / len], i * 8);
  }

  return (x, y, z, w, out) => {
    let a = 0, b = 0, c = 0;
    for (let i = 0; i < waves.length; i += 8) {
      // A sine made of parabolas, within 0.1% of Math.sin and many times
      // quicker; this runs for every stretch of land, several times a frame.
      let u = waves[i] * x + waves[i + 1] * y + waves[i + 2] * z + waves[i + 3] * w + waves[i + 4];
      u -= Math.floor(u + 0.5);
      const q = u * (8 - 16 * Math.abs(u));
      const s = q * (0.775 + 0.225 * Math.abs(q));
      a += waves[i + 5] * s;
      b += waves[i + 6] * s;
      c += waves[i + 7] * s;
    }
    out[0] = a;
    out[1] = b;
    out[2] = c;
  };
}
