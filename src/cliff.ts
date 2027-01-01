import * as THREE from "three";
import { besideAny } from "./cells";
import { clearings } from "./clearings";
import { placeCottage } from "./cottage";
import { designNames, designsFor } from "./designs";
import { waterLevels } from "./falls";
import { farmland, livestock } from "./fences";
import { dinghyOffshore } from "./boats";
import type { GenerateOptions, Generated } from "./landscape";
import { lighthouse } from "./lighthouse";
import { grassShade, palette } from "./palette";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, strata, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { at, glowBatch, voxelBatch } from "./voxels";
import { cardsFor } from "./variety";
import { gullsInFlight } from "./waterbirds";
import { riverDepthMap } from "./water";
import { windmillAtRest } from "./windmill";

// Each band of cliff rock is a voxel deep.
const stratum = 1;
const floor = -4;

// The line of a coast, in voxels at a density of 1, with the sea toward +z.
type CoastForm = {
  // How far the land reaches at `x`, measured from the point.
  shore: (x: number) => number;
  // Rises and dips along the cliff top.
  top: (x: number) => number;
  // Stacks standing in the sea, about the point.
  stacks: { x: number; z: number; r: number; top: number }[];
  // A round bay the sea has worn behind the shore, with sand at its head.
  bay?: { x: number; z: number; r: number };
  // A wall of rock standing out along the shore, about the point, with a
  // hole the sea has cut through it.
  arch?: { left: number; back: number; front: number; hole: [number, number] };
};

function coastForm(plan: string, random: () => number): CoastForm {
  function between(a: number, b: number) {
    return a + random() * (b - a);
  }
  function bump(x: number, at: number, width: number) {
    return Math.exp(-(((x - at) / width) ** 2));
  }
  function level() {
    return 0;
  }
  switch (plan) {
    // A round bay behind a narrow mouth, worn into softer rock, with a
    // beach at its head, as at Lulworth.
    case "cove": {
      const r = between(8.5, 9.5);
      return {
        shore: d => 15 + 1.2 * Math.sin(d / 6),
        top: level,
        stacks: [],
        bay: { x: between(-14, -12.5), z: 17 - r, r },
      };
    }
    // A wall of rock reaches along the shore from the point, holed by the
    // sea, as at Durdle Door.
    case "arch": {
      const reach = between(14, 16);
      const left = between(-18, -16);
      return {
        shore: d => 3 + 2 * Math.sin(d / 8) + reach * bump(d, 1, 6.5),
        top: level,
        stacks: [{ x: left - 3.5, z: -3, r: 1.5, top: 3 }],
        arch: { left, back: -5, front: -1.8, hole: [left + 3, left + 8.5] },
      };
    }
    // A long line of chalk stacks marching out from a narrow point, as at
    // the Needles.
    case "needles": {
      const reach = between(15, 18);
      const lean = between(-1.4, -0.8);
      return {
        shore: d => 3 + 2 * Math.sin(d / 9) + reach * bump(d, 0, 5),
        top: d => 2 * bump(d, 0, 9),
        stacks: [0, 1, 2, 3, 4].map(i => ({
          x: lean * (3 + 3.4 * i) + between(-0.4, 0.4),
          z: 3 + 1.6 * i,
          r: between(1.3, 2) - 0.12 * i,
          top: Math.round(2 * (7.5 - 1.2 * i + random())) / 2,
        })),
      };
    }
    // High cliffs along a straight shore, their tops rising and dipping
    // where old valleys are cut short, as at the Seven Sisters.
    case "sisters": {
      const phase = random() * Math.PI * 2;
      return {
        shore: d => 13 + 1.2 * Math.sin(d / 5),
        top: d => {
          const swell = 3 + 3.2 * Math.cos(d / 3.6 + phase) + 1.5 * Math.sin(d / 9 + phase);
          return swell * (1 - THREE.MathUtils.smoothstep(Math.abs(d), 110, 130));
        },
        stacks: [],
      };
    }
    // A blunt headland between small bays, with stacks off its point.
    default: {
      const phase = random() * Math.PI * 2;
      const reach = between(14, 18);
      return {
        shore: d => 4 + 3 * Math.sin(d / 9 + phase) + reach * bump(d, 0, 7),
        top: level,
        stacks: [-1, 0, 1].map(side => ({
          x: side * between(3, 6),
          z: between(3, 6) + (side ? 0 : 2),
          r: between(1, 1.9),
          top: 2 + Math.round(4 * random()) / 2,
        })),
      };
    }
  }
}

// A grassy headland ends in banded sea cliffs, with a lighthouse on its
// point and the keeper's cottage behind it. A lane leads inland past
// wind-thinned woods. The cards shape the coast and set what stands on it.
export function buildCliff({
  seed,
  model,
  density,
  designs = designsFor(seed),
  cards = cardsFor("cliff", seed)!,
}: GenerateOptions): Generated {
  const { plan, feature } = cards;
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  // Reach past the haze on both sides, so the coast runs out of the frame.
  const extent = sceneExtent(density, model, 160, [36, 26]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The sea lies toward +z. The headland reaches out toward it from a
  // coast of small bays.
  const pointX = Math.round((random() - 0.5) * 12 * density);
  const form = coastForm(plan, random);
  // Distance along the coast from the point, as the form measures it.
  function alongCoast(x: number) {
    return (x - pointX) / density;
  }
  function coastZ(x: number) {
    return density * form.shore(alongCoast(x)) + 2 * relief(x * 2, 17);
  }
  const { bay } = form;
  const bayX = bay ? pointX + bay.x * density : 0,
    bayZ = bay ? bay.z * density : 0;
  function fromBay(x: number, z: number) {
    return bay ? Math.hypot(x - bayX, z - bayZ) - bay.r * density + relief(x * 3, z * 3) : Infinity;
  }
  const { arch } = form;
  const pointZ = coastZ(pointX);
  // Distance into the wall of rock that carries an arch, negative outside it.
  function inWall(x: number, z: number) {
    if (!arch) return -Infinity;
    const out = (z - pointZ) / density;
    const d = alongCoast(x);
    return density * Math.min(d - arch.left, 1 - d, out - arch.back, arch.front - out) + 0.6 * relief(x * 4, z * 4);
  }
  // Distance to the sea, negative in it. In a vista the land also ends in
  // cliffs a little inside the edge, so the sea surrounds it.
  function seaward(x: number, z: number) {
    const edge = model ? Infinity : radius - Math.max(Math.abs(x), Math.abs(z)) - 6;
    return Math.min(Math.max(coastZ(x) - z, inWall(x, z)), fromBay(x, z), edge);
  }
  // Sand gathers at the head of a bay, sheltered from the waves.
  function onBeach(x: number, z: number) {
    const inland = fromBay(x, z);
    return inland > 0 && inland < 5 && z < bayZ - 2;
  }
  // Stacks stand off the point, where the sea has cut through old arches.
  const stacks = form.stacks.map(stack => ({
    ...stack,
    x: Math.round(pointX + stack.x * density),
    z: Math.round(pointZ + stack.z * density),
  }));
  // The roof of the arch, over open water.
  const archRoof = 3.5;
  function underArch(x: number, z: number) {
    return !!arch && alongCoast(x) > arch.hole[0] && alongCoast(x) < arch.hole[1] && inWall(x, z) > 0 && coastZ(x) < z;
  }

  function natural(x: number, z: number): number {
    const sea = seaward(x, z);
    if (sea <= 0) {
      for (const s of stacks) {
        const d = Math.hypot(x - s.x, z - s.z);
        if (d <= s.r) return s.top - (d > s.r - 0.6 ? 1 : 0);
      }
      // The sea floor shelves away from the cliff foot in whole layers.
      return -1 - Math.min(3, Math.floor(-sea / 2) / 2);
    }
    if (onBeach(x, z)) return 0.5;
    // A wave-cut shelf of bare rock runs along the cliff foot.
    if (sea < 1.2 && inWall(x, z) <= 0) return 0.5;
    const top = weathered.height(x, z);
    return Math.max(4, Math.round(top * 2) / 2);
  }
  // The grass rises inland from the cliff top toward low hills behind.
  function downs(x: number, z: number) {
    const back = THREE.MathUtils.clamp((coastZ(x) - z) / (40 * density), 0, 1);
    return 5 + 5 * back + 2.5 * relief(x, z) + form.top(alongCoast(x)) * (1 - 0.8 * back);
  }
  // The sea keeps the cliffs sheer, carrying off what falls from them, so
  // the land weathers only behind their tops.
  const weathered = weatheredLand(seed, radius + 2, downs, (x, z) => seaward(x, z) < 4);
  let elevation = nearestCell(cachedLattice(natural, radius + 10));
  function wet(x: number, z: number) {
    return elevation(x, z) <= 0;
  }
  function dry(x: number, z: number) {
    return !wet(Math.round(x), Math.round(z));
  }
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1;
  }

  const batch = voxelBatch();
  const { box } = batch;
  const glow = glowBatch();
  const land = landColumns(batch, { model, bounds });
  // Each band keeps its own layer, so its cells merge into long runs.
  const rock = strata(batch, [palette.stone, palette.darkStone, palette.paleStone], stratum, floor, Infinity);
  const soil = batch.terrainLayer(),
    turf = batch.terrainLayer();
  const clear = clearings();

  // The lighthouse stands near the point, a few cells back from the edge,
  // on level ground. Its door faces inland.
  // Widen the search along the cliff and inland until level ground turns up.
  const tip = Math.floor(coastZ(pointX));
  function lightSite(reach: number) {
    return findSite(pointX - reach, pointX + reach, tip - 6 - reach, tip, 1, (x, z) => {
      if (!inBounds(x, z)) return Infinity;
      const range = footprintRange(elevation, x, z, [-2, 2], [-2, 2], (cx, cz) => seaward(cx, cz) < 2);
      if (!range || range.high - range.low > 0.5) return Infinity;
      return (range.high - range.low) * 6 + Math.abs(seaward(x, z) - 5) + Math.abs(x - pointX) * 0.3;
    });
  }
  const light = lightSite(8) ?? lightSite(16) ?? lightSite(32)!;
  const lightFloor = footprintRange(elevation, light.x, light.z, [-1, 1], [-1, 1])!.high;
  lighthouse(at(box, light.x, lightFloor, light.z, 2), at(glow.box, light.x, lightFloor, light.z, 2));
  const lightDoor = { x: light.x, z: light.z - 2 };
  function lightBase(x: number, z: number) {
    return Math.abs(x - light.x) <= 1.5 && Math.abs(z - light.z) <= 1.5;
  }
  clear.circle(light, 4);

  // The keeper's cottage takes a level shelf a short walk inland.
  const home = placeCottage(
    box,
    elevation,
    { left: light.x - 16, right: light.x + 16, back: light.z - 20, front: light.z - 6 },
    designs.cottage,
    (x, z) => {
      function reject(cx: number, cz: number) {
        return seaward(cx, cz) < 3 || !inBounds(cx, cz);
      }
      if (!footprintRange(elevation, x, z, [-3, 3], [-2, 3], reject)) return Infinity;
      return Math.abs(Math.hypot(x - light.x, z - light.z) - 10) * 0.2;
    },
    clear,
    2,
  )!;
  const { door, footprint: homeFootprint } = home;
  elevation = home.level(elevation);

  const occupied = [lightBase, homeFootprint];

  // A path joins the cottage door to the lighthouse, and a lane leads
  // inland from the cottage.
  const trail = terrainTrail(
    elevation,
    (x, z) => dry(x, z) && seaward(x, z) >= 2 && inBounds(x, z) && !occupied.some(footprint => footprint(x, z)),
  );
  trail.tryRoute([
    [door.x, door.z],
    [lightDoor.x, lightDoor.z],
  ]);
  const laneEnd = Math.round(Math.max(-radiusZ + 3, door.z - 30 * density));
  trail.tryRoute([
    [door.x, door.z],
    [door.x - Math.round(4 * density), Math.round((door.z + laneEnd) / 2)],
    [door.x - Math.round(2 * density), laneEnd],
  ]);
  clear.add(trail.near);

  // The windmill, houses and fields of the clifftop stand on gentle ground
  // where the opening view takes them in.
  const inView = { left: light.x - 26, right: light.x + 26, back: light.z - 34, front: light.z + 4 };
  function open(x: number, z: number) {
    return inBounds(x, z) && seaward(x, z) >= 5 && !clear.covers(x, z);
  }
  const chimneys = [home.chimney];
  // A track from a door to the nearest tread of the lane.
  function joinLane(from: { x: number; z: number }) {
    const near = trail
      .cells()
      .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
    if (near[0])
      trail.tryRoute([
        [from.x, from.z],
        [near[0].x, near[0].z],
      ]);
  }
  if (feature === "windmill") {
    const mill = findSite(inView.left, inView.right, inView.back, inView.front, 1, (x, z) => {
      const range = footprintRange(elevation, x, z, [-2, 2], [-2, 3], (px, pz) => !open(px, pz));
      if (!range || range.high - range.low > 0.5) return Infinity;
      return Math.abs(Math.hypot(x - light.x, z - light.z) - 15) - range.high;
    });
    if (mill) {
      const base = footprintRange(elevation, mill.x, mill.z, [-1, 1], [-1, 1])!.high;
      windmillAtRest(at(box, mill.x, base, mill.z));
      occupied.push((x, z) => Math.abs(x - mill.x) <= 1.5 && Math.abs(z - mill.z) <= 1.5);
      clear.circle(mill, 4.5);
      joinLane({ x: mill.x, z: mill.z + 2 });
    }
  }
  if (feature === "hamlet") {
    for (let i = 1; i < 5; i++) {
      const house = placeCottage(
        box,
        elevation,
        inView,
        (designs.cottage + i) % designNames.cottage.length,
        (x, z) => {
          if (!footprintRange(elevation, x, z, [-3, 3], [-2, 3], (px, pz) => !open(px, pz))) return Infinity;
          return 0.5 * Math.hypot(x - home.x, z - home.z);
        },
        clear,
        2,
      );
      if (!house) continue;
      elevation = house.level(elevation);
      occupied.push(house.footprint);
      chimneys.push(house.chimney);
      joinLane(house.door);
    }
  }
  const lane = trail.cells();
  const farm = farmland(box, elevation, lane, seed, [home], (x, z) => !open(x, z), 1, {
    maxRise: 1,
    rise: 2,
    target: 0.3,
    anchor: 0.3,
  });
  if (feature === "pasture")
    for (const stock of [livestock.sheep(7), livestock.cattle(3), livestock.horses(2)]) {
      farm.field(inView, 3, light, stock);
    }
  clear.add((x, z) => farm.inField(x, z, 1));

  // A fleet sails past the point.
  if (feature === "fleet") {
    const harbour = harbourRandom(seed);
    const boats: { x: number; z: number; radius: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const boat = dinghyOffshore(
        box,
        {
          left: Math.max(-radiusX + 3, light.x - 22),
          right: Math.min(radiusX - 3, light.x + 22),
          back: light.z - 8,
          front: Math.min(radiusZ - 3, light.z + 20),
        },
        (x, z) => -elevation(Math.round(x), Math.round(z)),
        harbour,
        boats,
        () => [0.9, 0.4],
        () => 1,
        2.5,
        seed,
        boats.length,
      );
      if (boat) boats.push({ ...boat, radius: 5 });
    }
  }

  // Gulls wheel over the cliff edge and the sea below.
  gullsInFlight(
    box,
    {
      left: Math.max(-radiusX + 6, light.x - 60),
      right: Math.min(radiusX - 6, light.x + 60),
      back: Math.max(-radiusZ + 6, light.z - 60),
      front: Math.min(radiusZ - 6, light.z + 60),
    },
    elevation,
    (x, z) => {
      const edge = Math.abs(seaward(x, z));
      return edge < 6 && Math.hypot(x - light.x, z - light.z) > 6 ? 1 - edge / 6 : 0;
    },
    wildlife,
    4,
  );

  const plant = treePlanter(box, designs, seed);
  const sea = waterLevels(phase);
  // Woods cover about a tenth of the headland, thinning toward the windy edge.
  const cover = coverShare(
    (x, z) => relief(x + 41, z - 67) + 0.35 * THREE.MathUtils.smoothstep(seaward(x, z), 8 * density, 30 * density),
    radius,
    (x, z) => seaward(x, z) >= 4,
    0.1,
  );
  eachCell(extent, random, (x, z, chance, sapling) => {
    const path = trail.height(x, z);
    const h = path ?? farm.height(x, z) ?? elevation(x, z);
    if (wet(x, z)) {
      land.cell(x, z, h, palette.silt, { water: 0 });
      // Surf breaks white along the foot of the cliffs and the stacks.
      if (besideAny(x, z, dry)) sea.surf(x, z, 0);
      return;
    }
    // Rock shows in bands from the floor to the turf, so a cliff face
    // reads as strata. Each band merges with its neighbours.
    const rockTop = h > 1 ? h - 1 : h;
    if (underArch(x, z)) {
      land.cell(x, z, -1.5, palette.silt, { water: 0 });
      rock(x, z, archRoof, rockTop);
    } else rock(x, z, floor, rockTop);
    if (h <= 1) {
      turf(x, h - 0.25, z, 1, 0.5, 1, onBeach(x, z) ? palette.sand : h === 0.5 ? palette.paleStone : palette.stone);
      return;
    }
    soil(x, h - 0.75, z, 1, 0.5, 1, palette.soil);
    const color =
      path !== undefined
        ? palette.tan
        : weathered.rocky(x, z, elevation)
          ? palette.stone
          : grassShade((h - 4) / 10 + 0.25 * relief(x - 29, z + 47));
    turf(x, h - 0.25, z, 1, 0.5, 1, color, 0, path === undefined ? undefined : "path");
    const exposure = seaward(x, z);
    if (exposure < 4 || clear.covers(x, z) || Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1) return;
    plantStand(plant, x, h, z, cover(x, z), chance, () => sapling < 0.3);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    chimneys,
    extras: [glow.buildMesh(), sea.foam()],
    focus: new THREE.Vector3(light.x, lightFloor, light.z),
    bounds,
    depth: riverDepthMap((x, z) => (underArch(x, z) ? 1.5 : wet(x, z) ? -elevation(x, z) : 0), 2 * radius + 1),
  };
}
