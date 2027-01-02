import type { Cell } from "./cells";
import { plot, toPlot } from "./cells";

export type Field = (x: number, z: number) => number;
export type Search = { left: number; right: number; back: number; front: number };

// Infinite cost excludes a site (water, an occupied footprint, or an unsafe slope).
export function findSite(
  left: number,
  right: number,
  back: number,
  front: number,
  step: number,
  cost: Field,
): Cell | undefined {
  let best = Infinity;
  let site: Cell | undefined;
  for (let z = back; z <= front; z += step) {
    for (let x = left; x <= right; x += step) {
      const score = cost(x, z);
      if (score < best) {
        best = score;
        site = { x, z };
      }
    }
  }
  return site;
}

type Reservoir<T> = {
  offer: (item: T, weight: number) => void;
  readonly chosen: T | undefined;
};

// Weighted reservoir sampling keeps one offered item, with probability
// proportional to its weight, without allocating a list of candidates.
// Items with no weight draw nothing from the random stream.
export function reservoir<T>(random: () => number): Reservoir<T> {
  let total = 0;
  let chosen: T | undefined;
  return {
    offer(item: T, weight: number) {
      if (weight <= 0) return;
      total += weight;
      if (random() * total < weight) chosen = item;
    },
    get chosen() {
      return chosen;
    },
  };
}

// Choose one eligible location, with probability proportional to its
// habitat score.
export function weightedSite(
  left: number,
  right: number,
  back: number,
  front: number,
  step: number,
  weight: Field,
  random: () => number,
): Cell | undefined {
  const pick = reservoir<Cell>(random);
  for (let z = back; z <= front; z += step)
    for (let x = left; x <= right; x += step) pick.offer({ x, z }, weight(x, z));
  return pick.chosen;
}

// The lowest and highest ground across a rectangle of cells around a site,
// or undefined if `reject` rules out any cell in it.
export function footprintRange(
  elevation: Field,
  x: number,
  z: number,
  [left, right]: [number, number],
  [back, front]: [number, number],
  reject?: (x: number, z: number, h: number) => boolean,
): { low: number; high: number } | undefined {
  let low = Infinity,
    high = -Infinity;
  for (let dz = back; dz <= front; dz += plot)
    for (let dx = left; dx <= right; dx += plot) {
      const h = elevation(x + dx, z + dz);
      if (reject?.(x + dx, z + dz, h)) return;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  return { low, high };
}

// Whether the ground is level across the cells round a site, where an
// animal can stand.
export function levelGround(elevation: Field, x: number, z: number): boolean {
  const range = footprintRange(elevation, x, z, [-2, 2], [-2, 2]);
  return !!range && range.high === range.low;
}

// The cost of a cottage terrace: level across the house, with the ground
// falling away in front of the door so the house overlooks its approach.
// The house faces `forward`, along +z unless a scene turns it.
export function terraceCost(elevation: Field, x: number, z: number, frontRow: number, [fx, fz] = [0, 1]): number {
  const { low, high } = fx
    ? footprintRange(elevation, x, z, [-2, 2], [-4, 4])!
    : footprintRange(elevation, x, z, [-4, 4], [-2, 2])!;
  return (high - low) * 8 + (high - elevation(x + fx * frontRow, z + fz * frontRow)) * 5;
}

// The dry cells either side of a river at row `z`, walking out from `centre`
// while `wet` holds, no further than `limit` from the origin.
export function riverBanks(
  z: number,
  centre: number,
  wet: (x: number, z: number) => boolean,
  limit = Infinity,
): { west: number; east: number } {
  let west = toPlot(centre),
    east = west;
  while (wet(west, z) && west > -limit) west -= plot;
  while (wet(east, z) && east < limit) east += plot;
  return { west, east };
}

// How far the ground climbs or drops over two cells beyond each bank, for
// ranking bridge sites by how easily both landings are reached.
export function bankApproach(elevation: Field, west: number, east: number, z: number): number {
  return Math.abs(elevation(west - 4, z) - elevation(west, z)) + Math.abs(elevation(east + 4, z) - elevation(east, z));
}
