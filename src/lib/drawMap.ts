import * as d3 from "d3-geo";
import { getFitObject, makeGraticule } from "../data/projections";
import { landClip, starFaces } from "./faces";
import type { WarpLoop } from "./noise";
import { ShapeSet, StretchMap } from "./shapes";
import { inViewFrame, Turn, waveFlow } from "./warp";
import type { MapParams, ProjectionDef } from "../types";

/** Land at two resolutions; 110m only fills in until the larger 50m file has loaded. */
export interface MapFeatures {
  low: GeoJSON.Feature[] | null;
  high: GeoJSON.Feature[] | null;
}

/**
 * Draws frames of one map (land, graticule, outline) in a single color onto a
 * canvas whose projection is already fitted and rotated. Shared by the live
 * map and the exports so both draw exactly the same thing. Color schemes tint
 * the result afterwards (see TieDye in colorSchemes.ts). An instance keeps
 * what can be reused between frames, so give each animation its own.
 */
export class MapDrawer {
  private outline: { proj: d3.GeoProjection; key: string; path: Path2D; stretch: StretchMap; clip: ReturnType<typeof landClip> } | null = null;
  private land: { source: GeoJSON.Feature[]; shapes: ShapeSet } | null = null;
  private grid: { step: number; shapes: ShapeSet } | null = null;

  /** `detail` is the smallest coastline wiggle worth drawing, in the projection's pixels. */
  draw(
    ctx: CanvasRenderingContext2D,
    proj: d3.GeoProjection,
    def: ProjectionDef,
    p: MapParams,
    world: MapFeatures,
    time: number,
    ink: string,
    lineWidth: number,
    detail: number,
    loop?: WarpLoop
  ): void {
    const path = d3.geoPath(proj, ctx);
    const { path: outline, stretch, clip } = this.fitted(def, proj);
    const land = this.landShapes(world);
    const grid = p.showGraticule ? this.gridShapes(p.graticuleStep) : null;
    const turn = new Turn(proj.rotate());
    const flow = waveFlow(p, time, loop);

    // Polygons are filled one at a time: filled together, their edges cancel
    // out along the cuts of the interrupted projections.
    const fill = (shape: d3.GeoPermissibleObjects) => {
      ctx.beginPath();
      path(shape);
      ctx.fill();
    };
    const stroke = (shape: d3.GeoPermissibleObjects) => {
      ctx.beginPath();
      path(shape);
      ctx.stroke();
    };

    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";

    ctx.save();
    ctx.clip(outline);
    // The waves move the shapes on the globe, before d3 projects them and cuts
    // them at the map's edge. Moving points after the cut leaves spikes and
    // gaps along the edge.
    inViewFrame(proj, () => land?.eachPolygon(turn, flow, p.waveFrequency, stretch, detail, fill), clip);
    if (grid) inViewFrame(proj, () => stroke(grid.lines(turn, flow, p.waveFrequency, stretch, detail)));
    ctx.restore();

    ctx.stroke(outline);
  }

  /** The outline and the local stretch never turn with the globe, so they are worked out once per size. */
  private fitted(def: ProjectionDef, proj: d3.GeoProjection) {
    const key = `${proj.scale()},${proj.translate()}`;
    if (this.outline?.proj !== proj || this.outline.key !== key) {
      this.outline = inViewFrame(proj, () => ({
        proj,
        key,
        path: new Path2D(d3.geoPath(proj)(getFitObject(def)) ?? ""),
        stretch: new StretchMap(proj),
        clip: landClip(proj, def.star ? starFaces(def.star) : undefined),
      }));
    }
    return this.outline;
  }

  private landShapes(world: MapFeatures): ShapeSet | null {
    const source = world.high ?? world.low;
    if (!source) return null;
    if (this.land?.source !== source) {
      const polygons = source.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : []));
      this.land = { source, shapes: new ShapeSet(polygons, true) };
    }
    return this.land.shapes;
  }

  private gridShapes(step: number): ShapeSet {
    if (this.grid?.step !== step) this.grid = { step, shapes: new ShapeSet([makeGraticule(step).coordinates], false) };
    return this.grid.shapes;
  }
}
