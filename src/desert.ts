import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";
import * as THREE from "three";
import { halfBlocks, raised, range, shifted } from "./building";
import { besideAny, toPlot } from "./cells";
import { clearings } from "./clearings";
import { designNames, designsFor } from "./designs";
import type { GenerateOptions, Generated } from "./landscape";
import { palette } from "./palette";
import { seededRandom } from "./random";
import { findSite, footprintRange } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, landColumns, sceneExtent, strata, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { farmland, livestock } from "./fences";
import { treePlanter } from "./trees";
import { cardsFor } from "./variety";
import { at, lattice, voxelBatch, type Box } from "./voxels";
import { halfVoxel } from "./scale";
import { riverDepthMap } from "./water";

const smooth = THREE.MathUtils.smoothstep;
const { sandstone, rust, darkRust } = palette;
const crust = palette.sand;
const oasis = palette.lightGreen;
// Rock strata repeat up the cliffs in bands three voxels deep.
const bands = [sandstone, rust, crust, darkRust, rust];
const stratum = 3;
const fanPalm = designNames.palm.indexOf("Fan palm");

// A flat-roofed adobe house of two storeys stepped back, with projecting
// roof beams, parapets, a ladder to the roof and a shaded ramada beside it,
// a beehive oven in the yard and water jars by the walls.
// Its front keeps a one-voxel rhythm: the upper window stands over the
// door, and a beam stands over each opening and pier.
export function adobe(box: Box): void {
  const block = halfBlocks(box);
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
    olla(at(box, x * halfVoxel, 0, z * halfVoxel));
}

// A clay water jar on half-voxel cells, three quarters of a metre tall.
function olla(box: Box): void {
  const cell = lattice(box, 1 / 8);
  const clay = palette.rust;
  cell(-1, 0, -1, 1, 1, 1, clay);
  cell(-2, 1, -2, 2, 4, 2, clay);
  cell(-1, 4, -1, 1, 6, 1, clay);
}

// The high rock of a desert, as the ground its tiers of cliff cut into. It
// is measured from the pool, with the camera toward +z: rock stands where
// the value passes the lowest tier, and climbs a tier at each one after.
const rockTiers = [0.1, 0.16, 0.22, 0.3];

type Rock = { ground: (x: number, z: number) => number; dunes: number };

function rockForm(plan: string, relief: (x: number, z: number) => number, random: () => number): Rock {
  function between(a: number, b: number) {
    return a + random() * (b - a);
  }
  function rough(x: number, z: number) {
    return relief(x / 1.6 + 100, z / 1.6 - 40);
  }
  switch (plan) {
    // Lone buttes and spires stand far apart on an open plain, as in
    // Monument Valley.
    case "buttes": {
      const buttes = [
        { x: between(-48, -36), z: between(-40, -28), r: between(13, 16) },
        { x: between(-8, 4), z: between(-60, -48), r: between(10, 13) },
        { x: between(32, 44), z: between(-48, -32), r: between(12, 16) },
        { x: between(-88, -72), z: between(-80, -64), r: between(16, 22) },
        { x: between(48, 68), z: between(-104, -88), r: between(16, 22) },
        { x: between(-32, -16), z: between(-124, -108), r: between(18, 24) },
      ];
      return {
        dunes: 2,
        ground: (x, z) => {
          let ground = -1;
          for (const b of buttes) {
            const d = Math.hypot(x - b.x, z - b.z) + 5 * relief(x * 3, z * 3);
            ground = Math.max(ground, 0.1 + 0.0375 * (b.r - d));
          }
          return ground;
        },
      };
    }
    // A canyon winds back between two long walls, with the oasis at its
    // mouth.
    case "canyon": {
      const phase = random() * Math.PI * 2;
      function bend(z: number) {
        return 10 * Math.sin(z / 28 + phase) - 10 * Math.sin(phase) + 0.6 * z;
      }
      return {
        dunes: 1.2,
        ground: (x, z) => {
          const wall = Math.abs(x - bend(Math.min(0, z))) - 15 - 0.35 * Math.max(0, z + 16);
          return 0.1 + 0.025 * (wall - 5) + 0.25 * rough(2 * x, 2 * z) - 0.8 * smooth(z, 4, 24);
        },
      };
    }
    // A sea of tall dunes, with only a low outcrop of rock.
    case "dunes": {
      const [x0, z0] = [between(-48, 28), between(-68, -52)];
      return {
        dunes: 4,
        ground: (x, z) => 0.1 + 0.015 * (12 - Math.hypot((x - x0) / 1.7, z - z0) - 6 * relief(x * 3, z * 3)),
      };
    }
    // A mesa field: high ground gathers behind the oasis and falls away
    // toward the camera, in bands that each end in a cliff.
    default:
      return {
        dunes: 2,
        ground: (x, z) => rough(x, z) + 0.5 * smooth(-z, -16, 36) - 0.7 * smooth(z, 8, 28),
      };
  }
}

// Banded mesas and buttes stand behind a spring-fed oasis on a floor of low
// dunes. Fan palms ring the pool, and an adobe house with a small irrigated
// plot stands on firm ground beside it. The cards shape the rock and dunes
// and set what else stands round the pool.
export function buildDesert({
  seed,
  model,
  designs = designsFor(seed),
  cards = cardsFor("desert", seed)!,
}: GenerateOptions): Generated {
  const { plan, feature } = cards;
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const extent = sceneExtent(model, 216, [70, 50]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  const pool = {
    x: toPlot(4 + 12 * random()),
    z: toPlot(10 + 8 * random()),
    rx: 10 + 2 * random(),
    rz: 5 + 2 * random(),
  };
  const phase = random() * Math.PI * 2;
  function poolEdge(x: number, z: number) {
    const angle = Math.atan2((z - pool.z) / pool.rz, (x - pool.x) / pool.rx);
    const edge = 1 + 0.15 * Math.sin(3 * angle + phase);
    return Math.hypot((x - pool.x) / pool.rx, (z - pool.z) / pool.rz) - edge;
  }
  function fromPool(x: number, z: number) {
    return Math.hypot((x - pool.x) / 1.4, z - pool.z);
  }
  const form = rockForm(plan, relief, random);
  // The rock keeps back from the pool, whatever its form.
  function mesa(x: number, z: number) {
    return form.ground(x, z) - 0.6 * (1 - smooth(fromPool(x, z), 18, 40));
  }
  // The mesas are bedded rock, which weathers. Erosion roughens the cliff
  // lines between tiers.
  function tiers(x: number, z: number) {
    const m = mesa(x, z) + 0.05 * relief(4 * x - 62, 4 * z + 34);
    return rockTiers.filter(t => m > t).length;
  }
  function bedrock(x: number, z: number) {
    const count = tiers(x, z);
    return count ? count * 2 * stratum + Math.max(0, 2 * relief(x * 1.7, z * 1.7)) : 0;
  }
  const weathered = weatheredLand(seed, radius + 4, bedrock, (x, z) => poolEdge(x, z) < 0);
  // A grove follows the damp bed of a wash that wanders away from the pool.
  // The distance from its middle, counted beyond its ends.
  function fromWash(x: number, z: number) {
    if (feature !== "grove") return Infinity;
    const out = x - pool.x;
    const middle = pool.z + 5 * Math.sin(out / 10 + phase) - 5 * Math.sin(phase) - 0.18 * Math.abs(out);
    return Math.hypot(Math.max(0, Math.abs(out) - 52), z - middle);
  }
  function wash(x: number, z: number) {
    return fromWash(x, z) < 3.8 - 0.03 * Math.abs(x - pool.x) + 1.2 * relief(x * 3, z * 3);
  }
  // Rolling dunes lie across the open floor in broad swells along the zero
  // contours of noise stretched across the wind. Each rises gently on its
  // windward side and drops more steeply in its lee, and grows taller where
  // a slower field of noise gathers the sand.
  function dune(x: number, z: number) {
    if (tiers(x, z)) return 0;
    // Tall dunes keep further back from the pool.
    const open = smooth(fromPool(x, z), 6 * form.dunes, 12 * form.dunes) * smooth(fromWash(x, z), 4, 16);
    const across = 0.94 * x + 0.34 * z,
      along = 0.94 * z - 0.34 * x;
    const n = relief(0.8 * across + 18, 0.3 * along - 6);
    const crest = THREE.MathUtils.clamp(n < 0 ? 1 + n / 0.6 : 1 - n / 0.15, 0, 1);
    return form.dunes * (1 + 3 * smooth(relief(x / 2 + 80, z / 2 + 26), -0.3, 0.3)) * crest * open;
  }
  function layer(x: number, z: number, rock: number) {
    const edge = poolEdge(x, z);
    if (edge < 0) return edge < -0.35 ? -2 : -1;
    return 1 + Math.round(Math.max(0, rock + dune(x, z)));
  }
  const natural = cachedLattice((x, z) => layer(x, z, weathered.height(x, z)), radius + 4);
  function wet(x: number, z: number) {
    return natural(x, z) < 0;
  }
  function greenery(x: number, z: number) {
    return poolEdge(x, z) < 1.1 + 0.4 * relief(x * 2, z * 2) || (wash(x, z) && weathered.height(x, z) < 1);
  }

  // The house stands on level ground a few cells from the pool.
  // Widen the search until firm ground turns up.
  function houseSite(reach: number) {
    return findSite(pool.x - reach - 16, pool.x + reach, pool.z - reach - 4, pool.z + reach, 2, (x, z) => {
      const range = footprintRange(natural, x, z, [-6, 6], [-4, 6], (cx, cz, h) => h < 1 || h > 4 || greenery(cx, cz));
      if (!range) return Infinity;
      return (range.high - range.low) * 8 + Math.abs(fromPool(x, z) - 14);
    });
  }
  const house = houseSite(12) ?? houseSite(24) ?? houseSite(40) ?? houseSite(64)!;
  const floor = natural(house.x, house.z + 4);
  // A pueblo gathers more houses about the first.
  const houses = [{ ...house, floor }];
  if (feature === "pueblo")
    for (let i = 0; i < 3; i++) {
      const next = findSite(pool.x - 36, pool.x + 36, pool.z - 28, pool.z + 18, 2, (x, z) => {
        if (houses.some(h => Math.abs(x - h.x) < 16 && Math.abs(z - h.z) < 12)) return Infinity;
        const range = footprintRange(
          natural,
          x,
          z,
          [-6, 6],
          [-4, 6],
          (cx, cz, h) => h < 1 || h > 6 || greenery(cx, cz) || Math.abs(cx) >= radiusX || Math.abs(cz) >= radiusZ,
        );
        if (!range || range.high - range.low > 2) return Infinity;
        return (range.high - range.low) * 6 + Math.hypot(x - house.x, z - house.z);
      });
      if (next) houses.push({ ...next, floor: natural(next.x, next.z + 4) });
    }
  function elevation(x: number, z: number) {
    return houses.find(h => Math.abs(x - h.x) <= 6 && Math.abs(z - h.z) <= 4)?.floor ?? natural(x, z);
  }
  const cell = nearestPlot(elevation);

  const batch = voxelBatch();
  const { box } = batch;
  const land = landColumns(batch, { model, bounds });
  const rock = strata(batch, bands, stratum, 0);
  const clear = clearings();
  for (const h of houses) {
    adobe(at(box, h.x, h.floor, h.z));
    clear.circle(h, 8);
  }

  // Start at the doorstep. Where the pool is behind the house, walk
  // around the oven and shade structure to reach it.
  const door = { x: house.x - 2, z: house.z + 4 };
  const trail = terrainTrail(
    elevation,
    (x, z) => !wet(x, z) && houses.every(h => Math.abs(x - h.x) > 4 || Math.abs(z - h.z) > 2),
  );
  // The path ends on the dry margin of the pool nearest the house.
  const landing = findSite(pool.x - 16, pool.x + 16, pool.z - 12, pool.z + 12, 2, (x, z) =>
    !wet(x, z) && besideAny(x, z, wet) ? Math.hypot(x - door.x, z - door.z) : Infinity,
  );
  if (landing)
    trail.tryRoute([
      [door.x, door.z],
      [landing.x, landing.z],
    ]);
  for (const h of houses.slice(1))
    trail.tryRoute([
      [h.x - 2, h.z + 4],
      [door.x, door.z],
    ]);
  clear.add(trail.near);

  // Keep all three irrigated rows together on a level patch beside the
  // walk to water. Leave a strip of bank for tending the crops.
  const garden = findSite(pool.x - 28, pool.x + 28, pool.z - 20, pool.z + 20, 2, (x, z) => {
    const ground = footprintRange(
      elevation,
      x,
      z,
      [-4, 4],
      [-2, 2],
      (px, pz, h) =>
        h < 1 ||
        h > 4 ||
        Math.abs(px) >= radiusX ||
        Math.abs(pz) >= radiusZ ||
        clear.covers(px, pz) ||
        poolEdge(px, pz) < 0.12,
    );
    if (!ground || ground.high !== ground.low) return Infinity;
    return (
      Math.hypot(x - house.x, z - house.z) +
      Math.abs(fromPool(x, z) - 12) +
      (landing ? Math.hypot(x - landing.x, z - landing.z) : 0)
    );
  });
  if (garden) clear.add((x, z) => Math.abs(x - garden.x) <= 6 && Math.abs(z - garden.z) <= 4);

  // Horses and sheep stand in paddocks near the water.
  const paddocks = farmland(
    box,
    elevation,
    trail.cells(),
    seed,
    [house],
    (x, z, h) =>
      h < 1 || h > 6 || Math.abs(x) >= radiusX || Math.abs(z) >= radiusZ || clear.covers(x, z) || poolEdge(x, z) < 1.2,
    2,
    { maxRise: 1, rise: 2, target: 0.3, anchor: 0.3 },
  );
  if (feature === "paddocks") {
    const near = { left: pool.x - 36, right: pool.x + 36, back: pool.z - 24, front: pool.z + 12 };
    for (const stock of [livestock.horses(3), livestock.sheep(6), livestock.horses(2)])
      paddocks.field(near, 6, house, stock);
  }
  clear.add((x, z) => paddocks.inField(x, z, 2));

  const plant = treePlanter(box, designs, seed);
  const ground = blockHeights(
    (x, z) => trail.height(x, z) ?? paddocks.height(x, z) ?? cell(x, z),
    (x, z) => clear.occupied(x, z),
    (x, z) => layer(x, z, weathered.between(x, z)),
    radius + 4,
  );
  function drawBlock(x: number, z: number, trodden: boolean, crop?: number) {
    const h = ground(x, z);
    // Rock rises above three voxels; dunes alone do not make cliffs.
    if (!trodden && poolEdge(x, z) >= 0 && (weathered.between(x, z) > 3 || weathered.rocky(x, z, ground))) {
      // Cliffs show their strata from the ground up.
      land.solid(x, z, 0, palette.stone);
      rock(x, z, 0, h, crust);
      return;
    }
    const color = h < 0 ? palette.mud : trodden ? palette.tan : (crop ?? (greenery(x, z) ? oasis : palette.sand));
    land.block(x, z, h, color, { water: h < 0 ? 0 : undefined, bedrock: h - 3, solid: true });
  }
  eachCell(extent, random, (x, z, chance, sapling) => {
    const sown = garden && Math.abs(x - garden.x) <= 4 && Math.abs(z - garden.z) <= 2;
    const crop = sown ? ((z - garden.z) % 4 ? palette.soil : oasis) : undefined;
    eachBlock(x, z, (bx, bz) => drawBlock(bx, bz, trail.has(x, z), crop));
    const h = trail.height(x, z) ?? paddocks.height(x, z) ?? cell(x, z);
    if (!trail.has(x, z) && poolEdge(x, z) >= 0 && weathered.height(x, z) > 3) return;
    // Fan palms crowd the spring and thin out across the green.
    if (h < 1 || !greenery(x, z) || clear.covers(x, z) || Math.abs(x) >= radiusX - 2 || Math.abs(z) >= radiusZ - 2)
      return;
    // Palms stand in a loose line down a wash.
    const near = Math.min(0.8, poolEdge(x, z));
    if (chance < 0.45 - 0.3 * near) plant(x, rootHeight(ground, x, z), z, "palm", sapling < 0.3, fanPalm);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    focus: new THREE.Vector3(house.x, floor, house.z),
    bounds,
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 2),
  };
}
