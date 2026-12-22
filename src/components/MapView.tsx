import {
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useImperativeHandle,
  useSyncExternalStore,
  type Ref,
} from "react";
import * as d3 from "d3-geo";
import { getWanderRotation, RotationSpring, wanderShape, type DriftState } from "../lib/noise";
import { exportGIF, exportMP4, type ExportKind } from "../lib/squareExport";
import { MapDrawer, type MapFeatures } from "../lib/drawMap";
import { TieDye, type ColorScheme } from "../lib/colorSchemes";
import { getFitObject, mapHeight, scaleWaves } from "../data/projections";
import type { ProjectionDef, MapParams, Theme } from "../types";
import { PALETTE } from "../theme";

export interface MapViewHandle {
  /**
   * Render a seamless square loop of the animation as a GIF or MP4 and
   * download it. Runs off screen; the live map keeps going and is not affected.
   */
  exportLoop: (kind: ExportKind, onProgress: (fraction: number) => void) => Promise<void>;
}

export type WorldData = MapFeatures;

// The 50m land has about 60,000 points, far more than the live map can redraw
// 60 times a second, so coastline detail smaller than this many CSS pixels is
// taken out first.
const LAND_DETAIL_PX = 0.5;
// Bent coastlines take more work, and in motion this difference does not show.
const WAVY_LAND_DETAIL_PX = 0.75;

const MAX_FRAME_DT = 0.1;

function subscribePixelRatio(onChange: () => void): () => void {
  // The query only matches the current ratio, so it needs making again after each change.
  let query: MediaQueryList;
  const listen = () => {
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener("change", changed);
  };
  const changed = () => {
    query.removeEventListener("change", changed);
    listen();
    onChange();
  };
  listen();
  return () => query.removeEventListener("change", changed);
}

const usePixelRatio = () => useSyncExternalStore(subscribePixelRatio, () => window.devicePixelRatio || 1);

interface Props {
  projectionDef: ProjectionDef;
  params: MapParams;
  paused: boolean;
  freeDrift: boolean;
  canvasWidth: number;
  world: WorldData;
  theme: Theme;
  scheme: ColorScheme;
  drift: DriftState;
  ref?: Ref<MapViewHandle>;
}

export default function MapView({
  projectionDef,
  params,
  paused,
  freeDrift,
  canvasWidth,
  world,
  theme,
  scheme,
  drift,
  ref,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const projRef = useRef<d3.GeoProjection | null>(null);
  const rafRef = useRef<number>(0);
  const timeRef = useRef<number>(0);
  const lastFrameRef = useRef<number>(0);
  const sizeRef = useRef({ width: 1, height: 1 });
  const initializedRef = useRef(false);
  const needsRedrawRef = useRef(true);
  const springRef = useRef<RotationSpring | null>(null);
  const dyeRef = useRef<TieDye | null>(null);
  const drawerRef = useRef<MapDrawer | null>(null);

  // Latest props for the rAF loop, mirrored in an effect (never during render)
  const stateRef = useRef({ params, paused, freeDrift, theme, scheme, world, projectionDef });
  useEffect(() => {
    stateRef.current = { params, paused, freeDrift, theme, scheme, world, projectionDef };
    needsRedrawRef.current = true;
  });

  // Changes when the window moves to another display or the page is zoomed.
  const pixelRatio = usePixelRatio();

  // Natural height for this projection at a given width
  const getDimensions = useCallback(
    (w: number) => mapHeight(projectionDef, w),
    [projectionDef]
  );

  const displayH = useMemo(
    () => getDimensions(canvasWidth),
    [getDimensions, canvasWidth]
  );

  // Size the canvas and fit the projection once per projection/size change
  const initCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = canvasWidth;
    const h = getDimensions(w);

    canvas.width = Math.round(w * pixelRatio);
    canvas.height = Math.round(h * pixelRatio);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    // Set up projection (will be reused — only rotation changes per frame)
    const proj = projectionDef.fn();
    const fitObject = getFitObject(projectionDef);

    const margin = 4;
    proj.fitExtent(
      [
        [margin, margin],
        [w - margin, h - margin],
      ],
      fitObject
    );

    if (projectionDef.conic) {
      const pad = 50;
      proj.clipExtent([
        [margin - pad, margin - pad],
        [w - margin + pad, h - margin + pad],
      ]);
    }

    // Keep facing the same way, so a resize doesn't flash the starting view.
    if (projRef.current) proj.rotate(projRef.current.rotate());
    projRef.current = proj;
    sizeRef.current = { width: w, height: h };
    initializedRef.current = true;
    needsRedrawRef.current = true;
  }, [canvasWidth, getDimensions, pixelRatio, projectionDef]);

  // Draw the whole map — called on animated frames and dirty redraws
  const draw = useCallback((time: number) => {
    const canvas = canvasRef.current;
    const proj = projRef.current;
    if (!canvas || !proj) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { params: p, theme: th, scheme: sc, world: w, projectionDef: pDef } = stateRef.current;
    const { width: cw, height: ch } = sizeRef.current;
    ctx.setTransform(canvas.width / cw, 0, 0, canvas.height / ch, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const wp = scaleWaves(p, pDef);
    // Rebuilt when hot reload swaps in a new class; the ref would otherwise keep the old one.
    if (!(drawerRef.current instanceof MapDrawer)) drawerRef.current = new MapDrawer();
    drawerRef.current.draw(ctx, proj, pDef, wp, w, time, PALETTE[th].fg, p.lineWidth, p.waveAmplitude > 0 ? WAVY_LAND_DETAIL_PX : LAND_DETAIL_PX);
    if (sc.ramp) {
      if (!(dyeRef.current instanceof TieDye)) dyeRef.current = new TieDye();
      dyeRef.current.tint(ctx, cw, ch, proj, wp, time, sc, th);
    }
  }, []);

  // Init when projection or size changes
  useEffect(() => {
    initCanvas();
    draw(timeRef.current);
  }, [initCanvas, draw]);

  // Animation loop — advances time when playing; redraws only when time
  // advanced or something changed (params, theme, world data, pause toggle)
  useEffect(() => {
    if (!initializedRef.current) return;

    const animate = (timestamp: number) => {
      const s = stateRef.current;
      let advanced = false;
      let dt = 0;
      if (!s.paused) {
        // Capped so a hidden tab or a long frame can't skip the animation ahead.
        dt = lastFrameRef.current
          ? Math.min(Math.max((timestamp - lastFrameRef.current) / 1000, 0), MAX_FRAME_DT)
          : 0;
        if (dt > 0) {
          timeRef.current += dt;
          advanced = true;
        }
      }
      lastFrameRef.current = timestamp;

      const proj = projRef.current;
      if (proj && (advanced || needsRedrawRef.current)) {
        needsRedrawRef.current = false;
        const p = s.params;
        const t = timeRef.current;
        const w = wanderShape(p.jitter);
        const target = s.freeDrift
          ? drift.rotation(t, p.wanderSpeed, p.wanderAmount, w.frequency, w.octaves, w.lacunarity, w.persistence, p.lonLatRatio)
          : getWanderRotation(t, p.wanderSpeed, p.wanderAmount, w.frequency, w.octaves, w.lacunarity, w.persistence, p.lonLatRatio);

        // The noise only sets a target; a spring eases the rotation toward it.
        const spring = (springRef.current ??= new RotationSpring());
        const [lon, lat] = advanced
          ? spring.step(target, dt, w.smoothing)
          : spring.hold(target);

        proj.rotate([lon, lat, 0]);
        draw(t);
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, [draw, drift, projectionDef, canvasWidth]);

  useImperativeHandle(
    ref,
    () => ({
      exportLoop: async (kind, onProgress) => {
        const proj = projRef.current;
        if (!proj) return;
        const { params: p, theme: th, scheme: sc, world: w, projectionDef: pDef } = stateRef.current;
        const options = {
          projectionDef: pDef,
          params: p,
          world: w,
          fg: PALETTE[th].fg,
          bg: PALETTE[th].bg,
          theme: th,
          scheme: sc,
          startTime: timeRef.current,
          spring: (springRef.current ?? new RotationSpring()).clone(),
          liveScale: proj.scale(),
          onProgress,
        };
        const blob =
          kind === "gif"
            ? new Blob([await exportGIF(options)], { type: "image/gif" })
            : new Blob([await exportMP4(options)], { type: "video/mp4" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `oozy-map.${kind}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
    }),
    []
  );

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="animated map projection"
      style={{ display: "block", width: canvasWidth, height: displayH }}
    />
  );
}
