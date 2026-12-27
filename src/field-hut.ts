import { Vector3 } from "three";
import { pitchedRoof, range, voxelBlocks } from "./building";
import { assetColours, palette } from "./palette";
import { voxel } from "./scale";
import type { Box } from "./voxels";

// A red timber hut for an Antarctic field party, six metres by four, raised
// on stilts so that drifting snow blows underneath. Its door opens on a deck
// at +z. Returns the top of its flue, for smoke.
export function fieldHut(box: Box) {
  const block = voxelBlocks(box);
  const { red, slate, wood } = palette;
  const { iron } = assetColours.mark;
  // Stilts stand under each corner and midway along the long sides.
  for (const x of [-6, -0.5, 5]) for (const z of [-4, 3, 5]) block(x, -2, z, 1, 3, 1, wood);
  const floor = 1;
  block(-6, floor, -4, 12, 1, 10, wood);
  const raise: typeof block = (x, y, z, w, h, d, c) => block(x, y + floor + 1, z, w, h, d, c);
  range(
    raise,
    [-6, 6],
    [-4, 4],
    5,
    [{ pattern: ".WW..DD..WW.", y: 1, broad: true }],
    [{ pattern: "..WW...", y: 1, height: 3 }],
    { wall: red, door: { height: 4, color: wood } },
  );
  pitchedRoof(raise, "gable", 7, 5, 5, 4, red, slate);
  // Steps lead down from the deck.
  block(-1, 0, 6, 2, 1, 1, wood);
  raise(-4, 9, -0.5, 1, 2, 1, iron);
  return new Vector3(-3.5 * voxel, (floor + 12) * voxel, 0);
}
