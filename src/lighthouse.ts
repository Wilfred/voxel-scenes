import { drum, quarterBlocks } from "./building";
import { assetColours, palette as p } from "./palette";
import type { Box } from "./voxels";

// A small whitewashed cliff-top lighthouse about ten metres tall: an
// eight-metre tower tapering from four metres across to three, with a red
// band, a railed gallery, and a lantern whose lamp is drawn to `glow` so
// that it shines unlit behind dark glazing bars. The recessed door and the
// windows above it face +z.
export function lighthouse(box: Box, glow: Box): void {
  const block = quarterBlocks(box);
  const { red: band, iron } = assetColours.mark;
  const { lamp } = assetColours.lights;
  const wall = p.white;
  block(-5, -4, -5, 10, 4, 10, p.stone);
  drum(block, 0, 6, 4, wall, 1, [{ pattern: "..DD..", y: 0 }]);
  drum(block, 6, 4, 3.5, wall, 1, [{ pattern: "..W..", y: 1 }]);
  drum(block, 10, 2, 3.5, band);
  drum(block, 12, 4, 3, wall, 1, [{ pattern: ".WW.", y: 0.5 }]);
  // A stone hood over the door.
  block(-1.5, 4, 4, 3, 0.5, 0.5, p.stone);
  // A square gallery carries the four corner posts of the rail.
  block(-4, 16, -4, 8, 0.5, 8, iron);
  for (const x of [-4, 3.5]) {
    for (const z of [-4, 3.5]) block(x, 16.5, z, 0.5, 1, 0.5, iron);
    block(x, 17.5, -4, 0.5, 0.5, 8, iron);
    block(-3.5, 17.5, x, 7, 0.5, 0.5, iron);
  }
  // The lantern: a lit drum two metres across behind glazing bars.
  drum(quarterBlocks(glow), 16.5, 3, 2, lamp, 0.5);
  for (const [x, z] of [
    [-2, -2],
    [1.75, -2],
    [-2, 1.75],
    [1.75, 1.75],
    [-0.125, 1.75],
    [1.75, -0.125],
  ])
    block(x, 16.5, z, 0.25, 3, 0.25, iron);
  drum(block, 19.5, 1, 2.5, iron);
  drum(block, 20.5, 0.5, 1.5, iron, 0.5);
  block(-0.5, 21, -0.5, 1, 0.5, 1, iron);
}
