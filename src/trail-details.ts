import { voxel } from "./scale";
import { findSite, type Field } from "./sites";
import { palette } from "./palette";
import type { Route } from "./landscape";
import type { Box } from "./voxels";

// Stagger successive rows so each log rests between the two below it.
// Wrap the pale core in bark of the same length for flush cuts at both ends.
export function firewood(box: Box, x: number, h: number, z: number) {
  const bark = voxel / 4;
  const length = 2 * voxel;
  for (let tier = 0; tier < 3; tier++) {
    const count = 6 - tier;
    for (let i = 0; i < count; i++) {
      const cx = x + (i - (count - 1) / 2) * voxel;
      const cy = h + (tier + 0.5) * voxel;
      // Let a few logs sit further back to break up the flat face.
      const cz = z + ((i + tier) % 3 === 0 ? -bark : 0);
      box(cx, cy, cz, voxel / 2, voxel / 2, length, palette.sand);
      for (const offset of [-1.5 * bark, 1.5 * bark]) {
        box(cx, cy + offset, cz, voxel, bark, length, palette.wood);
        box(cx + offset, cy, cz, bark, voxel / 2, length, palette.wood);
      }
    }
  }
}

// Stack firewood against the west gable of the cottage centred at
// `cottage`, across two level cells that `free` allows, nearest the middle
// of the wall. Returns the stack's centre, if any site fits.
export function gableFirewood(box: Box, elevation: Field, cottage: Cell, free: (x: number, z: number) => boolean) {
  const site = findSite(cottage.x - 3.5, cottage.x - 2.5, cottage.z - 1, cottage.z + 1, 1, (x, z) =>
    elevation(x - 0.5, z) === elevation(x + 0.5, z) && free(x - 0.5, z) && free(x + 0.5, z)
      ? Math.hypot(x - cottage.x + 2.5, z - cottage.z)
      : Infinity,
  );
  if (site) firewood(box, site.x, elevation(site.x - 0.5, site.z), site.z);
  return site;
}

// A post as thick as a fence post carrying a half-voxel signboard on its face.
export function waypost(box: Box, x: number, h: number, z: number, acrossBridge = false) {
  box(x, h + 3.5 * (voxel / 2), z, voxel, 7 * (voxel / 2), voxel, palette.wood);
  const face = voxel / 4;
  box(
    acrossBridge ? x + face : x,
    h + 6 * (voxel / 2),
    acrossBridge ? z : z + face,
    acrossBridge ? voxel / 2 : 3 * voxel,
    voxel,
    acrossBridge ? 3 * voxel : voxel / 2,
    palette.wood,
  );
}

export function footbridge(box: Box, west: number, east: number, bridgeZ: number, elevation: Field) {
  // All timber faces sit on the voxel grid, including the submerged
  // posts. The deck meets the higher bank with one step on the lower side.
  const deck = Math.max(elevation(east, bridgeZ), elevation(west, bridgeZ));
  const span = east - west - 1;
  const middle = (west + east) / 2;
  box(middle, deck - voxel / 2, bridgeZ, span, voxel, 6 * voxel, palette.wood);
  for (const side of [-0.75, 0.5]) {
    const z = bridgeZ + side + 0.125;
    box(middle, deck + 0.625, z, span, voxel, voxel, palette.wood);
    const bays = Math.ceil(span / 3);
    for (let i = 0; i <= bays; i++) {
      const left = west + 0.5 + Math.round((((span - 0.25) * i) / bays) * 4) / 4;
      const bottom = elevation(Math.round(left + 0.125), Math.round(z)) - 0.5;
      box(left + 0.125, (bottom + deck + 0.5) / 2, z, voxel, deck + 0.5 - bottom, voxel, palette.wood);
    }
  }
  return deck;
}

type Cell = { x: number; z: number };

// Stairs from a cottage's foundation down `route` to the shore, which fall
// half a unit, one terrain layer, at a time. Each cell is a whole stone block
// under a timber tread. A cell that drops a layer carries a timber step a
// voxel high and a voxel deep on the side nearer the previous cell, so the
// flight keeps the shared voxel.
export function shoreStairs(box: Box, route: Route) {
  const unit = 0.5;
  route.forEach((p, i) => {
    const top = p.y;
    box(p.x, (top - voxel - unit) / 2, p.z, unit, top - voxel + unit, unit, palette.stone);
    box(p.x, top - voxel / 2, p.z, unit, voxel, unit, palette.wood);
    if (!i || route[i - 1].y === top) return;
    const previous = route[i - 1];
    const dx = Math.sign(previous.x - p.x),
      dz = Math.sign(previous.z - p.z);
    box(
      p.x + (dx * voxel) / 2,
      top + voxel / 2,
      p.z + (dz * voxel) / 2,
      dx ? voxel : unit,
      voxel,
      dz ? voxel : unit,
      palette.wood,
    );
  });
}

// The treads of stairs from a foundation down `route`, falling `risers`
// terrain layers of half a unit.
export function stairTreads(route: Cell[], foundationTop: number, risers: number): Route {
  return route.map((p, i) => ({ ...p, y: foundationTop - 0.5 * Math.floor((i * risers) / (route.length - 1)) }));
}

export function pier(box: Box, end: Cell, pierX: number, pierZ: number, naturalHeight: Field) {
  const dockTop = 0.5,
    length = 6 * voxel,
    width = 4 * voxel;
  // The final stair ends half a terrain cell beyond its centre.
  const along = (forward: number, side: number) => ({
    x: end.x + pierX * forward + pierZ * side,
    z: end.z + pierZ * forward - pierX * side,
  });
  const middle = along(voxel + length / 2, 0);
  box(middle.x, dockTop - voxel / 2, middle.z, pierX ? length : width, voxel, pierX ? width : length, palette.wood);
  for (const forward of [1.5 * voxel, length + voxel / 2]) {
    for (const side of [-1, 1]) {
      const p = along(forward, (side * (width - voxel)) / 2);
      const foot = Math.min(-voxel, Math.floor(naturalHeight(p.x, p.z) / voxel) * voxel);
      const cap = forward > length ? dockTop + voxel : dockTop - voxel;
      // Split the mooring bollard at deck level so no timber occupies the same space twice.
      box(p.x, (dockTop - voxel + foot) / 2, p.z, voxel, dockTop - voxel - foot, voxel, palette.wood);
      if (cap > dockTop) box(p.x, dockTop + voxel / 2, p.z, voxel, voxel, voxel, palette.wood);
    }
  }
}
