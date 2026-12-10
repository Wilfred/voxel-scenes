import * as THREE from "three";
import { cellKey } from "./cells";
import { clearings } from "./clearings";
import { designsFor } from "./designs";
import { swanPair, waterfowl } from "./waterbirds";
import { farmland } from "./fences";
import type { GenerateOptions, Generated, Turning } from "./landscape";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { boundsAround, cachedLattice, insideBounds, landColumns, nearestCell, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { plantStand, treePlanter } from "./trees";
import { appleTree, cart, cow, horse, mill, millAxle, millWheel, sheep, stall, villageYard } from "./village";
import { at, pivotMesh, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

export function buildMillpond({
  seed,
  model,
  density,
  designs = designsFor(seed),
  season = "harvest",
}: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  const pondX = 4 * density,
    pondZ = 2 * density;
  const wheelZ = -Math.round(4.8 * density),
    wheelX = -Math.round(7 * density);
  const millX = wheelX - 2.65;
  const radiusX = Math.ceil((model ? 32 : 86) * density),
    radiusZ = model ? Math.ceil(22 * density) : radiusX;

  // The wheel turns in a pit cut beside the mill wall, deep enough to
  // clear its paddles.
  const wheelPit = (x: number, z: number) => Math.abs(z - wheelZ) <= 1 && x >= wheelX - 1 && x <= wheelX;
  const elevation = cachedLattice((x, z) => {
    if (wheelPit(x, z)) return -1;
    const shoreline = Math.hypot((x - pondX) / 1.4, z - pondZ) - density * (9 + 1.2 * relief(x, z));
    // The headrace straightens at the wheel. Its tail empties into the pond.
    const bend = Math.max(0, wheelZ - 2 - z);
    const leatX = wheelX + Math.min(1, bend / 7) * (2.2 * Math.sin(bend * 0.14 + phase));
    const leat = Math.max(Math.abs(x - leatX) - 0.9, z - pondZ);
    const outletZ = pondZ + 1.5 * Math.sin((x - pondX) * 0.18 + phase);
    const outlet = Math.max(Math.abs(z - outletZ) - 1.1, pondX - x);
    const bank = Math.min(shoreline, leat, outlet);
    if (bank <= 0) return -0.5 - Math.min(2.5, Math.floor(-bank * 2) / 2);
    const rise = (7 + 7 * relief(x, z)) * (1 - Math.exp(-Math.max(0, bank - 3) / 16));
    return 0.5 + Math.round(rise * 2) / 2;
  }, radiusX + 1);
  const level = nearestCell(elevation);

  const batch = voxelBatch();
  const { box, buildMesh } = batch;
  const bounds = boundsAround(radiusX, radiusZ);
  const land = landColumns(batch, { model, bounds, seed, dry: (x, z) => elevation(x, z) > 0 });
  const clear = clearings();
  const millBox = at(box, millX, 0.5, wheelZ);
  mill(millBox);
  // The leat runs toward +z under the wheel, carrying its paddles downstream.
  const wheel: Turning = {
    part: pivotMesh(millWheel, new THREE.Vector3(millX, 0.5, wheelZ).add(millAxle)),
    axis: new THREE.Vector3(-1, 0, 0),
    perMinute: 1.5,
  };
  // Trees keep back from the mill and its wheel.
  clear.circle({ x: millX, z: wheelZ }, 5);
  const doorX = Math.round(millX - 1);
  const orchardX = doorX - Math.round(8 * density);
  const orchardZ = wheelZ + Math.round(6 * density);
  const trail = terrainTrail(elevation, (x, z) => elevation(x, z) > 0 && x <= doorX + 1);
  trail.route([
    [doorX, wheelZ + 2],
    [doorX - 3, wheelZ + 2],
    [orchardX, orchardZ],
    [orchardX - 3, orchardZ + 4],
  ]);
  clear.add(trail.near);
  const millFootprint = (x: number, z: number) => Math.abs(x - millX) <= 2.25 && Math.abs(z - wheelZ) <= 1.5;
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      Math.abs(x) <= radiusX &&
      Math.abs(z) <= radiusZ &&
      !millFootprint(x, z) &&
      !trail.has(Math.round(x), Math.round(z)),
  );
  clear.add((x, z) => yard.near(x, z, 1.5));
  yard.place(cart, doorX - 1, wheelZ + 3, 1.2, true);
  yard.place(stall, orchardX, orchardZ + 2, 1.1);
  // Reserve grazing fields beside the cart track: a paddock for horses by
  // the mill, a small one for sheep and a larger one for cattle. Each gate
  // occupies the bay nearest the track, the whole enclosure must fit on dry,
  // nearly level ground, and the farmland gathers near the mill and the other
  // fields.
  const fields = farmland(
    box,
    level,
    trail.cells(),
    seed,
    [{ x: millX, z: wheelZ }],
    (x, z, h) =>
      h <= 0 ||
      Math.abs(x) >= radiusX ||
      Math.abs(z) >= radiusZ ||
      millFootprint(x, z) ||
      trail.has(x, z) ||
      yard.near(x, z, 0.75),
    1,
    { maxRise: 0.5, rise: 8, target: 1, anchor: 0.3 },
  );
  fields.field(
    { left: -radiusX + 4, right: radiusX - 4, back: -radiusZ + 4, front: radiusZ - 4 },
    3,
    { x: doorX - 2, z: wheelZ + 6 },
    { draw: horse, count: 2, radius: 0.9 },
    0x7f4a7c15,
  );
  fields.field(
    { left: orchardX - 8, right: orchardX + 8, back: orchardZ + 2, front: orchardZ + 9 },
    2,
    { x: orchardX - 3, z: orchardZ + 4 },
    { draw: sheep, count: 2, radius: 0.65 },
    0x1b873593,
  );
  fields.field(
    { left: orchardX - 10, right: radiusX - 4, back: wheelZ - 4, front: radiusZ - 4 },
    3,
    { x: doorX + 2, z: wheelZ + 9 },
    { draw: cow, count: 3, radius: 0.8 },
    0x2545f491,
  );
  clear.add((x, z) => fields.inField(x, z, 1.5));

  const orchard = new Set<string>();
  for (let row = 0; row < Math.min(6, 2 + Math.floor(2 * density)); row++)
    for (let col = 0; col < 4; col++) {
      const x = orchardX - col * 3,
        z = orchardZ - row * 3;
      if (
        Math.abs(x) + 2 >= radiusX ||
        Math.abs(z) + 2 >= radiusZ ||
        fields.inField(x, z, 2.5) ||
        trail.near(x, z) ||
        yard.near(x, z, 1.2) ||
        elevation(x, z) < 0
      )
        continue;
      appleTree(at(box, x, elevation(x, z), z, random() < 0.5), season === "blossom");
      for (let dz = -3; dz <= 3; dz++)
        for (let dx = -3; dx <= 3; dx++) {
          if (dx * dx + dz * dz < 3.5 ** 2) orchard.add(cellKey(x + dx, z + dz));
        }
    }
  clear.add((x, z) => orchard.has(cellKey(x, z)));
  const ducks = waterfowl(box, pondX, pondZ, phase, (x, z) => -level(x, z), wildlife, Math.ceil(10 * density));
  swanPair(box, pondX, pondZ, (x, z) => -level(x, z), wildlife, Math.ceil(10 * density), ducks);
  const plant = treePlanter(box, designs, seed);
  for (let z = -radiusZ; z <= radiusZ; z++)
    for (let x = -radiusX; x <= radiusX; x++) {
      const path = trail.height(x, z),
        h = path ?? elevation(x, z);
      const bank = h < 0 ? palette.ground.riverbed : grassShade(h / 12 + 0.25 * relief(x - 29, z + 47));
      // Reeds grow in the shallows beside the bank, clear of the mill and its wheel.
      land.cell(x, z, h, path === undefined ? bank : palette.ground.path, {
        water: h < 0 ? 0 : undefined,
        reeds: Math.hypot(x - millX, z - wheelZ) > 5,
      });
      if (h <= 0 || !insideBounds(bounds, x, z, 1.5) || clear.covers(x, z)) continue;
      plantStand(plant, x, h, z, relief(x + 41, z - 67), random(), 0.4, () => random() < 0.23);
    }
  return {
    mesh: buildMesh(),
    extras: [wheel.part],
    turning: [wheel],
    routes: trail.routes,
    focus: new THREE.Vector3(millX, 1, wheelZ),
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * Math.max(radiusX, radiusZ) + 1),
    bounds,
  };
}
