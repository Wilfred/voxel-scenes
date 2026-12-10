import { drum, voxelBlocks } from "./building";
import { assetColours as a, palette as p } from "./palette";
import type { Box } from "./voxels";

// A whitewashed tower mill about ten metres to the cap, with a timber
// reefing stage round its middle and four sails at rest in a cross. It faces
// +z, with the door and the sails on that side.
export function windmill(box: Box) {
  const block = voxelBlocks(box);
  block(-5, -4, -5, 10, 4, 10, p.ground.stone);
  drum(block, 0, 7, 4, p.cottage.plaster);
  drum(block, 7, 6, 3.5, p.cottage.plaster);
  drum(block, 13, 5, 3, p.cottage.plaster);
  // The stage the miller walks round to set the sails.
  drum(block, 7, 0.5, 5, p.wood, 2);
  block(-1, 0, 3.5, 2, 4, 0.5, p.wood);
  block(-1.5, 4, 3.5, 3, 0.5, 0.75, p.ground.stone);
  block(-0.5, 10, 3, 1, 2, 0.5, p.cottage.glass);
  // A boat-shaped cap of tile.
  block(-3.5, 18, -3, 7, 1, 6, p.cottage.tile);
  block(-2.5, 19, -3.5, 5, 1, 7, p.cottage.tile);
  block(-1.5, 20, -3, 3, 1, 6, p.cottage.tile);
  // The windshaft carries the hub out in front of the cap. Each sail is a
  // timber stock with a canvas panel on its trailing side, edged in timber.
  const hub = 19;
  block(-1, hub - 1, 3, 2, 2, 2, p.wood);
  for (const [dx, dy] of [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ]) {
    const [sx, sy] = [-dy, dx];
    for (let i = 1; i <= 11; i++) {
      const [x, y] = [dx * i, dy * i];
      block(x - 0.5, hub - 0.5 + y, 5, 1, 1, 0.5, p.wood);
      if (i < 3) continue;
      block(x + sx - 0.5, hub - 0.5 + y + sy, 5, 1, 1, 0.5, a.cloth.canvas);
      block(x + 2 * sx - 0.5, hub - 0.5 + y + 2 * sy, 5, 1, 1, 0.5, i === 3 || i === 11 ? p.wood : a.cloth.canvas);
      block(x + 3 * sx - 0.5, hub - 0.5 + y + 3 * sy, 5, 1, 1, 0.5, p.wood);
    }
  }
}
