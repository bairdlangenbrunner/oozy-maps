// Local type shims — neither package ships types and no @types package exists.
// Only the factories this app actually uses are declared.

declare module "d3-geo-projection" {
  import type { GeoProjection } from "d3-geo";
  export function geoMollweide(): GeoProjection;
  export function geoHammer(): GeoProjection;
  export function geoSinusoidal(): GeoProjection;
  export function geoEckert4(): GeoProjection;
  export function geoBoggs(): GeoProjection;
  export function geoEckert6(): GeoProjection;
  export function geoRobinson(): GeoProjection;
  export function geoWinkel3(): GeoProjection;
  export function geoAitoff(): GeoProjection;
  export function geoKavrayskiy7(): GeoProjection;
  export function geoPatterson(): GeoProjection;
  export function geoVanDerGrinten(): GeoProjection;
  export function geoBaker(): GeoProjection;
  export function geoLagrange(): GeoProjection;
  export function geoAugust(): GeoProjection;
  export function geoArmadillo(): GeoProjection;
  export function geoCollignon(): GeoProjection;
  export function geoEisenlohr(): GeoProjection;
  export function geoGingery(): GeoProjection;
  export function geoPeirceQuincuncial(): GeoProjection;
  export function geoBerghaus(): GeoProjection;
  export function geoLoximuthal(): GeoProjection;
  export function geoPolyconic(): GeoProjection;
  export function geoBottomley(): GeoProjection;
}

declare module "d3-geo-polygon" {
  import type { GeoProjection } from "d3-geo";
  export function geoInterruptedHomolosine(): GeoProjection;
}

declare module "gifenc" {
  type Palette = number[][];
  type Format = "rgb565" | "rgb444" | "rgba4444";
  export function quantize(rgba: Uint8ClampedArray | Uint8Array, maxColors: number, options?: { format?: Format }): Palette;
  export function applyPalette(rgba: Uint8ClampedArray | Uint8Array, palette: Palette, format?: Format): Uint8Array;
  export function GIFEncoder(opts?: { auto?: boolean; initialCapacity?: number }): {
    writeFrame(index: Uint8Array, width: number, height: number, opts?: { palette?: Palette; delay?: number; repeat?: number; transparent?: boolean; dispose?: number }): void;
    finish(): void;
    bytes(): Uint8Array<ArrayBuffer>;
  };
}
