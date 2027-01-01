import { assetColours, palette } from "./palette";
import { lattice, type Box } from "./voxels";

const { dark, white } = assetColours.mark;

// An orca breathing at the surface, seven metres long and heading for +x, its
// back and tall fin above the water.
export function orca(box: Box): void {
  const cell = lattice(box, 1 / 8);
  cell(-13, -2, -2, -8, 1, 2, dark);
  cell(-8, -2, -4, 9, 2, 4, dark);
  cell(-5, 2, -3, 6, 3, 3, dark);
  cell(9, -2, -3, 13, 1, 3, dark);
  for (const side of [-1, 1]) cell(7, 0, side > 0 ? 3 : -4, 10, 1, side > 0 ? 4 : -3, white);
  // A pale saddle lies behind the fin.
  cell(-7, 2, -2, -5, 3, 2, palette.stone);
  cell(-3, 3, -0.5, 2, 6, 0.5, dark);
  cell(-3, 6, -0.5, 1, 8, 0.5, dark);
  cell(-3, 8, -0.5, -1, 10, 0.5, dark);
}
