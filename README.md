# oozy maps

animated, noise-warped map projections. land and graticule lines wander and ooze under a seeded simplex-noise field, rendered on any of 26 d3 projections.

built with react + typescript + vite, d3-geo / d3-geo-projection / d3-geo-polygon, and simplex-noise.

## run

```bash
npm install
npm run dev      # dev server
npm run build    # type-check + production build
npm run lint
```

## how it works

- **wander**: fbm noise drives the projection's rotation, so the whole map drifts smoothly. "free drift" switches from position-driven to velocity-driven wandering. octaves too fast for the display to show are faded out, and a spring (the "smoothing" slider, in seconds) eases the rotation toward the noise target, so no slider combination makes the map jitter.
- **wave**: each graticule vertex is displaced by a 4d simplex field sampled on the unit sphere (seamless at ±180° and the poles). land polygons are warped in screen space — d3 does the spherical clipping on the original geometry, then each output point is inverted, displaced in geo space, and re-projected.
- **land data** is bundled from world-atlas: 110m resolution while warping (cheaper per frame), 50m otherwise.
- **urls are shareable**: projection, all params, and the noise seed round-trip through the query string, so a given link reproduces the exact same animation.
- **save gif** and **save mp4** render an 8-second seamless loop as a 1080×1080 square (instagram's size), redrawn from the vector shapes so lines stay sharp. the rotation wanders along a closed path and the wave warp blends back to its start, so the last frame leads straight into the first. the gif runs at 20 fps; the mp4 is H.264 at 30 fps, which instagram accepts (it doesn't take gifs). the live map keeps running while they render.
- **the map resizes per projection** so the header, sliders, and buttons always fit in the window; tall projections like orthographic draw narrower and centered.
