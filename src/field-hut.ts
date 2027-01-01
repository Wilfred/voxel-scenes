import { Vector3 } from "three";
import { pitchedRoof, quarterBlocks, range, type Blocks } from "./building";
import { assetColours, palette } from "./palette";
import { quarterVoxel } from "./scale";
import type { Box } from "./voxels";

// A timber hut for an Antarctic field party, red by default and six metres by
// four, raised on stilts so that drifting snow blows underneath. Its door opens
// on a deck at +z. Returns the top of its flue, for smoke.
export function fieldHut(box: Box, wall: number = palette.red): Vector3 {
  const block = quarterBlocks(box);
  const { slate, wood } = palette;
  const { iron } = assetColours.mark;
  // Stilts stand under each corner and midway along the long sides.
  for (const x of [-6, -0.5, 5]) for (const z of [-4, 3, 5]) block(x, -2, z, 1, 3, 1, wood);
  const floor = 1;
  block(-6, floor, -4, 12, 1, 10, wood);
  // The walls are boarded, whatever their paint.
  function raise(...[x, y, z, w, h, d, c, t]: Parameters<Blocks>) {
    block(x, y + floor + 1, z, w, h, d, c, c === wall ? "boards" : t);
  }
  range(
    raise,
    [-6, 6],
    [-4, 4],
    5,
    [{ pattern: ".WW..DD..WW.", y: 1, broad: true }],
    [{ pattern: "..WW...", y: 1, height: 3 }],
    { wall, door: { height: 4, color: wood } },
  );
  pitchedRoof(raise, "gable", 7, 5, 5, 4, wall, slate);
  // Steps lead down from the deck.
  block(-1, 0, 6, 2, 1, 1, wood);
  raise(-4, 9, -0.5, 1, 2, 1, iron);
  return new Vector3(-3.5 * quarterVoxel, (floor + 12) * quarterVoxel, 0);
}

// An orange pyramid tent, three metres square and as tall, with a dark door at
// +z and snow banked round its skirts to hold it down.
export function pyramidTent(box: Box): void {
  const block = quarterBlocks(box);
  const { orange } = assetColours.mark;
  block(-4, 0, -4, 8, 1, 8, assetColours.snow);
  [6, 6, 4, 4, 2, 2].forEach((width, tier) => block(-width / 2, 1 + tier, -width / 2, width, 1, width, orange));
  block(-1, 1, 3, 2, 2, 0.5, palette.slate);
}

// A sledge four metres long, loaded with crates and a rolled tent.
export function sledge(box: Box): void {
  const block = quarterBlocks(box);
  const { wood, tan, red } = palette;
  for (const z of [-2, 1]) block(-4, 0, z, 8, 0.5, 1, wood);
  block(-4, 0.5, -2, 8, 0.5, 4, wood);
  block(-3, 1, -1.5, 3, 2, 3, tan);
  block(0.5, 1, -1.5, 2, 1.5, 3, red);
}
