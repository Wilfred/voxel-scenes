import type { Cell } from "./cells";
import { halfVoxel, voxel } from "./scale";
import { findSite, type Field } from "./sites";
import { palette } from "./palette";
import type { Route } from "./landscape";
import type { Box } from "./voxels";
import { toPlot } from "./cells";

// Stagger successive rows so each log rests between the two below it.
// Wrap the pale core in bark of the same length for flush cuts at both ends.
export function firewood(box: Box, x: number, h: number, z: number): void {
  const bark = 1 / 8;
  const length = 2 * halfVoxel;
  for (let tier = 0; tier < 3; tier++) {
    const count = 6 - tier;
    for (let i = 0; i < count; i++) {
      const cx = x + (i - (count - 1) / 2) * halfVoxel;
      const cy = h + (tier + 0.5) * halfVoxel;
      // Let a few logs sit further back to break up the flat face.
      const cz = z + ((i + tier) % 3 === 0 ? -bark : 0);
      box(cx, cy, cz, 1 / 4, 1 / 4, length, palette.sand);
      for (const offset of [-1.5 * bark, 1.5 * bark]) {
        box(cx, cy + offset, cz, halfVoxel, bark, length, palette.wood);
        box(cx + offset, cy, cz, bark, 1 / 4, length, palette.wood);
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
  const site = findSite(cottage.x - 7, cottage.x - 5, cottage.z - 2, cottage.z + 2, 2, (x, z) =>
    elevation(x - 1, z) === elevation(x + 1, z) && free(x - 1, z) && free(x + 1, z)
      ? Math.hypot(x - cottage.x + 5, z - cottage.z)
      : Infinity,
  );
  if (site) firewood(box, site.x, elevation(site.x - 1, site.z), site.z);
  return site;
}

// A post as thick as a fence post carrying a quarter-voxel signboard on its face.
export function waypost(box: Box, x: number, h: number, z: number, acrossBridge = false): void {
  box(x, h + 3.5 * (1 / 4), z, halfVoxel, 7 * (1 / 4), halfVoxel, palette.wood);
  const face = 1 / 8;
  box(
    acrossBridge ? x + face : x,
    h + 6 * (1 / 4),
    acrossBridge ? z : z + face,
    acrossBridge ? 1 / 4 : 3 * halfVoxel,
    halfVoxel,
    acrossBridge ? 3 * halfVoxel : 1 / 4,
    palette.wood,
  );
}

export function footbridge(box: Box, west: number, east: number, bridgeZ: number, elevation: Field): number {
  // All timber faces sit on the half-voxel grid, including the submerged
  // posts. The deck meets the higher bank with one step on the lower side.
  const deck = Math.max(elevation(east, bridgeZ), elevation(west, bridgeZ));
  const span = east - west - 2;
  const middle = (west + east) / 2;
  box(middle, deck - 1 / 4, bridgeZ, span, halfVoxel, 6 * halfVoxel, palette.wood);
  for (const side of [-1.5, 1]) {
    const z = bridgeZ + side + 0.25;
    box(middle, deck + 1.25, z, span, halfVoxel, halfVoxel, palette.wood);
    const bays = Math.ceil(span / 6);
    for (let i = 0; i <= bays; i++) {
      const left = west + 1 + Math.round((((span - 0.5) * i) / bays) * 2) / 2;
      const bottom = elevation(toPlot(left + 0.25), toPlot(z)) - 1;
      box(left + 0.25, (bottom + deck + 1) / 2, z, halfVoxel, deck + 1 - bottom, halfVoxel, palette.wood);
    }
  }
  return deck;
}

// Stairs from a cottage's foundation down `route` to the shore, which fall
// a voxel, one terrain layer, at a time. Each cell is a whole stone block
// under a timber tread. A cell that drops a layer carries a timber step a
// half voxel high and deep on the side nearer the previous cell, so the
// flight keeps the shared block size.
export function shoreStairs(box: Box, route: Route): void {
  route.forEach((p, i) => {
    const top = p.y;
    box(p.x, (top - halfVoxel - voxel) / 2, p.z, voxel, top - halfVoxel + voxel, voxel, palette.stone);
    box(p.x, top - 1 / 4, p.z, voxel, halfVoxel, voxel, palette.wood);
    if (!i || route[i - 1].y === top) return;
    const previous = route[i - 1];
    const dx = Math.sign(previous.x - p.x),
      dz = Math.sign(previous.z - p.z);
    box(
      p.x + (dx * halfVoxel) / 2,
      top + 1 / 4,
      p.z + (dz * halfVoxel) / 2,
      dx ? halfVoxel : voxel,
      halfVoxel,
      dz ? halfVoxel : voxel,
      palette.wood,
    );
  });
}

// The treads of stairs from a foundation down `route`, falling `risers`
// terrain layers of a voxel.
export function stairTreads(route: Cell[], foundationTop: number, risers: number): Route {
  return route.map((p, i) => ({ ...p, y: foundationTop - Math.floor((i * risers) / (route.length - 1)) }));
}

export function pier(box: Box, end: Cell, pierX: number, pierZ: number, naturalHeight: Field): void {
  const dockTop = 1,
    length = 6 * halfVoxel,
    width = 4 * halfVoxel;
  // The final stair ends half a terrain cell beyond its centre.
  function along(forward: number, side: number) {
    return {
      x: end.x + pierX * forward + pierZ * side,
      z: end.z + pierZ * forward - pierX * side,
    };
  }
  const middle = along(halfVoxel + length / 2, 0);
  box(middle.x, dockTop - 1 / 4, middle.z, pierX ? length : width, halfVoxel, pierX ? width : length, palette.wood);
  for (const forward of [1.5 * halfVoxel, length + 1 / 4]) {
    for (const side of [-1, 1]) {
      const p = along(forward, (side * (width - halfVoxel)) / 2);
      const foot = Math.min(-halfVoxel, Math.floor(naturalHeight(p.x, p.z) / halfVoxel) * halfVoxel);
      const cap = forward > length ? dockTop + halfVoxel : dockTop - halfVoxel;
      // Split the mooring bollard at deck level so no timber occupies the same space twice.
      box(p.x, (dockTop - halfVoxel + foot) / 2, p.z, halfVoxel, dockTop - halfVoxel - foot, halfVoxel, palette.wood);
      if (cap > dockTop) box(p.x, dockTop + 1 / 4, p.z, halfVoxel, halfVoxel, halfVoxel, palette.wood);
    }
  }
}
