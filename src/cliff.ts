import * as THREE from "three";
import { clearings } from "./clearings";
import { placeCottage } from "./cottage";
import { designsFor } from "./designs";
import { waterLevels } from "./falls";
import type { GenerateOptions, Generated } from "./landscape";
import { lighthouse } from "./lighthouse";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, strata, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { at, glowBatch, voxelBatch } from "./voxels";
import { gullsInFlight } from "./waterbirds";
import { riverDepthMap } from "./water";

// Each band of cliff rock is a terrain unit deep.
const stratum = 1;
const floor = -4;

// A grassy headland ends in banded sea cliffs, with a lighthouse on its
// point and the keeper's cottage behind it. Sea stacks stand off the point,
// and a lane leads inland past wind-thinned woods.
export function buildCliff({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  const extent = sceneExtent(density, model, 96, [36, 26]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The sea lies toward +z. The headland reaches out toward it from a
  // coast of small bays.
  const pointX = Math.round((random() - 0.5) * 12 * density);
  const reach = (14 + 4 * random()) * density,
    neck = 7 * density;
  const coastZ = (x: number) =>
    4 * density +
    3 * density * Math.sin(x / (9 * density) + phase) +
    reach * Math.exp(-(((x - pointX) / neck) ** 2)) +
    2 * relief(x * 2, 17);
  // Distance to the sea, negative in it. In a vista the land also ends in
  // cliffs a little inside the edge, so the sea surrounds it.
  const seaward = (x: number, z: number) => {
    const edge = model ? Infinity : radius - Math.max(Math.abs(x), Math.abs(z)) - 6;
    return Math.min(coastZ(x) - z, edge);
  };
  // Stacks stand off the point, where the sea has cut through old arches.
  const stacks = [0, 1, 2].map(i => {
    const side = i === 1 ? 0 : i === 0 ? -1 : 1;
    const x = Math.round(pointX + side * (3 + 3 * random()) * density);
    const tip = coastZ(x);
    return {
      x,
      z: Math.round(tip + (3 + 3 * random() + (side === 0 ? 2 : 0)) * density),
      r: 1 + 0.9 * random(),
      top: 2 + Math.round(4 * random()) / 2,
    };
  });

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
    // A wave-cut shelf of bare rock runs along the cliff foot.
    if (sea < 1.2) return 0.5;
    const top = weathered.height(x, z);
    return Math.max(4, Math.round(top * 2) / 2);
  }
  // The grass rises inland from the cliff top toward low hills behind.
  function downs(x: number, z: number) {
    const back = THREE.MathUtils.clamp((coastZ(x) - z) / (40 * density), 0, 1);
    return 5 + 5 * back + 2.5 * relief(x, z);
  }
  // The sea keeps the cliffs sheer, carrying off what falls from them, so
  // the land weathers only behind their tops.
  const weathered = weatheredLand(seed, radius + 2, downs, (x, z) => seaward(x, z) < 4);
  let elevation = nearestCell(cachedLattice(natural, radius + 10));
  const wet = (x: number, z: number) => elevation(x, z) <= 0;
  const shelf = (x: number, z: number) => !wet(x, z) && elevation(x, z) === 0.5;
  const dry = (x: number, z: number) => !wet(Math.round(x), Math.round(z));
  const inBounds = (x: number, z: number) => Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1;

  const batch = voxelBatch();
  const { box } = batch;
  const glow = glowBatch();
  const land = landColumns(batch, { model, bounds });
  const rock = strata(batch, [palette.stone, palette.darkStone, palette.paleStone], stratum, floor);
  const soil = batch.terrainLayer(),
    turf = batch.terrainLayer();
  const clear = clearings();

  // The lighthouse stands near the point, a few cells back from the edge,
  // on level ground. Its door faces inland.
  // Widen the search along the cliff and inland until level ground turns up.
  const tip = Math.floor(coastZ(pointX));
  const lightSite = (reach: number) =>
    findSite(pointX - reach, pointX + reach, tip - 6 - reach, tip, 1, (x, z) => {
      if (!inBounds(x, z)) return Infinity;
      const range = footprintRange(elevation, x, z, [-2, 2], [-2, 2], (cx, cz) => seaward(cx, cz) < 2);
      if (!range || range.high - range.low > 0.5) return Infinity;
      return (range.high - range.low) * 6 + Math.abs(seaward(x, z) - 5) + Math.abs(x - pointX) * 0.3;
    });
  const light = lightSite(8) ?? lightSite(16) ?? lightSite(32)!;
  const lightFloor = footprintRange(elevation, light.x, light.z, [-1, 1], [-1, 1])!.high;
  lighthouse(at(box, light.x, lightFloor, light.z, 2), at(glow.box, light.x, lightFloor, light.z, 2));
  const lightDoor = { x: light.x, z: light.z - 2 };
  const lightBase = (x: number, z: number) => Math.abs(x - light.x) <= 1.5 && Math.abs(z - light.z) <= 1.5;
  clear.circle(light, 4);

  // The keeper's cottage takes a level shelf a short walk inland.
  const home = placeCottage(
    box,
    elevation,
    { left: light.x - 16, right: light.x + 16, back: light.z - 20, front: light.z - 6 },
    designs.cottage,
    (x, z) => {
      const reject = (cx: number, cz: number) => seaward(cx, cz) < 3 || !inBounds(cx, cz);
      if (!footprintRange(elevation, x, z, [-3, 3], [-2, 3], reject)) return Infinity;
      return Math.abs(Math.hypot(x - light.x, z - light.z) - 10) * 0.2;
    },
    clear,
    2,
  )!;
  const { door, footprint: homeFootprint } = home;
  elevation = home.level(elevation);

  // A path joins the cottage door to the lighthouse, and a lane leads
  // inland from the cottage.
  const trail = terrainTrail(
    elevation,
    (x, z) => dry(x, z) && !shelf(x, z) && inBounds(x, z) && !lightBase(x, z) && !homeFootprint(x, z),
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

  // Gulls wheel over the cliff edge and the sea below.
  gullsInFlight(
    box,
    { left: -radiusX + 6, right: radiusX - 6, back: -radiusZ + 6, front: radiusZ - 6 },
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
    const h = path ?? elevation(x, z);
    if (wet(x, z)) {
      land.cell(x, z, h, palette.silt, { water: 0 });
      // Surf breaks white along the foot of the cliffs and the stacks.
      if ([dry(x + 1, z), dry(x - 1, z), dry(x, z + 1), dry(x, z - 1)].some(Boolean)) sea.surf(x, z, 0);
      return;
    }
    // Rock shows in bands from the floor to the turf, so a cliff face
    // reads as strata. Each band merges with its neighbours.
    const rockTop = h > 1 ? h - 1 : h;
    rock(x, z, floor, rockTop);
    if (h <= 1) {
      turf(x, h - 0.25, z, 1, 0.5, 1, h === 0.5 ? palette.paleStone : palette.stone);
      return;
    }
    soil(x, h - 0.75, z, 1, 0.5, 1, palette.soil);
    const color =
      path !== undefined
        ? palette.tan
        : weathered.rocky(x, z, elevation)
          ? palette.stone
          : grassShade((h - 4) / 10 + 0.25 * relief(x - 29, z + 47));
    turf(x, h - 0.25, z, 1, 0.5, 1, color);
    // Woods grow behind the headland, thinning toward the windy edge.
    const exposure = seaward(x, z);
    if (exposure < 4 || clear.covers(x, z) || Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1) return;
    plantStand(plant, x, h, z, cover(x, z), chance, () => sapling < 0.3);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    chimneys: [home.chimney],
    extras: [glow.buildMesh(), sea.foam()],
    focus: new THREE.Vector3(light.x, lightFloor, light.z),
    bounds,
    depth: riverDepthMap((x, z) => (wet(x, z) ? -elevation(x, z) : 0), 2 * radius + 1),
  };
}
