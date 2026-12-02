import {
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useImperativeHandle,
  type Ref,
} from "react";
import * as d3 from "d3-geo";
import { getWanderRotation, RotationSpring, wanderShape, type DriftState } from "../lib/noise";
import { exportGIF, exportMP4, type ExportKind } from "../lib/squareExport";
import { drawMap, type MapFeatures } from "../lib/drawMap";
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

// Two land resolutions: 110m while the warp is active (every vertex costs an
// invert + 2 noise samples per frame), 50m otherwise.
export type WorldData = MapFeatures;

const MAX_FRAME_DT = 0.1;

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
  const initializedRef = useRef(false);
  const needsRedrawRef = useRef(true);
  const springRef = useRef<RotationSpring | null>(null);
  const dyeRef = useRef<TieDye | null>(null);

  // Latest props for the rAF loop, mirrored in an effect (never during render)
  const stateRef = useRef({ params, paused, freeDrift, theme, scheme, world, projectionDef });
  useEffect(() => {
    stateRef.current = { params, paused, freeDrift, theme, scheme, world, projectionDef };
    needsRedrawRef.current = true;
  });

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

    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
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

    projRef.current = proj;
    initializedRef.current = true;
    needsRedrawRef.current = true;
  }, [canvasWidth, getDimensions, projectionDef]);

  // Draw the whole map — called on animated frames and dirty redraws
  const draw = useCallback((time = 0) => {
    const canvas = canvasRef.current;
    const proj = projRef.current;
    if (!canvas || !proj) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { params: p, theme: th, scheme: sc, world: w, projectionDef: pDef } = stateRef.current;
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.width / dpr;
    const ch = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const wp = scaleWaves(p, pDef);
    drawMap(ctx, proj, pDef, wp, w, time, PALETTE[th].fg, p.lineWidth);
    if (sc.ramp) {
      // Rebuilt when hot reload swaps in a new TieDye class; the ref would otherwise keep the old one.
      if (!(dyeRef.current instanceof TieDye)) dyeRef.current = new TieDye();
      dyeRef.current.tint(ctx, cw, ch, proj, wp, time, sc, th);
    }
  }, []);

  // Init when projection or size changes
  useEffect(() => {
    initCanvas();
    draw();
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
