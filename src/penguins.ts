import { weightedSite, type Elevation } from "./sites";
import { palette } from "./palette";
import type { Box } from "./voxels";

// An emperor penguin standing upright, facing `heading` from +x, on
// eighth-metre cells. It is drawn about half as tall again as life, at
// 1.75 metres, so the black back, white front and golden ear patches read
// from the wallpaper camera.
export function addPenguin(box: Box, x: number, y: number, z: number, heading = 0) {
  const unit = 1 / 16;
  const cos = Math.cos(heading),
    sin = Math.sin(heading);
  const cell = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number) => {
    const cx = ((x0 + x1) / 2) * unit,
      cz = ((z0 + z1) / 2) * unit;
    box(
      x + cx * cos + cz * sin,
      y + ((y0 + y1) / 2) * unit,
      z + cz * cos - cx * sin,
      (x1 - x0) * unit,
      (y1 - y0) * unit,
      // Mirrored parts give their corners in either order across the body.
      Math.abs(z1 - z0) * unit,
      color,
      heading,
    );
  };
  const { back, front, bib, ear, bill } = palette.penguin;
  for (const side of [-1, 1]) cell(0, 0, side < 0 ? -2 : 1, 2, 1, side < 0 ? -1 : 2, back);
  // A pear-shaped body, broad at the base and narrowing to the shoulders.
  // The white front wraps round the forward half of each flank.
  cell(-3, 1, -3, 1, 7, 3, back);
  cell(1, 1, -3, 3, 7, 3, front);
  cell(-2, 7, -2.5, 1, 10, 2.5, back);
  cell(1, 7, -2.5, 3, 9, 2.5, front);
  cell(1, 9, -2, 3, 10, 2, bib);
  cell(-4, 1, -1, -3, 2, 1, back);
  for (const side of [-1, 1]) {
    // Flippers held a little out from the flanks, over the edge of the white.
    cell(-2, 3, side * 3, 1.5, 9, side * 3.5, back);
    // Golden ear patches that fade down the sides of the neck.
    cell(0, 10, side * 1.5, 1.5, 12, side * 2, ear);
    cell(0.5, 9, side * 2, 1.5, 10, side * 2.5, ear);
  }
  cell(-1.5, 10, -1.5, 2, 14, 1.5, back);
  cell(2, 12, -0.5, 4, 13, 0.5, back);
  cell(2, 11, -0.5, 3, 12, 0.5, bill);
}

// Penguins stand in a loose colony on level snow or ice by the water. The
// first bird is placed by `habitat`; the rest gather within a few metres of
// it, each with room for its silhouette, and face roughly the same way.
export function penguinColony(
  box: Box,
  area: { left: number; right: number; back: number; front: number },
  habitat: Elevation,
  standing: Elevation,
  random: () => number,
  count: number,
  // The colony's general facing, turned a little for each bird.
  facing: number,
) {
  const placed: { x: number; z: number }[] = [];
  const heading = facing + (random() - 0.5) * 1.2;
  for (let i = 0; i < count; i++) {
    const centre = placed[0];
    const reach = 2.5;
    const site = weightedSite(
      centre ? centre.x - reach : area.left,
      centre ? centre.x + reach : area.right,
      centre ? centre.z - reach : area.back,
      centre ? centre.z + reach : area.front,
      0.25,
      (x, z) => {
        if (placed.some(p => Math.hypot(x - p.x, z - p.z) < 0.7)) return 0;
        return habitat(x, z);
      },
      random,
    );
    if (!site) break;
    placed.push(site);
    addPenguin(box, site.x, standing(site.x, site.z), site.z, heading + (random() - 0.5) * 1.4);
  }
  return placed;
}
