import type { Theme } from "./types";

// Map ink and paper per theme. Warm off-white and near-black instead of pure
// white and black, which glare: body text sits near 12:1 contrast, well above
// the 7:1 accessibility target. Keep these in step with --bg and --fg in
// index.css, which color everything around the map.
export const PALETTE: Record<Theme, { bg: string; fg: string }> = {
  light: { bg: "#f5f3ef", fg: "#2d2b28" },
  dark: { bg: "#1c1b19", fg: "#dcd8d0" },
};
