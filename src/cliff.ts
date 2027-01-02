import * as THREE from "three";
import { besideAny, toPlot, plot } from "./cells";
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
import { cachedLattice, eachCell, landColumns, landLayer, sceneExtent, strata, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { at, glowBatch, voxelBatch } from "./voxels";
import { cardsFor } from "./variety";
import { gullsInFlight } from "./waterbirds";
import { riverDepthMap } from "./water";
import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";
import { windmillAtRest } from "./windmill";

// Each band of cliff rock is two voxels deep.
const stratum = 2;
const floor = -8;

// How many voxels each step of a coast's form spans.
const scale = 1.25;

// The line of a coast, in steps of `scale`, with the sea toward +z.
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
      const r = between(17, 19);
      return {
        shore: d => 30 + 2.4 * Math.sin(d / 12),
        top: level,
        stacks: [],
        bay: { x: between(-28, -25), z: 34 - r, r },
      };
    }
    // A wall of rock reaches along the shore from the point, holed by the
    // sea, as at Durdle Door.
    case "arch": {
      const reach = between(28, 32);
      const left = between(-36, -32);
      return {
        shore: d => 6 + 4 * Math.sin(d / 16) + reach * bump(d, 2, 13),
        top: level,
        stacks: [{ x: left - 7, z: -6, r: 3, top: 6 }],
        arch: { left, back: -10, front: -3.6, hole: [left + 6, left + 17] },
      };
    }
    // A long line of chalk stacks marching out from a narrow point, as at
    // the Needles.
    case "needles": {
      const reach = between(30, 36);
      const lean = between(-1.4, -0.8);
      return {
        shore: d => 6 + 4 * Math.sin(d / 18) + reach * bump(d, 0, 10),
        top: d => 4 * bump(d, 0, 18),
        stacks: [0, 1, 2, 3, 4].map(i => ({
          x: lean * (6 + 6.8 * i) + between(-0.8, 0.8),
          z: 6 + 3.2 * i,
          r: between(2.6, 4) - 0.24 * i,
          top: Math.round(15 - 2.4 * i + 2 * random()),
        })),
      };
    }
    // High cliffs along a straight shore, their tops rising and dipping
    // where old valleys are cut short, as at the Seven Sisters.
    case "sisters": {
      const phase = random() * Math.PI * 2;
      return {
        shore: d => 26 + 2.4 * Math.sin(d / 10),
        top: d => {
          const swell = 6 + 6.4 * Math.cos(d / 7.2 + phase) + 3 * Math.sin(d / 18 + phase);
          return swell * (1 - THREE.MathUtils.smoothstep(Math.abs(d), 220, 260));
        },
        stacks: [],
      };
    }
    // A blunt headland between small bays, with stacks off its point.
    default: {
      const phase = random() * Math.PI * 2;
      const reach = between(28, 36);
      return {
        shore: d => 8 + 6 * Math.sin(d / 18 + phase) + reach * bump(d, 0, 14),
        top: level,
        stacks: [-1, 0, 1].map(side => ({
          x: side * between(6, 12),
          z: between(6, 12) + (side ? 0 : 4),
          r: between(2, 3.8),
          top: Math.round(4 + 4 * random()),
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
  designs = designsFor(seed),
  cards = cardsFor("cliff", seed)!,
}: GenerateOptions): Generated {
  const { plan, feature } = cards;
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  // Reach past the haze on both sides, so the coast runs out of the frame.
  const extent = sceneExtent(model, 320, [90, 66]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The sea lies toward +z. The headland reaches out toward it from a
  // coast of small bays.
  const pointX = toPlot((random() - 0.5) * 30);
  const form = coastForm(plan, random);
  // Distance along the coast from the point, as the form measures it.
  function alongCoast(x: number) {
    return (x - pointX) / scale;
  }
  function coastZ(x: number) {
    return scale * form.shore(alongCoast(x)) + 4 * relief(x * 2, 34);
  }
  const { bay } = form;
  const bayX = bay ? pointX + bay.x * scale : 0,
    bayZ = bay ? bay.z * scale : 0;
  function fromBay(x: number, z: number) {
    return bay ? Math.hypot(x - bayX, z - bayZ) - bay.r * scale + 2 * relief(x * 3, z * 3) : Infinity;
  }
  const { arch } = form;
  const pointZ = coastZ(pointX);
  // Distance into the wall of rock that carries an arch, negative outside it.
  function inWall(x: number, z: number) {
    if (!arch) return -Infinity;
    const out = (z - pointZ) / scale;
    const d = alongCoast(x);
    return scale * Math.min(d - arch.left, 2 - d, out - arch.back, arch.front - out) + 1.2 * relief(x * 4, z * 4);
  }
  // Distance to the sea, negative in it. In a vista the land also ends in
  // cliffs a little inside the edge, so the sea surrounds it.
  function seaward(x: number, z: number) {
    const edge = model ? Infinity : radius - Math.max(Math.abs(x), Math.abs(z)) - 12;
    return Math.min(Math.max(coastZ(x) - z, inWall(x, z)), fromBay(x, z), edge);
  }
  // Sand gathers at the head of a bay, sheltered from the waves.
  function onBeach(x: number, z: number) {
    const inland = fromBay(x, z);
    return inland > 0 && inland < 10 && z < bayZ - 4;
  }
  // Stacks stand off the point, where the sea has cut through old arches.
  const stacks = form.stacks.map(stack => ({
    ...stack,
    x: toPlot(pointX + stack.x * scale),
    z: toPlot(pointZ + stack.z * scale),
  }));
  // The roof of the arch, over open water.
  const archRoof = 7;
  function underArch(x: number, z: number) {
    return !!arch && alongCoast(x) > arch.hole[0] && alongCoast(x) < arch.hole[1] && inWall(x, z) > 0 && coastZ(x) < z;
  }

  function layer(x: number, z: number, land: number): number {
    const sea = seaward(x, z);
    if (sea <= 0) {
      for (const s of stacks) {
        const d = Math.hypot(x - s.x, z - s.z);
        if (d <= s.r) return s.top - (d > s.r - 1.2 ? 2 : 0);
      }
      // The sea floor shelves away from the cliff foot in whole layers.
      return -2 - Math.min(6, Math.floor(-sea / 4));
    }
    if (onBeach(x, z)) return 1;
    // A wave-cut shelf of bare rock runs along the cliff foot.
    if (sea < 2.4 && inWall(x, z) <= 0) return 1;
    return Math.max(8, Math.round(land));
  }
  // The grass rises inland from the cliff top toward low hills behind.
  function downs(x: number, z: number) {
    const back = THREE.MathUtils.clamp((coastZ(x) - z) / 100, 0, 1);
    return 10 + 10 * back + 5 * relief(x, z) + form.top(alongCoast(x)) * (1 - 0.8 * back);
  }
  // The sea keeps the cliffs sheer, carrying off what falls from them, so
  // the land weathers only behind their tops.
  const weathered = weatheredLand(seed, radius + 4, downs, (x, z) => seaward(x, z) < 8);
  let elevation = nearestPlot(cachedLattice((x, z) => layer(x, z, weathered.height(x, z)), radius + 20));
  function wet(x: number, z: number) {
    return elevation(x, z) <= 0;
  }
  function dry(x: number, z: number) {
    return !wet(toPlot(x), toPlot(z));
  }
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX - 2 && Math.abs(z) <= radiusZ - 2;
  }

  const batch = voxelBatch();
  const { box } = batch;
  const glow = glowBatch();
  const land = landColumns(batch, { model, bounds });
  const rock = strata(batch, [palette.stone, palette.darkStone, palette.paleStone], stratum, floor);
  const soil = landLayer(batch),
    turf = landLayer(batch);
  const clear = clearings();

  // The lighthouse stands near the point, a few cells back from the edge,
  // on level ground. Its door faces inland.
  // Widen the search along the cliff and inland until level ground turns up.
  const tip = plot * Math.floor(coastZ(pointX) / plot);
  function lightSite(reach: number) {
    return findSite(pointX - reach, pointX + reach, tip - 12 - reach, tip, 2, (x, z) => {
      if (!inBounds(x, z)) return Infinity;
      const range = footprintRange(elevation, x, z, [-4, 4], [-4, 4], (cx, cz) => seaward(cx, cz) < 4);
      if (!range || range.high - range.low > 1) return Infinity;
      return (range.high - range.low) * 6 + Math.abs(seaward(x, z) - 10) + Math.abs(x - pointX) * 0.3;
    });
  }
  const light = lightSite(16) ?? lightSite(32) ?? lightSite(64)!;
  const lightFloor = footprintRange(elevation, light.x, light.z, [-2, 2], [-2, 2])!.high;
  lighthouse(at(box, light.x, lightFloor, light.z, 2), at(glow.box, light.x, lightFloor, light.z, 2));
  const lightDoor = { x: light.x, z: light.z - 4 };
  function lightBase(x: number, z: number) {
    return Math.abs(x - light.x) <= 3 && Math.abs(z - light.z) <= 3;
  }
  clear.circle(light, 8);

  // The keeper's cottage takes a level shelf a short walk inland.
  const home = placeCottage(
    box,
    elevation,
    { left: light.x - 32, right: light.x + 32, back: light.z - 40, front: light.z - 12 },
    designs.cottage,
    (x, z) => {
      function reject(cx: number, cz: number) {
        return seaward(cx, cz) < 6 || !inBounds(cx, cz);
      }
      if (!footprintRange(elevation, x, z, [-6, 6], [-4, 6], reject)) return Infinity;
      return Math.abs(Math.hypot(x - light.x, z - light.z) - 20) * 0.2;
    },
    clear,
    4,
  )!;
  const { door, footprint: homeFootprint } = home;
  elevation = home.level(elevation);

  const occupied = [lightBase, homeFootprint];

  // A path joins the cottage door to the lighthouse, and a lane leads
  // inland from the cottage.
  const trail = terrainTrail(
    elevation,
    (x, z) => dry(x, z) && seaward(x, z) >= 4 && inBounds(x, z) && !occupied.some(footprint => footprint(x, z)),
  );
  trail.tryRoute([
    [door.x, door.z],
    [lightDoor.x, lightDoor.z],
  ]);
  const laneEnd = toPlot(Math.max(-radiusZ + 6, door.z - 75));
  trail.tryRoute([
    [door.x, door.z],
    [door.x - 10, toPlot((door.z + laneEnd) / 2)],
    [door.x - 6, laneEnd],
  ]);
  clear.add(trail.near);

  // The windmill, houses and fields of the clifftop stand on gentle ground
  // where the opening view takes them in.
  const inView = { left: light.x - 52, right: light.x + 52, back: light.z - 68, front: light.z + 8 };
  function open(x: number, z: number) {
    return inBounds(x, z) && seaward(x, z) >= 10 && !clear.covers(x, z);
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
    const mill = findSite(inView.left, inView.right, inView.back, inView.front, 2, (x, z) => {
      const range = footprintRange(elevation, x, z, [-4, 4], [-4, 6], (px, pz) => !open(px, pz));
      if (!range || range.high - range.low > 1) return Infinity;
      return Math.abs(Math.hypot(x - light.x, z - light.z) - 30) - range.high;
    });
    if (mill) {
      const base = footprintRange(elevation, mill.x, mill.z, [-2, 2], [-2, 2])!.high;
      windmillAtRest(at(box, mill.x, base, mill.z));
      occupied.push((x, z) => Math.abs(x - mill.x) <= 3 && Math.abs(z - mill.z) <= 3);
      clear.circle(mill, 9);
      joinLane({ x: mill.x, z: mill.z + 4 });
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
          if (!footprintRange(elevation, x, z, [-6, 6], [-4, 6], (px, pz) => !open(px, pz))) return Infinity;
          return 0.5 * Math.hypot(x - home.x, z - home.z);
        },
        clear,
        4,
      );
      if (!house) continue;
      elevation = house.level(elevation);
      occupied.push(house.footprint);
      chimneys.push(house.chimney);
      joinLane(house.door);
    }
  }
  const lane = trail.cells();
  const farm = farmland(box, elevation, lane, seed, [home], (x, z) => !open(x, z), 2, {
    maxRise: 2,
    rise: 2,
    target: 0.3,
    anchor: 0.3,
  });
  if (feature === "pasture")
    for (const stock of [livestock.sheep(7), livestock.cattle(3), livestock.horses(2)]) {
      farm.field(inView, 6, light, stock);
    }
  clear.add((x, z) => farm.inField(x, z, 2));

  // A fleet sails past the point.
  if (feature === "fleet") {
    const harbour = harbourRandom(seed);
    const boats: { x: number; z: number; radius: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const boat = dinghyOffshore(
        box,
        {
          left: Math.max(-radiusX + 6, light.x - 44),
          right: Math.min(radiusX - 6, light.x + 44),
          back: light.z - 16,
          front: Math.min(radiusZ - 6, light.z + 40),
        },
        (x, z) => -elevation(toPlot(x), toPlot(z)),
        harbour,
        boats,
        () => [0.9, 0.4],
        () => 1,
        5,
        seed,
        boats.length,
      );
      if (boat) boats.push({ ...boat, radius: 10 });
    }
  }

  // Gulls wheel over the cliff edge and the sea below.
  gullsInFlight(
    box,
    {
      left: Math.max(-radiusX + 12, light.x - 120),
      right: Math.min(radiusX - 12, light.x + 120),
      back: Math.max(-radiusZ + 12, light.z - 120),
      front: Math.min(radiusZ - 12, light.z + 120),
    },
    elevation,
    (x, z) => {
      const edge = Math.abs(seaward(x, z));
      return edge < 12 && Math.hypot(x - light.x, z - light.z) > 12 ? 1 - edge / 12 : 0;
    },
    wildlife,
    4,
  );

  const plant = treePlanter(box, designs, seed);
  const sea = waterLevels(phase);
  // Woods cover about a tenth of the headland, thinning toward the windy edge.
  const cover = coverShare(
    (x, z) => relief(x + 82, z - 134) + 0.35 * THREE.MathUtils.smoothstep(seaward(x, z), 20, 75),
    radius,
    (x, z) => seaward(x, z) >= 8,
    0.1,
  );
  function planned(x: number, z: number) {
    return trail.height(x, z) ?? farm.height(x, z) ?? elevation(x, z);
  }
  const ground = blockHeights(
    planned,
    (x, z) => clear.occupied(x, z),
    (x, z) => layer(x, z, weathered.between(x, z)),
    radius + 4,
  );
  function drawBlock(x: number, z: number, trodden: boolean) {
    const h = ground(x, z);
    if (h <= 0) {
      land.block(x, z, h, palette.silt, { water: 0 });
      // Surf breaks white along the foot of the cliffs and the stacks.
      if (besideAny(x, z, (px, pz) => ground(px, pz) > 0, 1)) sea.surf(x, z, 0);
      return;
    }
    // Rock shows in bands from the floor to the turf, so a cliff face
    // reads as strata. Each band merges with its neighbours.
    const rockTop = h > 2 ? h - 2 : h;
    if (underArch(x, z)) {
      land.block(x, z, -3, palette.silt, { water: 0 });
      rock(x, z, archRoof, rockTop);
    } else rock(x, z, floor, rockTop);
    if (h <= 2) {
      turf(x, h - 0.5, z, 1, 1, 1, onBeach(x, z) ? palette.sand : h === 1 ? palette.paleStone : palette.stone);
      return;
    }
    soil(x, h - 1.5, z, 1, 1, 1, palette.soil);
    const color = trodden
      ? palette.tan
      : weathered.rocky(x, z, ground)
        ? palette.stone
        : grassShade((h - 8) / 20 + 0.25 * relief(x - 58, z + 94));
    turf(x, h - 0.5, z, 1, 1, 1, color, 0, trodden ? "path" : undefined);
  }
  eachCell(extent, random, (x, z, chance, sapling) => {
    eachBlock(x, z, (bx, bz) => drawBlock(bx, bz, trail.has(x, z)));
    if (wet(x, z) || planned(x, z) <= 2) return;
    const exposure = seaward(x, z);
    if (exposure < 8 || clear.covers(x, z) || Math.abs(x) >= radiusX - 2 || Math.abs(z) >= radiusZ - 2) return;
    plantStand(plant, x, rootHeight(ground, x, z), z, cover(x, z), chance, () => sapling < 0.3);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    chimneys,
    extras: [glow.buildMesh(), sea.foam()],
    focus: new THREE.Vector3(light.x, lightFloor, light.z),
    bounds,
    depth: riverDepthMap((x, z) => (underArch(x, z) ? 3 : wet(x, z) ? -elevation(x, z) : 0), 2 * radius + 2),
  };
}
