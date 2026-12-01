import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import * as topojson from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import MapView, { type MapViewHandle, type WorldData } from "./components/MapView";
import ProjectionPicker from "./components/ProjectionPicker";
import SliderPanel from "./components/SliderPanel";
import ColorSchemePicker from "./components/ColorSchemePicker";
import { DEFAULT_SCHEME, getScheme, type ColorSchemeName } from "./lib/colorSchemes";
import Controls from "./components/Controls";
import { allProjections, defaultProjectionName, fitMapWidth } from "./data/projections";
import { DriftState, setNoiseSeed } from "./lib/noise";
import type { ExportKind } from "./lib/squareExport";
import type { MapParams, NumericParamKey, Theme } from "./types";
import "./App.css";

// Land data is bundled from the world-atlas npm package (no runtime CDN
// dependency). 110m is used while warping, 50m otherwise — see MapView.
import land110Url from "world-atlas/land-110m.json?url";
import land50Url from "world-atlas/land-50m.json?url";

const defaultParams: MapParams = {
  // Wander defaults match the bairdlangenbrunner.com homepage map, which
  // copies this rotation code into its lib/wander.ts. Change both together.
  wanderSpeed: 1.5,
  wanderAmount: 125,
  noiseFrequency: 1.0,
  noiseOctaves: 1,
  noiseLacunarity: 2.0,
  noisePersistence: 0.5,
  lonLatRatio: 1.5,
  rotationSmoothing: 0.3,
  graticuleStep: 15,
  lineWidth: 1.25,
  waveAmplitude: 0,
  waveFrequency: 3.0,
  waveSpeed: 0.3,
  showGraticule: true,
};


const numericKeys = (Object.keys(defaultParams) as (keyof MapParams)[]).filter(
  (k) => typeof defaultParams[k] === "number"
) as NumericParamKey[];

// ── URL state ───────────────────────────────────────────────────────────────
// Params, projection, seed, and drift mode round-trip through the query
// string so any configuration is shareable as a link.

interface URLState {
  params: MapParams;
  projection: string;
  seed: number;
  freeDrift: boolean;
  colors: ColorSchemeName;
}

function readStateFromURL(): URLState {
  const q = new URLSearchParams(window.location.search);
  const params = { ...defaultParams };
  for (const k of numericKeys) {
    const v = q.get(k);
    if (v !== null) {
      const n = parseFloat(v);
      if (Number.isFinite(n)) params[k] = n;
    }
  }
  const g = q.get("showGraticule");
  if (g !== null) params.showGraticule = g !== "0";

  const proj = q.get("proj");
  const projection =
    proj && allProjections.some((p) => p.name === proj)
      ? proj
      : defaultProjectionName;

  const seedParam = q.get("seed");
  const parsedSeed = seedParam === null ? NaN : parseInt(seedParam, 10);
  const seed = Number.isFinite(parsedSeed)
    ? parsedSeed
    : Math.floor(Math.random() * 1e9);

  const colors = getScheme(q.get("colors") ?? "")?.name ?? DEFAULT_SCHEME;

  return { params, projection, seed, freeDrift: q.get("drift") === "1", colors };
}

function writeStateToURL(state: URLState): void {
  const q = new URLSearchParams();
  if (state.projection !== defaultProjectionName) q.set("proj", state.projection);
  for (const k of numericKeys) {
    if (state.params[k] !== defaultParams[k]) q.set(k, String(state.params[k]));
  }
  if (!state.params.showGraticule) q.set("showGraticule", "0");
  if (state.freeDrift) q.set("drift", "1");
  if (state.colors !== DEFAULT_SCHEME) q.set("colors", state.colors);
  q.set("seed", String(state.seed));
  window.history.replaceState(null, "", `?${q.toString()}`);
}

// ── Land data ───────────────────────────────────────────────────────────────

type LandTopology = Topology<{ land: GeometryCollection }>;

// Split into individual Polygon features so each fills as its own path —
// prevents fill artifacts on interrupted projections
function splitLandPolygons(topo: LandTopology): GeoJSON.Feature[] {
  const land = topojson.feature(topo, topo.objects.land);
  const polys: GeoJSON.Feature[] = [];
  const extract = (geom: GeoJSON.Geometry) => {
    if (geom.type === "Polygon") {
      polys.push({ type: "Feature", properties: {}, geometry: geom });
    } else if (geom.type === "MultiPolygon") {
      for (const coords of geom.coordinates) {
        polys.push({
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: coords },
        });
      }
    }
  };
  for (const f of land.features) extract(f.geometry);
  return polys;
}

export default function App() {
  const [initial] = useState(readStateFromURL);
  const [projectionName, setProjectionName] = useState(initial.projection);
  const [params, setParams] = useState<MapParams>(initial.params);
  const [seed, setSeed] = useState(initial.seed);
  const [paused, setPaused] = useState(false);
  const [freeDrift, setFreeDrift] = useState(initial.freeDrift);
  const [theme, setTheme] = useState<Theme>("light");
  const [colors, setColors] = useState<ColorSchemeName>(initial.colors);
  const [drift] = useState(() => new DriftState());
  // The export being rendered and how far along it is, or null when idle.
  const [exporting, setExporting] = useState<{ kind: ExportKind; progress: number } | null>(null);
  const mapRef = useRef<MapViewHandle>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    setNoiseSeed(seed);
  }, [seed]);

  // Keep the URL in sync (debounced — sliders fire rapidly while dragging)
  useEffect(() => {
    const id = setTimeout(
      () => writeStateToURL({ params, projection: projectionName, seed, freeDrift, colors }),
      200
    );
    return () => clearTimeout(id);
  }, [params, projectionName, seed, freeDrift, colors]);

  const [containerWidth, setContainerWidth] = useState(800);
  const [availableHeight, setAvailableHeight] = useState(Infinity);
  const [world, setWorld] = useState<WorldData>({ low: null, high: null });
  const appRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const belowRef = useRef<HTMLDivElement>(null);

  const projDef =
    allProjections.find((p) => p.name === projectionName) ?? allProjections[0];

  // Shrink tall projections so the whole page (header, map, sliders,
  // buttons) fits in the window without scrolling.
  const canvasWidth = useMemo(
    () => fitMapWidth(projDef, containerWidth, availableHeight),
    [projDef, containerWidth, availableHeight]
  );

  useEffect(() => {
    let cancelled = false;
    const load = (url: string, key: keyof WorldData) =>
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`http ${r.status}`);
          return r.json();
        })
        .then((topo: LandTopology) => {
          const polys = splitLandPolygons(topo);
          if (!cancelled) setWorld((prev) => ({ ...prev, [key]: polys }));
        })
        .catch((err) => console.error(`failed to load land data (${key}):`, err));
    load(land110Url, "low");
    load(land50Url, "high");
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const app = appRef.current;
    const header = headerRef.current;
    const below = belowRef.current;
    if (!container || !app || !header || !below) return;
    const measure = () => {
      setContainerWidth(container.clientWidth);
      // Everything on the page except the map itself: header to the bottom
      // of the controls, plus the app's own padding. The map's height is
      // subtracted out, so shrinking the map doesn't change this number.
      const cs = getComputedStyle(app);
      const padding = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const other =
        below.getBoundingClientRect().bottom -
        header.getBoundingClientRect().top -
        container.getBoundingClientRect().height +
        padding;
      setAvailableHeight(window.innerHeight - other);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [container, header, below]) observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const handleParamChange = useCallback(
    (key: NumericParamKey, value: number) => {
      setParams((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const handleReset = useCallback(() => {
    setParams(defaultParams);
    setProjectionName(defaultProjectionName);
    setPaused(false);
    setFreeDrift(false);
    drift.reset();
  }, [drift]);

  const handleRandomize = useCallback(() => {
    setSeed(Math.floor(Math.random() * 1e9));
    setParams((prev) => ({
      ...prev,
      wanderSpeed: +(Math.random() * 2).toFixed(2),
      wanderAmount: Math.round(5 + Math.random() * 175),
      noiseFrequency: +(0.1 + Math.random() * 4.9).toFixed(1),
      noiseOctaves: Math.ceil(Math.random() * 6),
      noiseLacunarity: +(1 + Math.random() * 3).toFixed(1),
      noisePersistence: +(0.1 + Math.random() * 0.8).toFixed(2),
      lonLatRatio: +(0.2 + Math.random() * 4.8).toFixed(1),
      waveAmplitude: +(Math.random() * 8).toFixed(1),
      waveFrequency: +(0.5 + Math.random() * 9.5).toFixed(1),
      waveSpeed: +(Math.random() * 1.0).toFixed(2),
    }));
  }, []);

  return (
    <div className="app" ref={appRef}>
      <div className="header" ref={headerRef}>
        <h1 className="title">oozy maps</h1>
        <ProjectionPicker value={projectionName} onChange={setProjectionName} />
      </div>
      <div className="canvas-container" ref={containerRef}>
        <MapView
          ref={mapRef}
          projectionDef={projDef}
          params={params}
          paused={paused}
          freeDrift={freeDrift}
          canvasWidth={canvasWidth}
          world={world}
          theme={theme}
          scheme={getScheme(colors)!}
          drift={drift}
        />
      </div>
      <div ref={belowRef}>
        <SliderPanel
          params={params}
          onChange={handleParamChange}
          onToggleBool={(key) =>
            setParams((prev) => ({ ...prev, [key]: !prev[key] }))
          }
          freeDrift={freeDrift}
          onToggleFreeDrift={() => {
            setFreeDrift((f) => {
              if (f) drift.reset();
              return !f;
            });
          }}
        />
        <ColorSchemePicker value={colors} theme={theme} onChange={setColors} />
        <Controls
          paused={paused}
          onTogglePause={() => setPaused((p) => !p)}
          onReset={handleReset}
          onRandomize={handleRandomize}
          exporting={exporting}
          onSave={(kind) => {
            if (!mapRef.current || exporting) return;
            setExporting({ kind, progress: 0 });
            mapRef.current
              .exportLoop(kind, (progress) => setExporting({ kind, progress }))
              .catch((err) => {
                console.error(`${kind} export failed:`, err);
                alert(`couldn't save the ${kind}: ${err instanceof Error ? err.message : err}`);
              })
              .finally(() => setExporting(null));
          }}
        />
      </div>
      <button
        className="theme-toggle"
        onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        aria-label={theme === "light" ? "switch to dark mode" : "switch to light mode"}
      >
        {theme === "light" ? "☾" : "☀"}
      </button>
    </div>
  );
}
