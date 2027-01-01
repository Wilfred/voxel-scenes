import type { Cell } from "./cells";
import { quarterVoxel } from "./scale";
import { findSite, type Field } from "./sites";
import { palette } from "./palette";
import type { Route } from "./landscape";
import type { Box } from "./voxels";

// Stagger successive rows so each log rests between the two below it.
// Wrap the pale core in bark of the same length for flush cuts at both ends.
export function firewood(box: Box, x: number, h: number, z: number): void {
  const bark = 1 / 16;
  const length = 2 * quarterVoxel;
  for (let tier = 0; tier < 3; tier++) {
    const count = 6 - tier;
    for (let i = 0; i < count; i++) {
      const cx = x + (i - (count - 1) / 2) * quarterVoxel;
      const cy = h + (tier + 0.5) * quarterVoxel;
      // Let a few logs sit further back to break up the flat face.
      const cz = z + ((i + tier) % 3 === 0 ? -bark : 0);
      box(cx, cy, cz, 1 / 8, 1 / 8, length, palette.sand);
      for (const offset of [-1.5 * bark, 1.5 * bark]) {
        box(cx, cy + offset, cz, quarterVoxel, bark, length, palette.wood);
        box(cx + offset, cy, cz, bark, 1 / 8, length, palette.wood);
      }
    }
  }
}

// Stack firewood against the west gable of the cottage centred at
// `cottage`, across two level cells that `free` allows, nearest the middle
// of the wall. Returns the stack's centre, if any site fits.
export function gableFirewood(
  box: Box,
  elevation: Field,
  cottage: Cell,
  free: (x: number, z: number) => boolean,
): Cell | undefined {
  const site = findSite(cottage.x - 3.5, cottage.x - 2.5, cottage.z - 1, cottage.z + 1, 1, (x, z) =>
    elevation(x - 0.5, z) === elevation(x + 0.5, z) && free(x - 0.5, z) && free(x + 0.5, z)
      ? Math.hypot(x - cottage.x + 2.5, z - cottage.z)
      : Infinity,
  );
  if (site) firewood(box, site.x, elevation(site.x - 0.5, site.z), site.z);
  return site;
}

// A post as thick as a fence post carrying an eighth-voxel signboard on its face.
export function waypost(box: Box, x: number, h: number, z: number, acrossBridge = false): void {
  box(x, h + 3.5 * (1 / 8), z, quarterVoxel, 7 * (1 / 8), quarterVoxel, palette.wood);
  const face = 1 / 16;
  box(
    acrossBridge ? x + face : x,
    h + 6 * (1 / 8),
    acrossBridge ? z : z + face,
    acrossBridge ? 1 / 8 : 3 * quarterVoxel,
    quarterVoxel,
    acrossBridge ? 3 * quarterVoxel : 1 / 8,
    palette.wood,
  );
}

export function footbridge(box: Box, west: number, east: number, bridgeZ: number, elevation: Field): number {
  // All timber faces sit on the quarter-voxel grid, including the submerged
  // posts. The deck meets the higher bank with one step on the lower side.
  const deck = Math.max(elevation(east, bridgeZ), elevation(west, bridgeZ));
  const span = east - west - 1;
  const middle = (west + east) / 2;
  box(middle, deck - 1 / 8, bridgeZ, span, quarterVoxel, 6 * quarterVoxel, palette.wood);
  for (const side of [-0.75, 0.5]) {
    const z = bridgeZ + side + 0.125;
    box(middle, deck + 0.625, z, span, quarterVoxel, quarterVoxel, palette.wood);
    const bays = Math.ceil(span / 3);
    for (let i = 0; i <= bays; i++) {
      const left = west + 0.5 + Math.round((((span - 0.25) * i) / bays) * 4) / 4;
      const bottom = elevation(Math.round(left + 0.125), Math.round(z)) - 0.5;
      box(left + 0.125, (bottom + deck + 0.5) / 2, z, quarterVoxel, deck + 0.5 - bottom, quarterVoxel, palette.wood);
    }
  }
  return deck;
}

// Stairs from a cottage's foundation down `route` to the shore, which fall
// half a voxel, one terrain layer, at a time. Each cell is a whole stone block
// under a timber tread. A cell that drops a layer carries a timber step a
// quarter voxel high and deep on the side nearer the previous cell, so the
// flight keeps the shared block size.
export function shoreStairs(box: Box, route: Route): void {
  const halfVoxel = 0.5;
  route.forEach((p, i) => {
    const top = p.y;
    box(
      p.x,
      (top - quarterVoxel - halfVoxel) / 2,
      p.z,
      halfVoxel,
      top - quarterVoxel + halfVoxel,
      halfVoxel,
      palette.stone,
    );
    box(p.x, top - 1 / 8, p.z, halfVoxel, quarterVoxel, halfVoxel, palette.wood);
    if (!i || route[i - 1].y === top) return;
    const previous = route[i - 1];
    const dx = Math.sign(previous.x - p.x),
      dz = Math.sign(previous.z - p.z);
    box(
      p.x + (dx * quarterVoxel) / 2,
      top + 1 / 8,
      p.z + (dz * quarterVoxel) / 2,
      dx ? quarterVoxel : halfVoxel,
      quarterVoxel,
      dz ? quarterVoxel : halfVoxel,
      palette.wood,
    );
  });
}

// The treads of stairs from a foundation down `route`, falling `risers`
// terrain layers of half a voxel.
export function stairTreads(route: Cell[], foundationTop: number, risers: number): Route {
  return route.map((p, i) => ({ ...p, y: foundationTop - 0.5 * Math.floor((i * risers) / (route.length - 1)) }));
}

export function pier(box: Box, end: Cell, pierX: number, pierZ: number, naturalHeight: Field): void {
  const dockTop = 0.5,
    length = 6 * quarterVoxel,
    width = 4 * quarterVoxel;
  // The final stair ends half a terrain cell beyond its centre.
  function along(forward: number, side: number) {
    return {
      x: end.x + pierX * forward + pierZ * side,
      z: end.z + pierZ * forward - pierX * side,
    };
  }
  const middle = along(quarterVoxel + length / 2, 0);
  box(middle.x, dockTop - 1 / 8, middle.z, pierX ? length : width, quarterVoxel, pierX ? width : length, palette.wood);
  for (const forward of [1.5 * quarterVoxel, length + 1 / 8]) {
    for (const side of [-1, 1]) {
      const p = along(forward, (side * (width - quarterVoxel)) / 2);
      const foot = Math.min(-quarterVoxel, Math.floor(naturalHeight(p.x, p.z) / quarterVoxel) * quarterVoxel);
      const cap = forward > length ? dockTop + quarterVoxel : dockTop - quarterVoxel;
      // Split the mooring bollard at deck level so no timber occupies the same space twice.
      box(
        p.x,
        (dockTop - quarterVoxel + foot) / 2,
        p.z,
        quarterVoxel,
        dockTop - quarterVoxel - foot,
        quarterVoxel,
        palette.wood,
      );
      if (cap > dockTop) box(p.x, dockTop + 1 / 8, p.z, quarterVoxel, quarterVoxel, quarterVoxel, palette.wood);
    }
  }
}
