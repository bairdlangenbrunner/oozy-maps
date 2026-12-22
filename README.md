# oozy maps

animated, noise-warped map projections. land and graticule lines wander and ooze under seeded noise and waves, rendered on any of 58 d3 projections.

built with react + typescript + vite, d3-geo / d3-geo-projection / d3-geo-polygon, and simplex-noise.

## run

```bash
npm install
npm run dev      # dev server
npm run build    # type-check + production build
npm run lint
```

live at [oozy-maps.bairdlangenbrunner.com](https://oozy-maps.bairdlangenbrunner.com/). to deploy, upload the contents of `dist/` after `npm run build` (it needs https for the mp4 export).

## how it works

- **wander**: fbm noise drives the projection's rotation, so the whole map drifts smoothly. "free drift" switches from position-driven to velocity-driven wandering. octaves too fast for the display to show are faded out, and a spring eases the rotation toward the noise target. the "jitter" slider sets how rough or smooth the wander is.
- **wave**: a handful of slow sine waves, sampled on the unit sphere (seamless at ±180° and the poles), push the coastlines and graticule around on the globe before d3 projects them, so nothing tears at the edge of the map.
- **land data** is bundled from world-atlas at 50m resolution. each frame draws only the detail that would show at the current size. a smaller 110m file fills in while the 50m one loads.
- **urls are shareable**: projection, all params, and the noise seed round-trip through the query string, so a given link reproduces the exact same animation.
- **save gif** and **save mp4** render an 8-second seamless loop as a 1080×1080 square (instagram's size), redrawn from the vector shapes so lines stay sharp. the rotation wanders along a closed path and the wave warp blends back to its start, so the last frame leads straight into the first. the gif runs at 20 fps; the mp4 is H.264 at 30 fps, which instagram accepts (it doesn't take gifs). the live map keeps running while they render.
- **the map resizes per projection** so the header, sliders, and buttons always fit in the window; tall projections like orthographic draw narrower and centered.
