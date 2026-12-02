# CLAUDE.md — Oozy Maps

## What this is

A React + TypeScript + Vite app that renders **animated, noise-warped line-art maps**: land silhouettes and graticule lines on any of 58 D3 projections, with a simplex-noise field driving both a wandering projection rotation and a per-vertex "wave" warp of the geometry itself.

> Note: this project started from a different spec (per-pixel Perlin noise *textures* filling the projection, à la the bairdlangenbrunner.com homepage globe) and pivoted during development to the current line-art warping approach. If you find references to `NoiseCanvas`, color palettes, or inversion lookup tables, they belong to the abandoned design — the sections below describe what actually exists.

## Architecture

```
src/
├── App.tsx                  # state, URL (de)serialization, land loading, layout
├── components/
│   ├── MapView.tsx          # the map canvas, rAF loop, export handle
│   ├── ColorSchemePicker.tsx # "colors" row: a button that opens a popup of schemes with swatches (default, then "gradients", then "stripes"), like ProjectionPicker
│   ├── ProjectionPicker.tsx # button that opens a popup of projection buttons, grouped by category, each with an outline thumbnail (`outlineThumb`); the button shows the current one's too
│   ├── SliderPanel.tsx      # numeric param sliders with randomize locks + graticule/free-drift toggles
│   ├── Controls.tsx         # pause / reset / randomize / save gif / save mp4
│   └── HelpDialog.tsx       # "?" button and plain-language explainer of every control; update it when a control changes
├── data/
│   └── projections.ts       # 58 projections in 6 groups + getFitObject/makeGraticule helpers
├── lib/
│   ├── noise.ts             # seeded noise fields, displacement(), wander fbm, DriftState
│   ├── wavyGraticule.ts     # wavy graticule generator + screen-space land warping
│   ├── drawMap.ts           # one frame of land/graticule/outline in one ink, shared by live map and exports
│   ├── colorSchemes.ts      # color schemes and the TieDye tint
│   ├── useSwipeAway.ts      # touch swipe-to-dismiss for the popups and the phone slider sheet
│   └── squareExport.ts      # off-screen square loop renderer → gif or mp4
├── theme.ts                 # PALETTE: map ink and paper per theme
├── types.ts                 # MapParams, NumericParamKey, ProjectionDef, Theme
└── d3-projections.d.ts      # local type shims for d3-geo-projection / d3-geo-polygon / gifenc
```

## Key implementation facts

- **Rendering is one transparent `<canvas>`** (DPR-scaled): `drawMap` draws land, graticule and outline in the theme's ink, driven from one `requestAnimationFrame` loop in `MapView`. The loop reads latest props from a ref that is synced in an effect (never during render — the react-hooks/refs lint rule is enforced). When paused, frames are skipped unless a dirty flag was set by a prop change.
- **Land warping trick** (`wavyGraticule.ts`): D3 handles all spherical geometry (clipping, winding, antimeridian cuts, resampling) on the *original* polygons; a custom `GeoContext` then displaces each emitted screen-space point (invert → `warpPoint` → re-project), with a screen-distance clamp so points can't jump across lobe gaps or projection boundaries. Before that clamp, a point the wave pushes across the ±180° seam of the rotated frame is pinned to its own side, so land slides along the map's edge instead of leaving inward spikes; points on the edge itself pick whichever side of the seam projects back to them. Canvas nonzero winding keeps self-intersecting warped paths filling solidly.
- **The wave field is fixed to the screen, not the globe** (`warpPoint` in `noise.ts`): each point is turned into the projection's rotated frame with `d3.geoRotation(proj.rotate())`, displaced there, and turned back, so the globe spins through the waves and land reshapes as it moves. Land, the wavy graticule, and the color field's step back (`sign` -1) all go through `warpPoint`; don't call `displacement` directly for the wave warp.
- **Waves are scaled to what the projection shows** (`warpZoom`/`scaleWaves` in `data/projections.ts`): projections that show only part of the globe (orthographic ×1.41, gnomonic ×2, stereographic and conics barely) get wave frequency multiplied and amplitude divided by the square root of the share of the globe they leave out, so their waves look the same size on screen as a world map's. `MapView` and `squareExport` pass `scaleWaves(p, def)` to both `drawMap` and `TieDye.tint`; the sliders and URL keep the unscaled values.
- **Noise is seeded** (`alea` PRNG): `setNoiseSeed(seed)` recreates all fields; the seed lives in app state and the URL, so shared links reproduce exactly. Displacement is sampled in 3D cartesian on the unit sphere (seamless at ±180°/poles) with time as the 4th dimension.
- **Rotation is smoothed in two stages** (`noise.ts`): `fbm1D` fades out octaves that move faster than about 1.5 to 3 noise units per second (they alias at 60fps and read as jitter), then `RotationSpring`, a critically damped spring stepped with the exact solution, eases the applied rotation toward the noise target. One `jitter` slider (0 to 1) stands for the noise octaves, lacunarity, persistence, and the spring's time constant through `wanderShape` in `noise.ts`; noise frequency is fixed at 1 (it only multiplied wander speed) and wave speed is the constant `WAVE_SPEED`. The default jitter reproduces the old defaults exactly (one octave, 0.3 s). The wander defaults in `App.tsx` match the bairdlangenbrunner.com homepage map, whose `lib/wander.ts` copies this rotation code; change both together. `MapView` calls `step` on frames where time advanced and `hold` when paused; frame dt is capped at 0.1s.
- **Map sizing**: `App` measures the window height left after the header, sliders, and controls, and `fitMapWidth` (`data/projections.ts`) picks the widest map whose height fits it, so no projection pushes the controls off screen. `mapHeight` is the one height-for-width calculation; `MapView` uses it too. The header has the title on the left and the ? and theme buttons on the right, on every screen size. Below the map come the sliders (on phones, the "ooze controls" button that opens them), then the projection, colors, and actions rows, which share one label column. At 640px and below, each control row's label sits on its own line with its buttons wrapping in a flex box below it, and the sliders move into a fixed bottom sheet (`.settings-sheet` in `App.css`, opened by the phone-only "ooze controls" button), so they don't count against the map's height there.
- **Conic outlines are fixed to the screen** (`frameOutline` in `data/projections.ts`): the bounded conic band is turned back by the projection's rotation each frame, so the fan shape stays put while the globe wanders. Left on the globe, it tilts and the outline swings off the canvas. `drawMap` clips and strokes with it; fitting still uses `getFitObject` at rotation 0.
- **Color schemes** (`lib/colorSchemes.ts`, URL param `colors`): "default" is the plain ink. The others tint everything already drawn with `source-in` from a tie-dye field that lives on the globe, not the screen. For each point of a coarse grid, `TieDye` inverts the projection, steps back through the land's wave warp (`warpPoint` with sign -1), adds its own slower, wider "slosh" warp (also `displacement`), and samples a pattern on the unit sphere: a gradient along a tilted axis bent by `dyeNoise4D`, whose contours are the stripes. So colors turn with the rotation and bend with the waves. Grid points that don't project back to themselves are off the map and get filled from their neighbors; the grid is then scaled up to the tint image with Catmull-Rom cubic interpolation (bilinear kinks band edges at every grid cell), and every pixel gets the ramp averaged over the stretch of stripes it covers, which smooths hard band edges and blends stripes thinner than a pixel. Grid cells where the field jumps between neighbors (`STEEP`, mostly the squeezed outer rim of the conics) are worked out point by point at the tint image's resolution instead of interpolated; without that the rim's stripes alias into beads. The lookup table is one full trip through the stripes, so a non-wrapping ramp is stored there and back. A ramp blends smoothly, mirrored or wrapping with `cyclic` (psychedelic wraps through a five-color tie-dye palette). The `bands` option, flat stripes with thin seams, is what puts a scheme under "stripes" in the picker (neapolitan, cmyk, rgb, gop, agate, topo). Exports pass a `DyeLoop` so both warps loop with the export.
- **GIF/MP4 export** (`lib/squareExport.ts`): one renderer draws an 8-second seamless loop off screen into a 1080×1080 square (Instagram size), redrawing the vectors per frame with line width scaled to match the screen, and draws each frame on a transparent layer, tints it, lays it over the paper color, and feeds either `gifenc` (20 fps, one palette from the first frame so colors don't flicker: 32 colors for plain ink, 256 with a color scheme) or `mediabunny` over WebCodecs (H.264 MP4, 30 fps). Looping: rotation uses `getLoopWanderRotation` (a circle through the noise field of the same path length), the warp uses a `WarpLoop` blend in `displacement`, and a clone of the live `RotationSpring` is warmed up for one lap first so the seam has no hitch. Exports always use the wander, even in free drift, which can't close a loop. The live map is untouched.
- **URL state**: all non-default params, projection, drift mode, and seed round-trip through the query string (`readStateFromURL`/`writeStateToURL` in App.tsx, debounced `replaceState`).
- **Land data** is bundled from the `world-atlas` npm package via Vite `?url` imports — no runtime CDN. Two resolutions: 110m while `waveAmplitude > 0` (warping inverts every vertex every frame), 50m otherwise. Land is split into individual Polygon features at load; per-feature fills prevent artifacts on interrupted projections.
- **Conic projections** (`conic: true` in `ProjectionDef`) can't fit the full sphere: they fit/outline a bounded graticule (`CONIC_EXTENT`, [-80°, 84°]) and get an explicit padded `clipExtent`. Always go through `getFitObject`/`makeGraticule` in `data/projections.ts` rather than hand-building these.
- **Types**: `d3-geo-projection` and `d3-geo-polygon` ship no types and have no `@types` packages — factories used are declared in `src/d3-projections.d.ts`. Add new projections there too. `NumericParamKey` (types.ts) keeps slider code from touching boolean params.

## Commands

```bash
npm run dev
npm run build    # tsc -b && vite build — must stay green
npm run lint     # eslint — must stay clean
```

## Style rules

- Lowercase for all UI text (no capitalization, even at start of labels).
- Light/dark theme via `data-theme` on `<html>`; colors are CSS variables in `index.css`. The map's ink and paper (live canvas and exports) come from `PALETTE` in `src/theme.ts`; keep it in step with `--bg`/`--fg`. The palette is warm off-white and near-black on purpose (no pure white or black, text about 12:1, dim labels at least 4.5:1); recheck contrast if you change it.
- Fonts: DM Mono (body), Sniglet ExtraBold (title), loaded in `index.css`.

## Deployment

No GitHub Pages / hosting config yet. `vite.config.ts` has no `base` set — add one if deploying under a subpath.
