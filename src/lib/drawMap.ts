import * as d3 from "d3-geo";
import { frameOutline } from "../data/projections";
import { graticuleFor, warpedLandCanvas } from "./wavyGraticule";
import { WAVE_SPEED, type WarpLoop } from "./noise";
import type { MapParams, ProjectionDef } from "../types";

export interface MapFeatures {
  low: GeoJSON.Feature[] | null;
  high: GeoJSON.Feature[] | null;
}

/**
 * Draw one frame of the map (land, graticule, outline) in a single color onto
 * a canvas whose projection is already fitted and rotated. Shared by the live
 * map and the exports so both draw exactly the same thing. Color schemes tint
 * the result afterwards (see TieDye in colorSchemes.ts).
 */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  proj: d3.GeoProjection,
  def: ProjectionDef,
  p: MapParams,
  world: MapFeatures,
  time: number,
  ink: string,
  lineWidth: number,
  warpLoop?: WarpLoop
): void {
  const path = d3.geoPath(proj, ctx);
  const fitObject = frameOutline(def, proj);
  const warping = p.waveAmplitude > 0;
  // 110m while warping (every vertex is re-projected each frame), 50m otherwise.
  const features = warping ? (world.low ?? world.high) : (world.high ?? world.low);

  // Land and graticule are clipped to the outline, so warped points can't
  // poke into lobe gaps or past the projection's edge.
  ctx.save();
  ctx.beginPath();
  path(fitObject);
  ctx.clip();

  ctx.fillStyle = ink;
  if (features) {
    if (warping) {
      warpedLandCanvas(features, p.waveAmplitude, p.waveFrequency, time * WAVE_SPEED, proj, ctx, warpLoop);
    } else {
      for (const feat of features) {
        ctx.beginPath();
        path(feat);
        ctx.fill();
      }
    }
  }

  ctx.strokeStyle = ink;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  const graticule = graticuleFor(p, def, proj, time, warpLoop);
  if (graticule) {
    ctx.beginPath();
    path(graticule);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = ink;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  path(fitObject);
  ctx.stroke();
}
