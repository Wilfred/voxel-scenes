import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";
import * as THREE from "three";
import { cardinal, toPlot, plot } from "./cells";
import { clearings } from "./clearings";
import { placeCottage } from "./cottage";
import { designsFor } from "./designs";
import { waterLevels } from "./falls";
import { fenceBuilder } from "./fences";
import type { GenerateOptions, Generated } from "./landscape";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { levelGround } from "./sites";
import { ducksOnWater, gatheringSite, herdHeadings } from "./wildlife";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, insideBounds, landColumns, sceneExtent, terrainField } from "./terrain";
import { gableFirewood } from "./trail-details";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { sheep, villageYard } from "./village";
import { voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

export function buildHillside({ seed, model, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  const drop = 6 + Math.floor(random() * 3);
  const lip = -4;
  const extent = sceneExtent(model, 216, [76, 50]);
  const { radius, radiusX, radiusZ, bounds } = extent;
  const batch = voxelBatch();
  const land = landColumns(batch, { model, bounds });
  const { box, buildMesh } = batch;
  const plantTree = treePlanter(box, designs, seed);
  const clear = clearings();

  function channel(z: number) {
    return 6 + 7 * Math.sin(z * 0.055 + phase) + 3 * Math.sin(z * 0.115);
  }
  function bankDistance(x: number, z: number) {
    const pool = 3.5 * Math.exp(-((z - lip - 6) ** 2) / 48);
    return Math.abs(x - channel(z)) - (3.6 + pool + 0.7 * Math.cos(z * 0.135));
  }
  // A low escarpment runs across the valley before the stream cuts into it.
  function shelf(x: number, z: number) {
    const crest = lip + toPlot(2.8 * Math.sin(x * 0.095 + phase));
    if (z <= crest) return drop;
    if (z <= crest + 4) return 2;
    return 0;
  }
  function landform(x: number, z: number) {
    const valley = Math.abs(x - 6) / 28;
    const floorWeight = Math.exp(-valley * valley);
    return 2 + shelf(x, z) * floorWeight + (16 + 18 * relief(x, z)) * (1 - floorWeight);
  }
  const weathered = weatheredLand(seed, radius + 4, landform, (x, z) => bankDistance(x, z) < 0);
  const landHeight = weathered.height;
  // Soil thins across coherent ribs of rock, including the escarpment face.
  function soilDepth(x: number, z: number) {
    const seam = relief(x + 152, z - 86);
    const row = toPlot(z);
    return Math.max(0, 4.5 - 8.8 * seam - 0.65 * (shelf(x, row) - shelf(x, row + 2)));
  }
  function bedrockHeight(x: number, z: number) {
    return Math.floor(landHeight(x, z) - soilDepth(x, z));
  }
  // The stream cuts its bed and strips soil from its banks, leaving the more
  // resistant rock standing.
  function bankHeight(x: number, z: number, land: number, rock: number) {
    const bank = bankDistance(x, z),
      y = shelf(toPlot(x), toPlot(z));
    if (bank < 0) return y - 1 - Math.floor(-bank * 0.75);
    return Math.round(Math.min(land, Math.max(y + 1 + 0.5 * bank, rock)));
  }

  const natural = cachedLattice((x, z) => bankHeight(x, z, landHeight(x, z), bedrockHeight(x, z)), radius + 4);
  // Find an existing shelf above the pool, with a level step at the door.
  const cottage = placeCottage(
    box,
    natural,
    { left: -28, right: -8, back: -24, front: -12 },
    designs.cottage,
    (x, z) => (x > channel(z) - 12 ? Infinity : Math.hypot(x + 16, z + 16) * 0.35),
    clear,
  )!;
  const { x: cabinX, z: cabinZ, floor } = cottage;
  const pathX = cottage.door.x;
  const elevation = cottage.level(natural);
  const level = nearestPlot(elevation);
  const landingZ = lip - 2;
  let landingX = plot * Math.floor(channel(landingZ) / plot);
  while (bankDistance(landingX, landingZ) < 0) landingX -= plot;
  const trail = terrainTrail(elevation, (x, z) => z >= cabinZ + 4 && bankDistance(x, z) >= 0);
  trail.route([
    [pathX, cabinZ + 4],
    [landingX, landingZ],
  ]);
  clear.add(trail.near);
  const stack = gableFirewood(box, elevation, cottage, (x, z) => !trail.has(x, z) && bankDistance(x, z) >= 0);
  if (stack) clear.circle(stack, 4);
  function clearOfStack(x: number, z: number, distance: number) {
    return !stack || Math.hypot(x - stack.x, z - stack.z) > distance;
  }
  const approaches = trail.cells();
  const barrier = fenceBuilder(box, (x, z) => trail.height(toPlot(x), toPlot(z)) ?? level(x, z));
  for (const { x, z } of approaches) {
    const h = trail.height(x, z)!;
    for (const [dx, dz] of cardinal) {
      const nx = x + dx * plot,
        nz = z + dz * plot;
      if (trail.has(nx, nz) || h - elevation(nx, nz) < 3) continue;
      // Keep posts on the path shoulder, leaving the centre clear to walk.
      barrier.bay(
        x + dx * 0.75 - dz * 0.75,
        z + dz * 0.75 - dx * 0.75,
        x + dx * 0.75 + dz * 0.75,
        z + dz * 0.75 + dx * 0.75,
      );
    }
  }
  barrier.finish();
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      Math.abs(x) <= radiusX &&
      Math.abs(z) <= radiusZ &&
      bankDistance(x, z) > 0 &&
      Math.hypot(x - cabinX, z - cabinZ) > 5 &&
      !trail.near(toPlot(x), toPlot(z)) &&
      clearOfStack(x, z, 2),
  );
  clear.add((x, z) => yard.near(x, z, 3));
  // Woods cover about a fifth of the valley sides.
  const cover = coverShare(
    (x, z) => relief(x + 82, z - 134),
    radius,
    (x, z) => bankDistance(x, z) >= 4,
    0.2,
  );
  // Sheep graze open grass near the cottage.
  function habitat(x: number, z: number) {
    return x < channel(z) && bankDistance(x, z) > 4 && bedrockHeight(x, z) < elevation(x, z)
      ? Math.max(0, 0.3 - cover(x, z))
      : 0;
  }
  const grazing = wildlifeRandom(seed ^ 0x1b873593);
  const pasture = gatheringSite(
    { left: -radiusX + 4, right: radiusX - 4, back: -radiusZ + 4, front: radiusZ - 4 },
    cottage,
    0,
    30,
    (x, z) =>
      Math.hypot(x - cabinX, z - cabinZ) > 8 && levelGround(elevation, x, z) && !trail.near(x, z) ? habitat(x, z) : 0,
    wildlife,
  );
  if (pasture) {
    // Graze together on the cottage bank, away from bare rock and
    // the water’s edge.
    const heading = herdHeadings(grazing);
    for (let i = 0; i < 6; i++)
      yard.graze(sheep, pasture.x, pasture.z, 1.2, heading(), { random: grazing, habitat, spread: 8 });
  }
  function poolDepth(x: number, z: number) {
    const cx = toPlot(x),
      cz = toPlot(z);
    return Math.abs(cx) <= radiusX && Math.abs(cz) <= radiusZ && shelf(cx, cz) === 0 ? -elevation(cx, cz) : 0;
  }
  ducksOnWater(
    box,
    2,
    { left: -radiusX, right: radiusX, back: -radiusZ, front: radiusZ },
    cottage,
    0,
    40,
    poolDepth,
    wildlife,
  );

  // The stream winds between blocks, except beside plots in use.
  function held(x: number, z: number) {
    return clear.occupied(x, z) && bankDistance(x, z) >= 0;
  }
  function wet(x: number, z: number) {
    return bankDistance(x, z) < 0 && !held(toPlot(x), toPlot(z));
  }
  const step = nearestPlot(shelf);
  const rockUnder = blockHeights(
    bedrockHeight,
    held,
    (x, z) => Math.floor(weathered.between(x, z) - soilDepth(x, z)),
    radius + 4,
  );
  const ground = blockHeights(
    (x, z) => trail.height(x, z) ?? elevation(x, z),
    held,
    (x, z) => bankHeight(x, z, weathered.between(x, z), rockUnder(x, z)),
    radius + 4,
  );

  // Each step of the stream keeps its own flat water level.
  const stream = waterLevels(phase);
  function drawBlock(x: number, z: number, trodden: boolean) {
    const h = ground(x, z),
      rock = rockUnder(x, z),
      flowing = wet(x, z);
    const color = trodden
      ? palette.tan
      : rock >= h || weathered.rocky(x, z, ground)
        ? palette.stone
        : flowing
          ? palette.mud
          : grassShade(h / 32 + 0.25 * relief(x - 58, z + 94));
    land.block(x, z, h, color, { bedrock: rock });
    if (!flowing) return;
    const y = step(x, z);
    stream.pool(x, z, y);
    // Draw the exposed faces of water blocks, omitting shared faces so
    // transparency does not accumulate between neighbouring blocks.
    // Water breaks white where it lands in the stream.
    for (const [dx, dz] of cardinal) {
      const nx = x + dx,
        nz = z + dz;
      const cut = !insideBounds(bounds, nx, nz);
      const lands = !cut && wet(nx, nz);
      const low = Math.max(h, cut ? h : lands ? step(nx, nz) : ground(nx, nz));
      if (low >= y) continue;
      stream.fall(
        x,
        z,
        dx,
        dz,
        y,
        lands ? step(nx, nz) : low,
        lands ? { reach: [0.5, 0.45], crest: true, trail: true } : undefined,
      );
    }
  }
  eachCell(extent, random, (x, z, chance, sapling) => {
    eachBlock(x, z, (bx, bz) => drawBlock(bx, bz, trail.has(x, z)));
    const h = trail.height(x, z) ?? elevation(x, z);
    const exposed = bedrockHeight(x, z) >= h || weathered.rocky(x, z, elevation);
    if (exposed || !insideBounds(bounds, x, z, 3) || bankDistance(x, z) < 4 || clear.covers(x, z)) return;
    plantStand(plantTree, x, rootHeight(ground, x, z), z, cover(x, z), chance, () => sapling < 0.25);
  });
  return {
    mesh: buildMesh(),
    chimneys: [cottage.chimney],
    routes: trail.routes,
    focus: new THREE.Vector3(cabinX, floor, cabinZ),
    bounds,
    extras: [stream.foam()],
    water: stream.water(),
    depth: riverDepthMap((x, z) => shelf(x, z) - elevation(x, z), 2 * radius + 2),
  };
}
