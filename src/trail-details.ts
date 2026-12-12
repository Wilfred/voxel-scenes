import { voxel } from "./scale";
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
      const logX = x + (i - (count - 1) / 2) * voxel;
      const color = (i + tier) % 2 ? palette.sawnWood : palette.wood;
      box(logX, h + (tier + 0.5) * voxel, z, voxel, voxel, 2 * voxel, color);
    }
  }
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
// `risers` terrain layers of half a unit. A cell that drops a layer takes it
// in two steps, each a voxel high and a voxel deep, so the flight keeps the
// shared voxel. Timber treads rest on stone. Where the ground beside a
// flight lies two terrain layers or more below its treads, a short
// guardrail on posts marks the drop.
export function shoreStairs(box: Box, route: Cell[], foundationTop: number, risers: number, ground: Field) {
  const unit = 0.5;
  const tops = route.map((_, i) => foundationTop - unit * Math.floor((i * risers) / (route.length - 1)));
  const onRoute = (x: number, z: number) => route.some(p => p.x === x && p.z === z);
  // The first cell runs the way the flight sets out.
  const heading = (i: number) => [
    Math.sign((i ? route[i] : route[1]).x - (route[i - 1] ?? route[0]).x),
    Math.sign((i ? route[i] : route[1]).z - (route[i - 1] ?? route[0]).z),
  ];
  // Whether a stair below the landing drops two layers or more to the
  // ground on that side.
  const railed = (i: number, side: number) => {
    if (!i) return false;
    const [dx, dz] = heading(i);
    const x = route[i].x + side * dz * unit,
      z = route[i].z - side * dx * unit;
    return !onRoute(x, z) && ground(x, z) <= tops[i] - 2 * unit;
  };
  route.forEach((p, i) => {
    const [dx, dz] = heading(i);
    const drop = i ? tops[i - 1] - tops[i] : 0;
    const steps = drop ? 2 : 1;
    const run = unit / steps;
    for (let s = 0; s < steps; s++) {
      // Steps run from the side nearer the previous cell.
      const offset = (s + 0.5) * run - unit / 2;
      const top = tops[i] + drop * (1 - (s + 1) / steps);
      const x = p.x + dx * offset,
        z = p.z + dz * offset;
      const w = dx ? run : unit,
        d = dz ? run : unit;
      box(x, (top - voxel - unit) / 2, z, w, top - voxel + unit, d, palette.ground.stone);
      box(x, top - voxel / 2, z, w, voxel, d, palette.wood);
    }
    for (const side of [-1, 1]) {
      const sx = side * dz,
        sz = -side * dx;
      if (!railed(i, side)) continue;
      const beside = ground(p.x + sx * unit, p.z + sz * unit);
      // Posts and rail stand just outside the treads, a post at the start
      // of the rail and in every other cell.
      const post = i % 2 === 0 || i === route.length - 1 || !railed(i - 1, side);
      const out = unit / 2 + voxel / 2;
      const postX = p.x + sx * out - dx * (unit / 2 - voxel / 2),
        postZ = p.z + sz * out - dz * (unit / 2 - voxel / 2);
      // The rail steps down a voxel with each tread, so its lengths meet
      // at their corners in one sloping line.
      for (let s = 0; s < steps; s++) {
        const offset = (s + 0.5) * run - unit / 2;
        const top = tops[i] + drop * (1 - (s + 1) / steps);
        if (!s && post)
          box(postX, (beside + top + 2 * voxel) / 2, postZ, voxel, top + 2 * voxel - beside, voxel, palette.wood);
        box(
          p.x + sx * out + dx * offset,
          top + 2.5 * voxel,
          p.z + sz * out + dz * offset,
          dx ? run : voxel,
          voxel,
          dz ? run : voxel,
          palette.wood,
        );
      }
    }
  });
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
