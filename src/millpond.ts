import * as THREE from "three";
import { cardinal } from "./cells";
import { footprintRange } from "./sites";
import { clearings } from "./clearings";
import { designsFor } from "./designs";
import { swanPair, waterfowl } from "./waterbirds";
import { farmland, livestock } from "./fences";
import type { GenerateOptions, Generated } from "./landscape";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, insideBounds, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { cart, stall, villageYard } from "./village";
import { orchard, orchardCells, watermill } from "./watermill";
import { facing, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

export function buildMillpond({
  seed,
  model,
  density,
  designs = designsFor(seed),
  season = "harvest",
  variant,
}: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const phase = random() * Math.PI * 2;
  const pondX = 4 * density,
    pondZ = 2 * density;
  const wheelZ = -Math.round(4.8 * density),
    wheelX = -Math.round(7 * density);
  const watermillSite = watermill(wheelX - 2.5, 0.5, wheelZ);
  const { x: millX, door } = watermillSite;
  const extent = sceneExtent(density, model, 86, [32, 22]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // How far a point lies from the pond, the headrace or the outlet: below
  // zero in the water.
  const bankDistance = (x: number, z: number) => {
    const shoreline = Math.hypot((x - pondX) / 1.4, z - pondZ) - density * (9 + 1.2 * relief(x, z));
    // The headrace straightens at the wheel. Its tail empties into the pond.
    const bend = Math.max(0, wheelZ - 2 - z);
    const leatX = wheelX + Math.min(1, bend / 7) * (2.2 * Math.sin(bend * 0.14 + phase));
    const leat = Math.max(Math.abs(x - leatX) - 0.9, z - pondZ);
    const outletZ = pondZ + 1.5 * Math.sin((x - pondX) * 0.18 + phase);
    const outlet = Math.max(Math.abs(z - outletZ) - 1.1, pondX - x);
    return Math.min(shoreline, leat, outlet);
  };
  const built = (x: number, z: number) => watermillSite.pit(x, z) || watermillSite.footprint(x, z);
  const landform = (x: number, z: number) => {
    const bank = bankDistance(x, z);
    if (bank <= 0) return -0.5 - Math.min(2.5, Math.floor(-bank * 2) / 2);
    return (7 + 7 * relief(x, z)) * (1 - Math.exp(-Math.max(0, bank - 3) / 16));
  };
  const weathered =
    variant === 1
      ? weatheredLand(seed, radius + 1, landform, (x, z) => built(x, z) || bankDistance(x, z) <= 0)
      : undefined;
  const elevation = cachedLattice((x, z) => {
    if (watermillSite.pit(x, z)) return watermillSite.pitBed;
    if (watermillSite.footprint(x, z)) return 0.5;
    if (bankDistance(x, z) <= 0) return landform(x, z);
    return 0.5 + Math.round((weathered ? weathered.height(x, z) : landform(x, z)) * 2) / 2;
  }, radius + 1);

  const batch = voxelBatch();
  const { box, buildMesh } = batch;
  const land = landColumns(batch, { model, bounds });
  const clear = clearings();
  const wheel = watermillSite.build(box, clear);
  const doorX = door.x;
  const orchardX = doorX - Math.round(8 * density);
  const orchardZ = wheelZ + Math.round(6 * density);
  const trail = terrainTrail(elevation, (x, z) => elevation(x, z) > 0 && x <= doorX + 1);
  trail.route([
    [doorX, door.z],
    [doorX - 3, door.z],
    [orchardX, orchardZ],
    [orchardX - 3, orchardZ + 4],
  ]);
  clear.add(trail.near);
  const millFootprint = watermillSite.footprint;
  // Set the stall back one pace from the orchard track with its counter
  // facing the lane. Only level a pad if it needs at most one layer of cut.
  const track = trail.cells();
  let market: { x: number; z: number; dx: number; dz: number; floor: number; score: number } | undefined;
  for (const p of track) {
    for (const [dx, dz] of cardinal) {
      const x = p.x - 2 * dx,
        z = p.z - 2 * dz;
      const floor = trail.height(p.x, p.z)!;
      const range = footprintRange(
        elevation,
        x,
        z,
        [-1, 1],
        [-1, 1],
        (px, pz, h) =>
          h < floor ||
          h > floor + 0.5 ||
          millFootprint(px, pz) ||
          trail.has(px, pz) ||
          !insideBounds(bounds, px, pz, 1),
      );
      if (!range) continue;
      const score = Math.hypot(x - orchardX, z - orchardZ) + 4 * (range.high - floor);
      if (!market || score < market.score) market = { x, z, dx, dz, floor, score };
    }
  }
  if (market) {
    stall(facing(box, market.x, market.floor, market.z, market.dx, market.dz));
    clear.circle(market, 3);
  }
  const onMarket = (x: number, z: number) => !!market && Math.abs(x - market.x) <= 1 && Math.abs(z - market.z) <= 1;
  const level = nearestCell((x, z) => (market && onMarket(x, z) ? market.floor : elevation(x, z)));
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      Math.abs(x) <= radiusX &&
      Math.abs(z) <= radiusZ &&
      !millFootprint(x, z) &&
      !onMarket(Math.round(x), Math.round(z)) &&
      !trail.has(Math.round(x), Math.round(z)),
  );
  clear.add((x, z) => yard.near(x, z, 1.5));
  yard.place(cart, doorX - 1, door.z + 1, 1.2, true);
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
      yard.near(x, z, 0.75),
    1,
    { maxRise: 0.5, rise: 8, target: 1, anchor: 0.3 },
  );
  fields.field(
    { left: -radiusX + 4, right: radiusX - 4, back: -radiusZ + 4, front: radiusZ - 4 },
    3,
    { x: doorX - 2, z: wheelZ + 6 },
    livestock.horses(2),
  );
  fields.field(
    { left: orchardX - 8, right: orchardX + 8, back: orchardZ + 2, front: orchardZ + 9 },
    2,
    { x: orchardX - 3, z: orchardZ + 4 },
    livestock.sheep(5),
  );
  fields.field(
    { left: orchardX - 10, right: radiusX - 4, back: wheelZ - 4, front: radiusZ - 4 },
    3,
    { x: doorX + 2, z: wheelZ + 9 },
    livestock.cattle(3),
  );
  clear.add((x, z) => fields.inField(x, z, 1.5));

  const rows = Math.min(6, 2 + Math.floor(2 * density));
  const trees = orchard(
    box,
    elevation,
    orchardCells({ x: orchardX, z: orchardZ }, rows, 4, -3),
    (x, z) =>
      Math.abs(x) + 2 < radiusX &&
      Math.abs(z) + 2 < radiusZ &&
      !fields.inField(x, z, 2.5) &&
      (!market || Math.hypot(x - market.x, z - market.z) > 2.5) &&
      !trail.near(x, z) &&
      !yard.near(x, z, 1.2) &&
      elevation(x, z) >= 0,
    season === "blossom",
    random,
  );
  clear.add((x, z) => trees.near(x, z, 1.5));
  const ducks = waterfowl(box, pondX, pondZ, phase, (x, z) => -level(x, z), wildlife, Math.ceil(10 * density));
  swanPair(box, pondX, pondZ, (x, z) => -level(x, z), wildlife, Math.ceil(10 * density), ducks);
  const plant = treePlanter(box, designs, seed);
  // Woods cover about a fifth of the land round the pond.
  const cover = coverShare(
    (x, z) => relief(x + 41, z - 67),
    radius,
    (x, z) => elevation(x, z) > 0,
    0.2,
  );
  eachCell(extent, random, (x, z, chance, sapling) => {
    const path = trail.height(x, z),
      h = path ?? fields.height(x, z) ?? level(x, z);
    const bank =
      h < 0
        ? palette.mud
        : weathered?.rocky(x, z, level)
          ? palette.stone
          : grassShade(h / 12 + 0.25 * relief(x - 29, z + 47));
    land.cell(x, z, h, path === undefined ? bank : palette.tan, { water: h < 0 ? 0 : undefined });
    if (h <= 0 || !insideBounds(bounds, x, z, 1.5) || clear.covers(x, z)) return;
    plantStand(plant, x, h, z, cover(x, z), chance, () => sapling < 0.23);
  });
  return {
    mesh: buildMesh(),
    extras: [wheel.part],
    turning: [wheel],
    routes: trail.routes,
    focus: new THREE.Vector3(millX, 1, wheelZ),
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 1),
    bounds,
  };
}
