import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo } from "mediabunny";
import { getFitObject, scaleWaves } from "../data/projections";
import { getLoopWanderRotation, WAVE_SPEED, wanderShape, type RotationSpring, type WarpLoop } from "./noise";
import { MapDrawer } from "./drawMap";
import { TieDye, type ColorScheme } from "./colorSchemes";
import type { MapParams, ProjectionDef, Theme } from "../types";

// Exports are square at Instagram's standard size, drawn fresh from the
// vector geometry every frame (no upscaling of the on-screen canvas).
export const EXPORT_SIZE = 1080;
export const EXPORT_SECONDS = 8;
// Blank border around the map, as a share of the square's side.
const MARGIN = 0.05;
// Coastline detail to keep, in pixels. Finer than the live map's: an export has time.
const LAND_DETAIL_PX = 0.35;
// GIF is kept at 20 fps because every frame adds to its size; video is cheap per frame.
const GIF_FPS = 20;
const MP4_FPS = 30;

export type ExportKind = "gif" | "mp4";

export interface ExportOptions {
  projectionDef: ProjectionDef;
  params: MapParams;
  /** Land at both resolutions; the same choice rule as the live map. */
  world: { low: GeoJSON.Feature[] | null; high: GeoJSON.Feature[] | null };
  fg: string;
  bg: string;
  theme: Theme;
  scheme: ColorScheme;
  /** Live animation time; the loop starts from the wander's position then. */
  startTime: number;
  /** Copy of the live spring; the export steps this, not the original. */
  spring: RotationSpring;
  /** Scale of the on-screen projection, used to keep line weights in proportion. */
  liveScale: number;
  onProgress: (fraction: number) => void;
}

/**
 * Draw one seamless loop of EXPORT_SECONDS at `fps` onto a square canvas,
 * calling `onFrame` after each frame is drawn. The rotation walks a closed
 * path through the noise and the warp blends back to its start, so the last
 * frame leads straight into the first. Free drift has no closed form, so
 * exports always use the wander.
 */
async function renderLoop(
  o: ExportOptions,
  fps: number,
  onFrame: (ctx: CanvasRenderingContext2D, index: number) => void | Promise<void>
): Promise<void> {
  const size = EXPORT_SIZE;
  const p = o.params;
  const proj = o.projectionDef.fn();
  const fitObject = getFitObject(o.projectionDef);
  const margin = size * MARGIN;
  proj.fitExtent([[margin, margin], [size - margin, size - margin]], fitObject);
  if (o.projectionDef.conic) {
    proj.clipExtent([[-margin, -margin], [size + margin, size + margin]]);
  }
  // Line weight in proportion to the on-screen map, so the export looks the same.
  const lineWidth = p.lineWidth * (proj.scale() / o.liveScale);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d canvas context");

  // The map is drawn on a see-through layer first so a color scheme can tint
  // just the map, then laid over the background.
  const layer = document.createElement("canvas");
  layer.width = size;
  layer.height = size;
  const lctx = layer.getContext("2d");
  if (!lctx) throw new Error("no 2d canvas context");
  const dye = new TieDye();
  const drawer = new MapDrawer();

  const dt = 1 / fps;
  const frames = Math.round(EXPORT_SECONDS * fps);
  const w = wanderShape(p.jitter);
  const target = (i: number) =>
    getLoopWanderRotation(i / frames, o.startTime, EXPORT_SECONDS, p.wanderSpeed, p.wanderAmount, w.frequency, w.octaves, w.lacunarity, w.persistence, p.lonLatRatio);
  const wp = scaleWaves(p, o.projectionDef);
  const warpLoop: WarpLoop = { start: o.startTime * WAVE_SPEED, period: EXPORT_SECONDS * WAVE_SPEED };

  // Run the smoothing spring around the loop once first, so its lag is
  // already settled and the end meets the start without a hitch.
  const spring = o.spring;
  spring.snap(target(0));
  for (let i = 1; i <= frames; i++) spring.step(target(i % frames), dt, w.smoothing);

  for (let i = 0; i < frames; i++) {
    const t = o.startTime + i * dt;
    const [lon, lat] = i === 0 ? spring.hold(target(0)) : spring.step(target(i), dt, w.smoothing);
    proj.rotate([lon, lat, 0]);

    lctx.clearRect(0, 0, size, size);
    drawer.draw(lctx, proj, o.projectionDef, wp, o.world, t, o.fg, lineWidth, LAND_DETAIL_PX, warpLoop);
    dye.tint(lctx, size, size, proj, wp, t, o.scheme, o.theme, { startTime: o.startTime, seconds: EXPORT_SECONDS });

    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(layer, 0, 0);

    await onFrame(ctx, i);

    // Yield now and then so the page stays responsive and progress can show.
    if (i % 4 === 3) {
      o.onProgress((i + 1) / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}

/** Render one loop to a looping GIF and return its bytes. */
export async function exportGIF(o: ExportOptions): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = GIFEncoder();
  let palette: number[][] | null = null;
  await renderLoop(o, GIF_FPS, (ctx) => {
    const { data } = ctx.getImageData(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    // One palette from the first frame for every frame keeps colors from
    // flickering. Plain ink is two colors plus antialiasing; a color scheme
    // needs the full 256, and its first frame already shows the whole ramp.
    palette ??= quantize(data, o.scheme.ramp ? 256 : 32);
    encoder.writeFrame(applyPalette(data, palette), EXPORT_SIZE, EXPORT_SIZE, {
      palette,
      delay: Math.round(1000 / GIF_FPS),
    });
  });
  encoder.finish();
  return encoder.bytes();
}

/** Render one loop to an H.264 MP4 (what Instagram takes) and return its bytes. */
export async function exportMP4(o: ExportOptions): Promise<ArrayBuffer> {
  if (!(await canEncodeVideo("avc", { width: EXPORT_SIZE, height: EXPORT_SIZE }))) {
    throw new Error("this browser can't encode H.264 video");
  }
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target: new BufferTarget(),
  });
  let source: CanvasSource | null = null;
  await renderLoop(o, MP4_FPS, async (ctx, i) => {
    if (!source) {
      source = new CanvasSource(ctx.canvas, { codec: "avc", bitrate: QUALITY_HIGH });
      output.addVideoTrack(source, { frameRate: MP4_FPS });
      await output.start();
    }
    await source.add(i / MP4_FPS, 1 / MP4_FPS);
  });
  await output.finalize();
  const buffer = output.target.buffer;
  if (!buffer) throw new Error("mp4 encoding produced no data");
  return buffer;
}
