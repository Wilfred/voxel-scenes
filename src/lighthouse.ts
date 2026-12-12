import { drum, voxelBlocks } from "./building";
import { assetColours, palette as p } from "./palette";
import type { Box } from "./voxels";

// A small whitewashed cliff-top lighthouse about ten metres tall: an
// eight-metre tower tapering from four metres across to three, with a red
// band, a railed gallery, and a lantern whose lamp is drawn to `glow` so
// that it shines unlit behind dark glazing bars. The recessed door and the
// windows above it face +z.
export function lighthouse(box: Box, glow: Box) {
  const block = voxelBlocks(box);
  const { red: band, iron } = assetColours.mark;
  const { lamp } = assetColours.lights;
  const wall = p.cottage.limewash;
  block(-5, -4, -5, 10, 4, 10, p.ground.stone);
  drum(block, 0, 6, 4, wall, 1, [{ pattern: "..DD..", y: 0 }]);
  drum(block, 6, 4, 3.5, wall, 1, [{ pattern: "..W..", y: 1 }]);
  drum(block, 10, 2, 3.5, band);
  drum(block, 12, 4, 3, wall, 1, [{ pattern: ".WW.", y: 0.5 }]);
  // A stone hood over the door.
  block(-1.5, 4, 4, 3, 0.5, 0.5, p.ground.stone);
  // The gallery, with a slim rail on posts round its edge.
  drum(block, 16, 0.5, 4, iron);
  for (const [x, z] of [
    [-3.75, -3.75],
    [3.5, -3.75],
    [-3.75, 3.5],
    [3.5, 3.5],
    [-0.125, 3.5],
    [3.5, -0.125],
  ])
    block(x, 16.5, z, 0.25, 1, 0.25, iron);
  for (const [x, z, w, d] of [
    [-3.75, -3.75, 7.5, 0.25],
    [-3.75, 3.5, 7.5, 0.25],
    [-3.75, -3.75, 0.25, 7.5],
    [3.5, -3.75, 0.25, 7.5],
  ])
    block(x, 17.25, z, w, 0.25, d, iron);
  // The lantern: a lit drum two metres across behind glazing bars.
  drum(voxelBlocks(glow), 16.5, 3, 2, lamp, 0.5);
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
