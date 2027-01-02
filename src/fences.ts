import { cellKey, type Cell } from "./cells";
import { palette } from "./palette";
import { halfVoxel } from "./scale";
import { findSite, footprintRange, type Field, type Search } from "./sites";
import { cow, horse, sheep, villageYard } from "./village";
import { seededRandom } from "./random";
import { herdHeadings } from "./wildlife";
import type { Box } from "./voxels";
import { cachedLattice } from "./terrain";

type FenceBuilder = {
  bay: (x: number, z: number, endX: number, endZ: number, gate?: boolean) => void;
  finish: () => void;
};

// Each post is shared by the bays that meet there. Step the rails at a post
// when neighbouring bays sit on different terrain layers.
export function fenceBuilder(box: Box, elevation: Field): FenceBuilder {
  const thickness = 1 / 4;
  const posts = new Map<string, { x: number; z: number; bottom: number; top: number }>();
  function bay(x: number, z: number, endX: number, endZ: number, gate = false) {
    const floor = Math.max(elevation(x, z), elevation(endX, endZ));
    const top = floor + 3 * halfVoxel;
    for (const [px, pz] of [
      [x, z],
      [endX, endZ],
    ]) {
      const key = cellKey(px, pz);
      const existing = posts.get(key);
      posts.set(key, { x: px, z: pz, bottom: elevation(px, pz), top: Math.max(existing?.top ?? top, top) });
    }
    const alongX = x !== endX;
    const span = Math.abs(endX - x) + Math.abs(endZ - z) - thickness;
    const cx = (x + endX) / 2,
      cz = (z + endZ) / 2;
    for (const offset of [halfVoxel, 2.5 * halfVoxel]) {
      box(
        cx,
        floor + offset + thickness / 2,
        cz,
        alongX ? span : thickness,
        thickness,
        alongX ? thickness : span,
        palette.wood,
      );
    }
    if (gate) box(cx, floor + 2 * halfVoxel, cz, thickness, halfVoxel, thickness, palette.wood);
  }
  function finish() {
    for (const { x, z, bottom, top } of posts.values())
      box(x, (bottom + top) / 2, z, thickness, top - bottom, thickness, palette.wood);
  }
  return { bay, finish };
}

// Fence a square field reaching `half` cells either side of its centre in
// two-cell bays, and hang the gate in the bay nearest the track.
function fencedField(box: Box, floor: number, elevation: Field, centre: Cell, half: number, track: Cell[]): boolean {
  const { x, z } = centre;
  const corners: [number, number][] = [];
  for (let i = -half; i < half; i += 4) corners.push([i, -half]);
  for (let i = -half; i < half; i += 4) corners.push([half, i]);
  for (let i = half; i > -half; i -= 4) corners.push([i, half]);
  for (let i = half; i > -half; i -= 4) corners.push([-half, i]);
  const distances = corners.map(([a, b], i) => {
    const [c, d] = corners[(i + 1) % corners.length];
    const gx = x + (a + c) / 2,
      gz = z + (b + d) / 2;
    const outside = elevation(gx + Math.sign(d - b), gz - Math.sign(c - a));
    if (outside <= 0 || Math.abs(outside - floor) > 1) return Infinity;
    return Math.min(...track.map(p => Math.hypot(p.x - gx, p.z - gz)));
  });
  const gate = distances.indexOf(Math.min(...distances));
  if (!Number.isFinite(distances[gate])) return false;
  const fence = fenceBuilder(box, () => floor);
  corners.forEach(([a, b], i) => {
    const [c, d] = corners[(i + 1) % corners.length];
    fence.bay(x + a, z + b, x + c, z + d, i === gate);
  });
  fence.finish();
  return true;
}

// Each kind of stock grazes from its own seeded stream.
export type Stock = { draw: (box: Box) => void; count: number; minimum?: number; radius: number; stream: number };
export const livestock = {
  horses: (count: number): Stock => ({ draw: horse, count, radius: 1.8, stream: 0x7f4a7c15 }),
  cattle: (count: number): Stock => ({ draw: cow, count, radius: 1.6, stream: 0x2545f491 }),
  sheep: (count: number): Stock => ({ draw: sheep, count, minimum: 4, radius: 1, stream: 0x1b873593 }),
};

// Fence a field and graze its stock in it, only where enough animals
// fit to form a group. Replay the dry run with the same seed so the
// animals stand in the same places.
function stockedField(
  box: Box,
  floor: number,
  elevation: Field,
  centre: Cell,
  half: number,
  track: Cell[],
  stock: Stock,
  seed: number,
): boolean {
  function inside(x: number, z: number) {
    return Math.abs(x - centre.x) < half - 0.2 && Math.abs(z - centre.z) < half - 0.2;
  }
  function graze(target: Box) {
    const herd = villageYard(target, () => floor, inside);
    const random = seededRandom(seed);
    const heading = herdHeadings(random);
    let placed = 0;
    for (let i = 0; i < stock.count; i++) {
      const dx = (i - (stock.count - 1) / 2) * Math.min(3, (2 * half) / stock.count);
      if (herd.graze(stock.draw, centre.x + dx, centre.z + (i % 2) * 2, stock.radius, heading(), { random })) placed++;
    }
    return placed;
  }
  if (graze(() => {}) < (stock.minimum ?? 1)) return false;
  if (!fencedField(box, floor, elevation, centre, half, track)) return false;
  graze(box);
  return true;
}

type Enclosure = { x: number; z: number; half: number; floor: number };

type Farmland = {
  field: (search: Search, half: number, target: Cell, stock: Stock) => (Cell & { half: number }) | undefined;
  inField: (x: number, z: number, margin: number) => boolean;
  height: (x: number, z: number) => number | undefined;
};

// Lay out fenced fields of stock on gentle ground beside a track. Each field
// takes the cheapest square site in its search area: its whole enclosure
// clear of `blocked` ground and of the other fields by `spacing`, rising at
// most `maxRise` across it, near its target and gathered near the `anchors`
// (the buildings) and the other fields. A field is only fenced where its
// animals fit; otherwise the next best site is tried.
export function farmland(
  box: Box,
  elevation: Field,
  track: Cell[],
  seed: number,
  anchors: Cell[],
  blocked: (x: number, z: number, h: number) => boolean,
  spacing: number,
  weights: { maxRise: number; rise: number; target: number; anchor: number },
): Farmland {
  const fields: Enclosure[] = [];
  function inField(x: number, z: number, margin: number) {
    return fields.some(f => Math.abs(x - f.x) <= f.half + margin && Math.abs(z - f.z) <= f.half + margin);
  }
  // The turf, fence posts and livestock all stand on the same terrace.
  function height(x: number, z: number) {
    return fields.find(f => Math.abs(x - f.x) <= f.half && Math.abs(z - f.z) <= f.half)?.floor;
  }
  function field(search: Search, half: number, target: Cell, stock: Stock) {
    const rejected: Cell[] = [];
    // The height of the ground a field could take, infinite where it can't.
    const reach = half + Math.max(...[search.left, search.right, search.back, search.front].map(Math.abs));
    const usable = cachedLattice((x, z) => {
      const h = elevation(x, z);
      return blocked(x, z, h) || inField(x, z, spacing) ? Infinity : h;
    }, reach);
    for (let attempt = 0; attempt < 4; attempt++) {
      const site = findSite(search.left, search.right, search.back, search.front, (x, z) => {
        if (rejected.some(r => Math.hypot(x - r.x, z - r.z) < 4)) return Infinity;
        const range = footprintRange(
          usable,
          x,
          z,
          [-half, half],
          [-half, half],
          (px, pz) => usable(px, pz) === Infinity,
        );
        if (!range) return Infinity;
        const rise = range.high - range.low;
        if (rise > weights.maxRise) return Infinity;
        // A short walk to a gate matters more than the distance from the
        // centre of a large field. Measure from the closest fence line.
        let walk = Infinity;
        for (const p of track)
          walk = Math.min(walk, Math.max(0, Math.abs(x - p.x) - half) + Math.max(0, Math.abs(z - p.z) - half));
        const nearest = Math.min(...[...anchors, ...fields].map(p => Math.hypot(x - p.x, z - p.z)));
        return (
          weights.rise * rise +
          weights.target * Math.hypot(x - target.x, z - target.z) +
          weights.anchor * nearest +
          0.8 * walk
        );
      });
      if (!site) return;
      // Follow the centre cell on gentle slopes. Where the field spans
      // two layers, meet halfway so no cell moves more than one layer.
      const { low, high } = footprintRange(elevation, site.x, site.z, [-half, half], [-half, half])!;
      const floor = high - low > 1 ? low + 1 : elevation(site.x, site.z);
      if (stockedField(box, floor, elevation, site, half, track, stock, seed ^ stock.stream)) {
        fields.push({ ...site, half, floor });
        return { ...site, half };
      }
      rejected.push(site);
    }
  }
  return { field, inField, height };
}
