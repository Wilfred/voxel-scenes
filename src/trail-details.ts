import { constructionVoxel as timber } from "./scale";
import type { Field } from "./sites";
import { palette } from "./palette";
import type { Box } from "./voxels";

// Metre-long split logs, stacked in tiers across the two cells beside the
// cottage. Alternate logs show pale sawn ends, so the pile reads as logs.
export function firewood(box: Box, x: number, h: number, z: number) {
  for (const [tier, count] of [
    [0, 7],
    [1, 7],
    [2, 5],
  ]) {
    for (let i = 0; i < count; i++) {
      const logX = x + (i - (count - 1) / 2) * timber;
      const color = (i + tier) % 2 ? palette.sawnWood : palette.wood;
      box(logX, h + (tier + 0.5) * timber, z, timber, timber, 2 * timber, color);
    }
  }
}

// A post as thick as a fence post carrying a half-course signboard on its face.
export function waypost(box: Box, x: number, h: number, z: number, acrossBridge = false) {
  box(x, h + 3.5 * (timber / 2), z, timber, 7 * (timber / 2), timber, palette.wood);
  const face = timber / 4;
  box(
    acrossBridge ? x + face : x,
    h + 6 * (timber / 2),
    acrossBridge ? z : z + face,
    acrossBridge ? timber / 2 : 3 * timber,
    timber,
    acrossBridge ? 3 * timber : timber / 2,
    palette.wood,
  );
}

export function footbridge(box: Box, west: number, east: number, bridgeZ: number, elevation: Field) {
  // All timber faces sit on the quarter-unit grid, including the submerged
  // posts. The deck meets the higher bank with one step on the lower side.
  const deck = Math.max(elevation(east, bridgeZ), elevation(west, bridgeZ));
  const span = east - west - 1;
  const middle = (west + east) / 2;
  box(middle, deck - timber / 2, bridgeZ, span, timber, 6 * timber, palette.wood);
  for (const side of [-0.75, 0.5]) {
    const z = bridgeZ + side + 0.125;
    box(middle, deck + 0.625, z, span, timber, timber, palette.wood);
    const bays = Math.ceil(span / 3);
    for (let i = 0; i <= bays; i++) {
      const left = west + 0.5 + Math.round((((span - 0.25) * i) / bays) * 4) / 4;
      const bottom = elevation(Math.round(left + 0.125), Math.round(z)) - 0.5;
      box(left + 0.125, (bottom + deck + 0.5) / 2, z, timber, deck + 0.5 - bottom, timber, palette.wood);
    }
  }
  return deck;
}

type Cell = { x: number; z: number };

export function shoreStairs(box: Box, route: Cell[], foundationTop: number, risers: number) {
  const unit = 0.5;
  route.forEach((p, i) => {
    const top = foundationTop - unit * Math.floor((i * risers) / (route.length - 1));
    const stoneTop = top - unit;
    box(p.x, (stoneTop - unit) / 2, p.z, unit, stoneTop + unit, unit, palette.ground.stone);
    box(p.x, top - unit / 2, p.z, unit, unit, unit, palette.wood);
  });
}

export function pier(box: Box, end: Cell, pierX: number, pierZ: number, naturalHeight: Field) {
  const dockTop = 0.5,
    length = 6 * timber,
    width = 4 * timber;
  // The final stair ends half a terrain cell beyond its centre.
  const along = (forward: number, side: number) => ({
    x: end.x + pierX * forward + pierZ * side,
    z: end.z + pierZ * forward - pierX * side,
  });
  const middle = along(timber + length / 2, 0);
  box(middle.x, dockTop - timber / 2, middle.z, pierX ? length : width, timber, pierX ? width : length, palette.wood);
  for (const forward of [1.5 * timber, length + timber / 2]) {
    for (const side of [-1, 1]) {
      const p = along(forward, (side * (width - timber)) / 2);
      const foot = Math.min(-timber, Math.floor(naturalHeight(p.x, p.z) / timber) * timber);
      const cap = forward > length ? dockTop + timber : dockTop - timber;
      // Split the mooring bollard at deck level so no timber occupies the same space twice.
      box(p.x, (dockTop - timber + foot) / 2, p.z, timber, dockTop - timber - foot, timber, palette.wood);
      if (cap > dockTop) box(p.x, dockTop + timber / 2, p.z, timber, timber, timber, palette.wood);
    }
  }
}
