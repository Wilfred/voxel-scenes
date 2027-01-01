import { palette } from "./palette";
import { pitchedRoof, quarterBlocks, range, swapped } from "./building";
import type { Field } from "./sites";
import { cardinal, cellKey, type Cell } from "./cells";
import { facing, type Box } from "./voxels";

export const buildingNames = { nets: "Net loft", store: "Stone storehouse", shelter: "Forester’s shelter" };
type Kind = keyof typeof buildingNames;

// Denser landscapes have room for outbuildings, from a density of 1.5
// unless a scene names its own threshold for each.
export function outbuildingsFor(density: number, kinds: Kind[], from = [1.5, 1.5]): Kind[] {
  return kinds.filter((_, i) => density >= from[i]);
}

// Each fits a plinth of 10 by 6 quarter voxels with its front face at z = 3.
export function buildOutbuilding(box: Box, kind: Kind): void {
  const block = quarterBlocks(box);
  const { wood, tan: sawnWood, stone, slate, terracotta } = palette;
  if (kind === "nets") {
    // A tall, narrow loft of timber boarding on a stone sill under slate,
    // with a loading door high in the front to hang nets from.
    block(-4, -4, -3, 8, 4, 6, stone, "masonry");
    const walling = { wall: wood, base: { height: 1, color: stone }, door: { height: 4, color: sawnWood } };
    const front = [
      { pattern: "...DD...", y: 1 },
      { pattern: "...LL...", y: 5 },
    ];
    range(block, [-4, 4], [-3, 3], 9, front, [{ pattern: "..WW.", y: 5 }], walling);
    block(-0.5, 8, 3, 1, 1, 3, wood);
    pitchedRoof(swapped(block, 0, 0), "gable", 4, 5, 9, 5, wood, slate);
  } else if (kind === "store") {
    // A long, low storehouse of rubble stone under a hipped tile roof, with
    // wide double doors for carts.
    block(-5, -4, -3, 10, 4, 6, stone, "masonry");
    range(block, [-5, 5], [-3, 3], 5, [{ pattern: ".DDDD..WW.", y: 1 }], [], { wall: stone });
    block(-5, 4, 3, 6, 1, 0.5, stone);
    pitchedRoof(block, "hip", 6, 4, 5, 3, stone, terracotta);
  } else {
    // An open-fronted timber shelter under a lean-to roof of sawn planks,
    // stacked with logs under cover.
    block(-5, -4, -3, 10, 4, 6, stone, "masonry");
    block(-5, 0, -3, 10, 7, 1, wood, "boards");
    for (const x of [-5, 4]) {
      block(x, 0, -2, 1, 6, 2, wood);
      block(x, 0, 0, 1, 5, 2, wood);
      block(x, 0, 2, 1, 4, 1, wood);
    }
    for (let x = -4; x < 4; x += 2) block(x, 0, -2, 2, 2 - (x & 2 ? 0.5 : 0), 3, sawnWood);
    // Lap the boards by a quarter voxel so each course bears on the one below.
    for (let i = 0; i < 4; i++) block(-6, 4 + i, 2 - 2 * i, 12, 1, i === 0 ? 2 : 3, sawnWood, "boards");
  }
}

type Outbuildings = {
  near: (x: number, z: number) => boolean;
  onPath: (x: number, z: number) => boolean;
};

// Survey short spurs from the existing route. The front faces the approach,
// and the foundation can bridge at most one terrain layer across its footprint.
export function placeOutbuildings(
  box: Box,
  kinds: Kind[],
  route: (Cell & { approach?: Cell[] })[],
  step: number,
  elevation: Field,
  available: (x: number, z: number) => boolean,
): Outbuildings {
  const buildings: Cell[] = [];
  const paths = new Set<string>();
  function onPath(x: number, z: number) {
    return paths.has(cellKey(x, z));
  }
  function near(x: number, z: number) {
    return buildings.some(p => Math.hypot(x - p.x, z - p.z) < 3.5);
  }
  for (const kind of kinds) {
    let best: { x: number; z: number; dx: number; dz: number; floor: number; spur: Cell[] } | undefined;
    let score = Infinity;
    for (const start of route) {
      for (const [dx, dz] of cardinal) {
        const spur: Cell[] = [];
        let previous = elevation(start.x, start.z);
        for (let distance = step; distance <= 10; distance += step) {
          const x = start.x + dx * distance,
            z = start.z + dz * distance;
          const h = elevation(x, z);
          if (h <= 0 || Math.abs(h - previous) > 0.5 || near(x, z)) break;
          previous = h;
          const walk = distance + (start.approach?.length ?? 0) * step;
          if (walk >= score) break;
          if (!available(x, z)) break;
          if (distance >= 3) {
            let low = h,
              high = h,
              clear = true;
            for (let a = -1.5; a <= 1.5; a += 0.5) {
              for (let b = -1; b <= 1; b += 0.5) {
                const px = x + dz * a + dx * b,
                  pz = z - dx * a + dz * b;
                const ground = elevation(px, pz);
                low = Math.min(low, ground);
                high = Math.max(high, ground);
                if (!available(px, pz)) clear = false;
              }
            }
            const cost = walk + 10 * (high - low);
            if (clear && low > 0 && high - low <= 0.5 && cost < score) {
              best = {
                x,
                z,
                dx,
                dz,
                floor: high,
                spur: [...(start.approach ?? []), ...spur.filter(p => Math.abs(p.x - x) + Math.abs(p.z - z) >= 1)],
              };
              score = cost;
            }
          }
          spur.push({ x, z });
        }
      }
    }
    if (!best) continue;
    const { x, z, floor, dx, dz, spur } = best;
    // The front faces back along the spur, toward the approach.
    buildOutbuilding(facing(box, x, floor, z, -dx, -dz), kind);
    buildings.push({ x, z });
    for (const p of spur) paths.add(cellKey(p.x, p.z));
  }
  return { near, onPath };
}
