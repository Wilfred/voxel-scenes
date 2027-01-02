import * as THREE from "three";
import { cardinal, toPlot } from "./cells";
import { footprintRange } from "./sites";
import { clearings } from "./clearings";
import { designsFor } from "./designs";
import { swanPair, waterfowl } from "./waterbirds";
import { farmland, livestock } from "./fences";
import type { GenerateOptions, Generated } from "./landscape";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, insideBounds, landColumns, sceneExtent, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { cart, stall, villageYard } from "./village";
import { orchard, orchardCells, watermill } from "./watermill";
import { facing, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";
import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";

export function buildMillpond({
  seed,
  model,
  designs = designsFor(seed),
  season = "harvest",
}: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  const pondX = 10,
    pondZ = 5;
  const wheelZ = -12,
    wheelX = -18;
  const watermillSite = watermill(wheelX - 5, 1, wheelZ);
  const { x: millX, door } = watermillSite;
  const extent = sceneExtent(model, 172, [80, 56]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // How far a point lies from the pond, the headrace or the outlet: below
  // zero in the water.
  function bankDistance(x: number, z: number) {
    const shoreline = Math.hypot((x - pondX) / 1.4, z - pondZ) - (22.5 + 3 * relief(x, z));
    // The headrace straightens at the wheel. Its tail empties into the pond.
    const bend = Math.max(0, wheelZ - 4 - z);
    const leatX = wheelX + Math.min(1, bend / 14) * (4.4 * Math.sin(bend * 0.07 + phase));
    const leat = Math.max(Math.abs(x - leatX) - 1.8, z - pondZ);
    const outletZ = pondZ + 3 * Math.sin((x - pondX) * 0.09 + phase);
    const outlet = Math.max(Math.abs(z - outletZ) - 2.2, pondX - x);
    return Math.min(shoreline, leat, outlet);
  }
  function built(x: number, z: number) {
    return watermillSite.pit(x, z) || watermillSite.footprint(x, z);
  }
  function landform(x: number, z: number) {
    const bank = bankDistance(x, z);
    if (bank <= 0) return -1 - Math.min(5, Math.floor(-bank));
    return (14 + 14 * relief(x, z)) * (1 - Math.exp(-Math.max(0, bank - 6) / 32));
  }
  const weathered = weatheredLand(seed, radius + 2, landform, (x, z) => built(x, z) || bankDistance(x, z) <= 0);
  const elevation = cachedLattice((x, z) => {
    if (watermillSite.pit(x, z)) return watermillSite.pitBed;
    if (watermillSite.footprint(x, z)) return 1;
    if (bankDistance(x, z) <= 0) return landform(x, z);
    return 1 + Math.round(weathered.height(x, z));
  }, radius + 2);

  const batch = voxelBatch();
  const { box, buildMesh } = batch;
  const land = landColumns(batch, { model, bounds });
  const clear = clearings();
  const wheel = watermillSite.build(box, clear);
  const doorX = door.x;
  const orchardX = doorX - 20;
  const orchardZ = wheelZ + 16;
  const trail = terrainTrail(elevation, (x, z) => elevation(x, z) > 0 && x <= doorX + 2);
  trail.route([
    [doorX, door.z],
    [doorX - 6, door.z],
    [orchardX, orchardZ],
    [orchardX - 6, orchardZ + 8],
  ]);
  clear.add(trail.near);
  const millFootprint = watermillSite.footprint;
  // Set the stall back one pace from the orchard track with its counter
  // facing the lane. Only level a pad if it needs at most one layer of cut.
  const track = trail.cells();
  let market: { x: number; z: number; dx: number; dz: number; floor: number; score: number } | undefined;
  for (const p of track) {
    for (const [dx, dz] of cardinal) {
      const x = p.x - 4 * dx,
        z = p.z - 4 * dz;
      const floor = trail.height(p.x, p.z)!;
      const range = footprintRange(
        elevation,
        x,
        z,
        [-2, 2],
        [-2, 2],
        (px, pz, h) =>
          h < floor || h > floor + 1 || millFootprint(px, pz) || trail.has(px, pz) || !insideBounds(bounds, px, pz, 2),
      );
      if (!range) continue;
      const score = Math.hypot(x - orchardX, z - orchardZ) + 4 * (range.high - floor);
      if (!market || score < market.score) market = { x, z, dx, dz, floor, score };
    }
  }
  if (market) {
    stall(facing(box, market.x, market.floor, market.z, market.dx, market.dz));
    clear.circle(market, 6);
  }
  function onMarket(x: number, z: number) {
    return !!market && Math.abs(x - market.x) <= 2 && Math.abs(z - market.z) <= 2;
  }
  const level = nearestPlot((x, z) => (market && onMarket(x, z) ? market.floor : elevation(x, z)));
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      Math.abs(x) <= radiusX &&
      Math.abs(z) <= radiusZ &&
      !millFootprint(x, z) &&
      !onMarket(toPlot(x), toPlot(z)) &&
      !trail.has(toPlot(x), toPlot(z)),
  );
  clear.add((x, z) => yard.near(x, z, 3));
  yard.place(cart, doorX - 2, door.z + 2, 2.4, true);
  // Reserve grazing fields beside the cart track: a paddock for horses by
  // the mill, a small one for sheep and a larger one for cattle. Each gate
  // occupies the bay nearest the track, the whole enclosure must fit on dry,
  // nearly level ground, and the farmland gathers near the mill and the other
  // fields.
  const fields = farmland(
    box,
    (x, z) => trail.height(x, z) ?? level(x, z),
    track,
    seed,
    [{ x: millX, z: wheelZ }],
    (x, z, h) =>
      h <= 0 ||
      Math.abs(x) >= radiusX ||
      Math.abs(z) >= radiusZ ||
      millFootprint(x, z) ||
      onMarket(x, z) ||
      trail.has(x, z) ||
      yard.near(x, z, 1.5),
    2,
    { maxRise: 1, rise: 8, target: 1, anchor: 0.3 },
  );
  fields.field(
    { left: -radiusX + 8, right: radiusX - 8, back: -radiusZ + 8, front: radiusZ - 8 },
    6,
    { x: doorX - 4, z: wheelZ + 12 },
    livestock.horses(2),
  );
  fields.field(
    { left: orchardX - 16, right: orchardX + 16, back: orchardZ + 4, front: orchardZ + 18 },
    4,
    { x: orchardX - 6, z: orchardZ + 8 },
    livestock.sheep(5),
  );
  fields.field(
    { left: orchardX - 20, right: radiusX - 8, back: wheelZ - 8, front: radiusZ - 8 },
    6,
    { x: doorX + 4, z: wheelZ + 18 },
    livestock.cattle(3),
  );
  clear.add((x, z) => fields.inField(x, z, 3));

  const rows = 4;
  const inOrchard = orchard(
    box,
    elevation,
    orchardCells({ x: orchardX, z: orchardZ }, rows, 4, -6),
    (x, z) =>
      Math.abs(x) + 4 < radiusX &&
      Math.abs(z) + 4 < radiusZ &&
      !fields.inField(x, z, 5) &&
      (!market || Math.hypot(x - market.x, z - market.z) > 5) &&
      !trail.near(x, z) &&
      !yard.near(x, z, 2.4) &&
      elevation(x, z) >= 0,
    season === "blossom",
    random,
  );
  clear.add((x, z) => inOrchard(x, z, 3));
  const ducks = waterfowl(box, pondX, pondZ, phase, (x, z) => -level(x, z), wildlife, 26);
  swanPair(box, pondX, pondZ, (x, z) => -level(x, z), wildlife, 26, ducks);
  const plant = treePlanter(box, designs, seed);
  // Woods cover about a fifth of the land round the pond.
  const cover = coverShare(
    (x, z) => relief(x + 82, z - 134),
    radius,
    (x, z) => elevation(x, z) > 0,
    0.2,
  );
  function planned(x: number, z: number) {
    return trail.height(x, z) ?? fields.height(x, z) ?? level(x, z);
  }
  const ground = blockHeights(
    planned,
    (x, z) => built(x, z) || clear.occupied(x, z),
    (x, z) => (bankDistance(x, z) <= 0 ? landform(x, z) : 1 + Math.round(weathered.between(x, z))),
    radius + 2,
  );
  function drawBlock(x: number, z: number, trodden: boolean) {
    const h = ground(x, z);
    const bank =
      h < 0
        ? palette.mud
        : weathered.rocky(x, z, ground)
          ? palette.stone
          : grassShade(h / 24 + 0.25 * relief(x - 58, z + 94));
    land.block(x, z, h, trodden ? palette.tan : bank, { water: h < 0 ? 0 : undefined });
  }
  eachCell(extent, random, (x, z, chance, sapling) => {
    eachBlock(x, z, (bx, bz) => drawBlock(bx, bz, trail.has(x, z)));
    if (planned(x, z) <= 0 || !insideBounds(bounds, x, z, 3) || clear.covers(x, z)) return;
    plantStand(plant, x, rootHeight(ground, x, z), z, cover(x, z), chance, () => sapling < 0.23);
  });
  return {
    mesh: buildMesh(),
    extras: [wheel.part],
    turning: [wheel],
    routes: trail.routes,
    focus: new THREE.Vector3(millX, 2, wheelZ),
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 2),
    bounds,
  };
}
