import * as THREE from "three";
import { cardinal } from "./cells";
import { clearings } from "./clearings";
import { buildCottage, cottageDoor } from "./cottage";
import { designsFor } from "./designs";
import { waterfowl } from "./waterbirds";
import { fallFoam, foamMesh, waterSheets } from "./falls";
import { fenceBuilder } from "./fences";
import type { GenerateOptions, Generated } from "./landscape";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { grassShade, palette } from "./palette";
import { cellNoise, seededRandom, wildlifeRandom } from "./random";
import { findSite, terraceCost } from "./sites";
import { boundsAround, cachedLattice, insideBounds, landColumns, nearestCell, terrainField } from "./terrain";
import { firewood } from "./trail-details";
import { terrainTrail } from "./trails";
import { plantStand, treePlanter } from "./trees";
import { sheep, villageYard } from "./village";
import { at, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

export function buildHillside({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  const drop = 3 + Math.floor(random() * 3) * 0.5;
  const lip = -2;
  // A vista reaches far enough to fill the frame, growing more slowly on
  // denser landscapes.
  const radius = Math.ceil(Math.min(108 * density, Math.max(108, 72 * density)));
  const radiusX = model ? Math.round(30 * density) : radius,
    radiusZ = model ? Math.round(20 * density) : radius;
  const batch = voxelBatch();
  const bounds = boundsAround(radiusX, radiusZ);
  const land = landColumns(batch, { model, bounds, seed, dry: (x, z) => bankDistance(x, z) >= 0 });
  const { box, buildMesh } = batch;
  const plantTree = treePlanter(box, designs, seed);
  const clear = clearings();

  function channel(z: number) {
    return 3 + 3.5 * Math.sin(z * 0.11 + phase) + 1.5 * Math.sin(z * 0.23);
  }
  function bankDistance(x: number, z: number) {
    const pool = 1.75 * Math.exp(-((z - lip - 3) ** 2) / 12);
    return Math.abs(x - channel(z)) - (1.8 + pool + 0.35 * Math.cos(z * 0.27));
  }
  // A low escarpment runs across the valley before the stream cuts into it.
  function shelf(x: number, z: number) {
    const crest = lip + Math.round(1.4 * Math.sin(x * 0.19 + phase));
    if (z <= crest) return drop;
    if (z <= crest + 2) return 1;
    return 0;
  }
  function landHeight(x: number, z: number) {
    const valley = Math.abs(x - 3) / 14;
    const floorWeight = Math.exp(-valley * valley);
    return 1 + shelf(x, z) * floorWeight + (8 + 9 * relief(x, z)) * (1 - floorWeight);
  }
  function bedrockHeight(x: number, z: number) {
    // Soil thins across coherent ribs of rock, including the escarpment face.
    const seam = relief(x + 76, z - 43);
    const cover = Math.max(0, 2.25 - 4.4 * seam - 0.65 * (shelf(x, z) - shelf(x, z + 1)));
    return Math.floor((landHeight(x, z) - cover) * 2) / 2;
  }

  const elevation = cachedLattice((x, z) => {
    const bank = bankDistance(x, z);
    const y = shelf(x, z);
    if (bank < 0) return y - 0.5 - Math.floor(-bank * 1.5) / 2;
    const bankHeight = y + 0.5 + 0.5 * bank;
    // The stream strips soil from its banks, leaving the more resistant rock standing.
    return Math.round(2 * Math.min(landHeight(x, z), Math.max(bankHeight, bedrockHeight(x, z)))) / 2;
  }, radius + 2);
  const level = nearestCell(elevation);

  // Find an existing shelf above the pool, with a level step at the door.
  const cabin = findSite(-14, -4, -12, -6, 1, (x, z) =>
    x > channel(z) - 6 ? Infinity : terraceCost(elevation, x, z, 1) + Math.hypot(x + 8, z + 8) * 0.35,
  )!;
  const { x: cabinX, z: cabinZ } = cabin;
  const doorX = cabinX + cottageDoor(designs.cottage);
  const pathX = Math.round(doorX);
  const floor = elevation(pathX, cabinZ + 2);
  const landingZ = lip - 1;
  let landingX = Math.floor(channel(landingZ));
  while (bankDistance(landingX, landingZ) < 0) landingX--;
  const trail = terrainTrail(elevation, (x, z) => z >= cabinZ + 2 && bankDistance(x, z) >= 0);
  trail.route([
    [pathX, cabinZ + 2],
    [landingX, landingZ],
  ]);
  clear.add(trail.near);
  const chimney = buildCottage(at(box, cabinX, floor, cabinZ), designs.cottage).add(
    new THREE.Vector3(cabinX, floor, cabinZ),
  );
  clear.circle(cabin, 3.5);
  // The stack spans exactly two cells. Both must support the cut ends,
  // outside the cottage walls and away from the walked route.
  const stack = findSite(cabinX - 3.5, cabinX + 3.5, cabinZ - 3, cabinZ + 3, 1, (x, z) => {
    if (Math.abs(x - cabinX) < 2.5 && Math.abs(z - cabinZ) < 2) return Infinity;
    for (const ox of [-0.5, 0.5]) {
      if (trail.has(x + ox, z) || bankDistance(x + ox, z) < 0) return Infinity;
    }
    return elevation(x - 0.5, z) === elevation(x + 0.5, z) ? Math.hypot(x - cabinX + 2.5, z - cabinZ) : Infinity;
  });
  if (stack) {
    firewood(box, stack.x, elevation(stack.x - 0.5, stack.z), stack.z);
    clear.circle(stack, 2);
  }
  const clearOfStack = (x: number, z: number, distance: number) =>
    !stack || Math.hypot(x - stack.x, z - stack.z) > distance;
  const approaches = trail.cells();
  const barrier = fenceBuilder(box, (x, z) => trail.height(Math.round(x), Math.round(z)) ?? level(x, z));
  for (const { x, z } of approaches) {
    const h = trail.height(x, z)!;
    for (const [dx, dz] of cardinal) {
      const nx = x + dx,
        nz = z + dz;
      if (trail.has(nx, nz) || h - elevation(nx, nz) < 1.5) continue;
      // Keep posts on the path shoulder, leaving the centre clear to walk.
      barrier.bay(
        x + dx * 0.375 - dz * 0.375,
        z + dz * 0.375 - dx * 0.375,
        x + dx * 0.375 + dz * 0.375,
        z + dz * 0.375 + dx * 0.375,
      );
    }
  }
  barrier.finish();
  const yards = placeOutbuildings(
    box,
    outbuildingsFor(density, ["store", "shelter"]),
    approaches,
    1,
    level,
    (x, z) =>
      bankDistance(x, z) > 1 &&
      Math.hypot(x - cabinX, z - cabinZ) > 3 &&
      !trail.has(Math.round(x), Math.round(z)) &&
      clearOfStack(x, z, 1.5),
  );
  clear.add(yards.near);
  clear.add(yards.onPath);
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      Math.abs(x) <= radiusX &&
      Math.abs(z) <= radiusZ &&
      bankDistance(x, z) > 0 &&
      Math.hypot(x - cabinX, z - cabinZ) > 2.5 &&
      !yards.near(x, z) &&
      !trail.near(Math.round(x), Math.round(z)) &&
      clearOfStack(x, z, 1),
  );
  clear.add((x, z) => yard.near(x, z, 1.5));
  yard.place(sheep, cabinX - 4, cabinZ + 5, 0.7, false, { random: wildlife });
  const poolDepth = (x: number, z: number) => {
    const cx = Math.round(x),
      cz = Math.round(z);
    return Math.abs(cx) <= radiusX && Math.abs(cz) <= radiusZ && shelf(cx, cz) === 0 ? -elevation(cx, cz) : 0;
  };
  waterfowl(box, channel(lip + 6), lip + 6, -0.7, poolDepth, wildlife);
  const bendZ = lip + Math.max(13, 14 * density);
  waterfowl(box, channel(bendZ), bendZ, 0.8, poolDepth, wildlife);

  // Each step of the stream keeps its own flat water level.
  const levels = new Map<number, ReturnType<typeof waterSheets>>();
  const falling = waterSheets();
  const spray = voxelBatch();
  for (let z = -radius; z <= radius; z++) {
    for (let x = -radius; x <= radius; x++) {
      // Draw for every cell, inside the model or not, so a rectangular
      // model grows the same trees as the vista around it.
      const chance = random(),
        sapling = random() < 0.25;
      if (!insideBounds(bounds, x, z)) continue;
      const bank = bankDistance(x, z);
      const path = trail.height(x, z);
      const rock = bedrockHeight(x, z);
      const h = path ?? elevation(x, z);
      const exposed = rock >= h;
      const color =
        path !== undefined || yards.onPath(x, z)
          ? palette.ground.path
          : exposed
            ? palette.ground.stone
            : bank < 0
              ? palette.ground.riverbed
              : grassShade(h / 16 + 0.25 * relief(x - 29, z + 47));
      land.cell(x, z, h, color, { bedrock: rock });
      if (bank < 0) {
        const y = shelf(x, z);
        let sheet = levels.get(y);
        if (!sheet) levels.set(y, (sheet = waterSheets()));
        sheet.tile(x, z);
        // Draw the exposed faces of water blocks, omitting shared faces so
        // transparency does not accumulate between neighboring river cells.
        for (const [dx, dz] of [
          [0, 1],
          [0, -1],
          [-1, 0],
          [1, 0],
        ]) {
          const nx = x + dx,
            nz = z + dz;
          const cut = Math.abs(nx) > radiusX || Math.abs(nz) > radiusZ;
          const wet = !cut && bankDistance(nx, nz) < 0;
          const low = Math.max(h, cut ? h : wet ? shelf(nx, nz) : elevation(nx, nz));
          if (low >= y) continue;
          const faceX = x + dx * 0.5,
            faceZ = z + dz * 0.5;
          const foot = wet ? shelf(nx, nz) : low;
          falling.wall(faceX - dz * 0.5, faceZ + dx * 0.5, faceX + dz * 0.5, faceZ - dx * 0.5, foot, y);
          if (!wet) continue;
          const noise = (k: number) => cellNoise(x, z, k, phase);
          // An aerated crest along the lip, broken where water slides over smoothly.
          if (noise(0) > 0.25) {
            spray.box(
              faceX - dx * 0.125,
              y + 0.0625,
              faceZ - dz * 0.125,
              dz ? 1 : 0.25,
              0.25,
              dx ? 1 : 0.25,
              palette.water.foam,
            );
          }
          if (dz === 1) fallFoam(spray, x, faceZ, y, foot, noise, [0.5, 0.45], true);
        }
        continue;
      }
      if (exposed || !insideBounds(bounds, x, z, 1.5) || bank < 2 || clear.covers(x, z)) continue;
      plantStand(plantTree, x, h, z, relief(x + 41, z - 67), chance, 0.35, () => sapling);
    }
  }
  return {
    mesh: buildMesh(),
    chimneys: [chimney],
    routes: trail.routes,
    focus: new THREE.Vector3(cabinX, floor, cabinZ),
    bounds,
    extras: [foamMesh(spray)],
    water: [
      ...Array.from(levels, ([height, sheet]) => ({ height, geometry: sheet.geometry() })),
      { geometry: falling.geometry() },
    ],
    depth: riverDepthMap((x, z) => shelf(x, z) - elevation(x, z), 2 * radius + 1),
  };
}
