import * as THREE from "three";
import { raised, range, shifted, voxelBlocks } from "./building";
import { clearings } from "./clearings";
import { designNames, designsFor } from "./designs";
import type { GenerateOptions, Generated } from "./landscape";
import { palette } from "./palette";
import { seededRandom } from "./random";
import { findSite, footprintRange } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, strata, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { treePlanter } from "./trees";
import { at, lattice, voxelBatch, type Box } from "./voxels";
import { voxel } from "./scale";
import { riverDepthMap } from "./water";

const smooth = THREE.MathUtils.smoothstep;
const { sandstone, rust, darkRust } = palette;
const crust = palette.sand;
const oasis = palette.lightGreen;
// Rock strata repeat up the cliffs in bands a terrain unit and a half deep.
const bands = [sandstone, rust, crust, darkRust, rust];
const stratum = 1.5;
const fanPalm = designNames.palm.indexOf("Fan palm");

// A flat-roofed adobe house of two storeys stepped back, with projecting
// roof beams, parapets, a ladder to the roof and a shaded ramada beside it,
// a beehive oven in the yard and water jars by the walls.
// Its front keeps a two-voxel rhythm: the upper window stands over the
// door, and a beam stands over each opening and pier.
export function adobe(box: Box) {
  const block = voxelBlocks(box);
  const { adobe: wall, sandstone } = palette;
  const { wood, tan: sawnWood } = palette;
  const walling = { wall, door: { height: 4, color: wood } };
  block(-7, -3, -5, 14, 3, 10, sandstone);
  range(block, [-6, 4], [-4, 4], 6, [{ pattern: "..DD..WW..", y: 1 }], [{ pattern: "...WW..", y: 1 }], walling);
  block(-6, 6, -4, 10, 0.5, 8, wall);
  // A parapet round the lower roof.
  block(-6, 6.5, 3.5, 10, 1, 0.5, wall);
  block(3.5, 6.5, -4, 0.5, 1, 7.5, wall);
  // The upper storey stands back over the rear rooms.
  const upper = raised(block, 6);
  range(upper, [-6, 0], [-4, 0], 5, [{ pattern: "..WW..", y: 1 }], [{ pattern: "WW.", y: 1 }], walling);
  upper(-6, 5, -4, 6, 0.5, 4, wall);
  // Beams project from the head of each storey's front wall, and a lintel
  // shades the door.
  for (let x = -5.5; x < 4; x += 2) block(x, 5, 4, 1, 0.5, 1, wood);
  for (let x = -5.5; x < 0; x += 2) upper(x, 4, 0, 1, 0.5, 1, wood);
  block(-4.5, 4, 4, 3, 0.5, 0.5, wood);
  // A ladder against the east wall up to the lower roof.
  for (const z of [1, 3]) block(4, 0, z, 0.5, 9, 0.5, wood);
  for (let y = 1; y < 9; y += 2) block(4, y, 1.5, 0.5, 0.5, 1.5, wood);
  // The ramada: four posts carrying a roof of poles.
  for (const x of [4.5, 8.5]) {
    for (const z of [0.5, 4.5]) block(x, 0, z, 0.5, 5, 0.5, wood);
    block(x, 5, 0.5, 0.5, 0.5, 4.5, wood);
  }
  for (let z = 0.5; z <= 5; z += 1) block(4.5, 5.5, z, 5, 0.5, 0.5, sawnWood);
  // The oven: a domed hearth on a low base, its mouth closed by a recessed
  // timber door.
  const oven = shifted(block, -10, 0);
  oven(0, 0, 0, 3, 1, 3, wall);
  oven(0, 1, 0.5, 3, 1.5, 1.5, wall);
  oven(0.5, 1, 0, 2, 1.5, 0.5, wall);
  // The front, cut by the mouth.
  for (const [x, w, z] of [
    [0, 3, 2],
    [0.5, 2, 2.5],
  ]) {
    oven(x, 1, z, 1 - x, 1.5, 0.5, wall);
    oven(2, 1, z, x + w - 2, 1.5, 0.5, wall);
    oven(1, 2, z, 1, 0.5, 0.5, wall);
  }
  oven(1, 1, 2, 1, 1, 0.5, wood);
  oven(0.5, 2.5, 0.5, 2, 0.5, 2, wall);
  oven(1, 3, 1, 1, 0.5, 1, wall);
  for (const [x, z] of [
    [-5, 4.5],
    [6.5, 2],
  ])
    olla(at(box, x * voxel, 0, z * voxel));
}

// A clay water jar on quarter-voxel cells, three quarters of a metre tall.
function olla(box: Box) {
  const cell = lattice(box, voxel / 4);
  const clay = palette.rust;
  cell(-1, 0, -1, 1, 1, 1, clay);
  cell(-2, 1, -2, 2, 4, 2, clay);
  cell(-1, 4, -1, 1, 6, 1, clay);
}

// Banded mesas and buttes stand behind a spring-fed oasis on a floor of low
// dunes. Fan palms ring the pool, and an adobe house with a small irrigated
// plot stands on firm ground beside it.
export function buildDesert({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const extent = sceneExtent(density, model, 108, [28, 20]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  const pool = {
    x: Math.round(2 + 6 * random()),
    z: Math.round(5 + 4 * random()),
    rx: 5 + random(),
    rz: 2.5 + random(),
  };
  const phase = random() * Math.PI * 2;
  const poolEdge = (x: number, z: number) => {
    const angle = Math.atan2((z - pool.z) / pool.rz, (x - pool.x) / pool.rx);
    const edge = 1 + 0.15 * Math.sin(3 * angle + phase);
    return Math.hypot((x - pool.x) / pool.rx, (z - pool.z) / pool.rz) - edge;
  };
  const fromPool = (x: number, z: number) => Math.hypot((x - pool.x) / 1.4, z - pool.z);
  // A mesa field: high ground gathers behind the oasis and falls away
  // toward the camera, in bands that each end in a cliff.
  const mesa = (x: number, z: number) =>
    relief(x / 1.6 + 50, z / 1.6 - 20) +
    0.5 * smooth(-z, -8, 18) -
    0.7 * smooth(z, 4, 14) -
    0.6 * (1 - smooth(fromPool(x, z), 9, 20));
  // The mesas are bedded rock, which weathers. Erosion roughens the cliff
  // lines between tiers.
  const tiers = (x: number, z: number) => {
    const m = mesa(x, z) + 0.05 * relief(4 * x - 31, 4 * z + 17);
    return [0.1, 0.16, 0.22, 0.3].filter(t => m > t).length;
  };
  const bedrock = (x: number, z: number) => {
    const count = tiers(x, z);
    return count ? count * 2 * stratum + Math.max(0, relief(x * 1.7, z * 1.7)) : 0;
  };
  const weathered = weatheredLand(seed, radius + 2, bedrock, (x, z) => poolEdge(x, z) < 0);
  // Rolling dunes lie across the open floor in broad swells along the zero
  // contours of noise stretched across the wind. Each rises gently on its
  // windward side and drops more steeply in its lee, and grows taller where
  // a slower field of noise gathers the sand.
  const dune = (x: number, z: number) => {
    if (tiers(x, z)) return 0;
    const across = 0.94 * x + 0.34 * z,
      along = 0.94 * z - 0.34 * x;
    const n = relief(0.8 * across + 9, 0.3 * along - 3);
    const crest = THREE.MathUtils.clamp(n < 0 ? 1 + n / 0.6 : 1 - n / 0.15, 0, 1);
    return (1 + 3 * smooth(relief(x / 2 + 40, z / 2 + 13), -0.3, 0.3)) * crest * smooth(fromPool(x, z), 6, 12);
  };
  const natural = cachedLattice((x, z) => {
    const edge = poolEdge(x, z);
    if (edge < 0) return edge < -0.35 ? -1 : -0.5;
    return 0.5 + Math.round(2 * Math.max(0, weathered.height(x, z) + dune(x, z))) / 2;
  }, radius + 2);
  const wet = (x: number, z: number) => natural(x, z) < 0;
  const greenery = (x: number, z: number) => poolEdge(x, z) < 1.1 + 0.4 * relief(x * 2, z * 2);

  // The house stands on level ground a few cells from the pool.
  // Widen the search until firm ground turns up.
  const houseSite = (reach: number) =>
    findSite(pool.x - reach - 8, pool.x + reach, pool.z - reach - 2, pool.z + reach, 1, (x, z) => {
      const range = footprintRange(
        natural,
        x,
        z,
        [-3, 3],
        [-2, 3],
        (cx, cz, h) => h < 0.5 || h > 2 || greenery(cx, cz),
      );
      if (!range) return Infinity;
      return (range.high - range.low) * 8 + Math.abs(Math.hypot((x - pool.x) / 1.4, z - pool.z) - 7);
    });
  const house = houseSite(6) ?? houseSite(12) ?? houseSite(20) ?? houseSite(32)!;
  const floor = natural(house.x, house.z + 2);
  const elevation = (x: number, z: number) =>
    Math.abs(x - house.x) <= 3 && z >= house.z - 2 && z <= house.z + 2 ? floor : natural(x, z);
  const cell = nearestCell(elevation);

  const batch = voxelBatch();
  const { box } = batch;
  const land = landColumns(batch, { model, bounds });
  // Each band up the mesas keeps its own layer.
  const rock = strata(batch, bands, stratum, 0, Infinity);
  const clear = clearings();
  adobe(at(box, house.x, floor, house.z));
  clear.circle(house, 4);

  // Start at the doorstep. Where the pool is behind the house, walk
  // around the oven and shade structure to reach it.
  const door = { x: house.x - 1, z: house.z + 2 };
  const trail = terrainTrail(
    elevation,
    (x, z) => !wet(x, z) && (Math.abs(x - house.x) > 2 || Math.abs(z - house.z) > 1),
  );
  // The path ends on the dry margin of the pool nearest the house.
  const landing = findSite(pool.x - 8, pool.x + 8, pool.z - 6, pool.z + 6, 1, (x, z) =>
    !wet(x, z) && [wet(x + 1, z), wet(x - 1, z), wet(x, z + 1), wet(x, z - 1)].some(Boolean)
      ? Math.hypot(x - door.x, z - door.z)
      : Infinity,
  );
  if (landing)
    trail.tryRoute([
      [door.x, door.z],
      [landing.x, landing.z],
    ]);
  clear.add(trail.near);

  // Keep all three irrigated rows together on a level patch beside the
  // walk to water. Leave a strip of bank for tending the crops.
  const plot = findSite(pool.x - 14, pool.x + 14, pool.z - 10, pool.z + 10, 1, (x, z) => {
    const ground = footprintRange(
      elevation,
      x,
      z,
      [-2, 2],
      [-1, 1],
      (px, pz, h) =>
        h < 0.5 ||
        h > 2 ||
        Math.abs(px) >= radiusX ||
        Math.abs(pz) >= radiusZ ||
        clear.covers(px, pz) ||
        poolEdge(px, pz) < 0.12,
    );
    if (!ground || ground.high !== ground.low) return Infinity;
    return (
      Math.hypot(x - house.x, z - house.z) +
      Math.abs(fromPool(x, z) - 6) +
      (landing ? Math.hypot(x - landing.x, z - landing.z) : 0)
    );
  });
  if (plot) clear.add((x, z) => Math.abs(x - plot.x) <= 3 && Math.abs(z - plot.z) <= 2);

  const plant = treePlanter(box, designs, seed);
  eachCell(extent, random, (x, z, chance, sapling) => {
    const path = trail.height(x, z);
    const h = path ?? cell(x, z);
    // Rock rises above two units; dunes alone do not make cliffs.
    if (path === undefined && poolEdge(x, z) >= 0 && weathered.height(x, z) > 1.5) {
      // Cliffs show their strata from the ground up.
      land.solid(x, z, 0, palette.stone);
      rock(x, z, 0, h, crust);
      return;
    }
    const color =
      h < 0
        ? palette.mud
        : path !== undefined
          ? palette.tan
          : plot && Math.abs(x - plot.x) <= 2 && Math.abs(z - plot.z) <= 1
            ? (z - plot.z) % 2
              ? palette.soil
              : oasis
            : greenery(x, z)
              ? oasis
              : weathered.rocky(x, z, natural)
                ? palette.stone
                : h > 0.5
                  ? crust
                  : palette.sand;
    land.cell(x, z, h, color, { water: h < 0 ? 0 : undefined, bedrock: h - 1.5, solid: true });
    // Fan palms crowd the spring and thin out across the green.
    if (h < 0.5 || !greenery(x, z) || clear.covers(x, z) || Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1)
      return;
    const near = poolEdge(x, z);
    if (chance < 0.45 - 0.3 * near) plant(x, h, z, "palm", sapling < 0.3, fanPalm);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    focus: new THREE.Vector3(house.x, floor, house.z),
    bounds,
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 1),
  };
}
