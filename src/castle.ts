import * as THREE from "three";
import { masonryCourses } from "./building";
import { clearings } from "./clearings";
import { buildCottage, cottageDoor } from "./cottage";
import { designsFor } from "./designs";
import type { GenerateOptions, Generated } from "./landscape";
import { stoneArch, ruinedKeep, windmill } from "./landmarks";
import { grassShade, palette } from "./palette";
import { cellNoise, seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange, terraceCost, weightedSite } from "./sites";
import { boundsAround, cachedLattice, landColumns, nearestCell, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { plantStand, treePlanter } from "./trees";
import { scarecrow, swan } from "./village";
import { at, turned, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

const smooth = THREE.MathUtils.smoothstep;

// A ruined keep on a crag above a river bend. A stone bridge crosses the
// river where it runs narrowest between dry banks, and a track climbs from
// it to the keep's gate. Across the river a cottage stands beside a wheat
// field watched by a scarecrow, below a windmill on the nearest rise.
export function buildCastle({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const radius = Math.ceil(Math.min(108 * density, Math.max(108, 72 * density)));
  const radiusX = model ? Math.round(32 * density) : radius,
    radiusZ = model ? Math.round(22 * density) : radius;

  // The river bends round the crag, which rises on its far side.
  const phase = random() * Math.PI * 2;
  const crag = { x: Math.round(-8 + 6 * random()), z: -6 };
  const riverZ = (x: number) => 7 + 5 * Math.sin(x / 15 + phase) - 3 * Math.exp(-(((x - crag.x) / 10) ** 2));
  const width = (x: number) => 1.6 + 0.6 * Math.sin(x / 7 + 2 * phase);
  const height = (x: number, z: number) => {
    const d = Math.abs(z - riverZ(x)) - width(x);
    if (d < 0) return d < -0.8 ? -1.5 : -0.5;
    const far = z < riverZ(x);
    // The crag drops steeply to the river on its near face.
    const rock = 11 * Math.exp(-((Math.hypot((x - crag.x) / 1.3, z - crag.z) / 8) ** 2));
    const hills = far
      ? rock + 3.5 * relief(x, z) * smooth(d, 2, 12) + Math.max(0, -z - 12) * 0.25
      : 2 * relief(x, z) * smooth(d, 3, 14) + Math.max(0, z - 16) * 0.15;
    return Math.max(0.5, Math.round(2 * (0.5 + hills)) / 2);
  };
  const natural = cachedLattice(height, radius + 2);
  const wet = (x: number, z: number) => natural(x, z) < 0;
  const outcrop = (x: number, z: number) => Math.exp(-((Math.hypot((x - crag.x) / 1.3, z - crag.z) / 8) ** 2)) > 0.3;

  // The keep crowns the crag on its highest level ground.
  const keep = findSite(crag.x - 5, crag.x + 5, crag.z - 5, crag.z + 4, 1, (x, z) => {
    const range = footprintRange(natural, x, z, [-2, 2], [-2, 2]);
    return range ? (range.high - range.low) * 3 - natural(x, z) : Infinity;
  })!;
  const keepFloor = footprintRange(natural, keep.x, keep.z, [-2, 2], [-2, 2])!.high;
  const levelled = new Map<string, number>();
  const level = (x: number, z: number, h: number) => levelled.set(`${x},${z}`, h);
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) level(keep.x + dx, keep.z + dz, keepFloor);

  // Rank crossings by span and by how evenly the two banks meet the deck.
  type Crossing = { x: number; north: number; south: number; deck: number };
  let bridge: Crossing | undefined;
  let best = Infinity;
  for (let x = -radiusX + 6; x <= radiusX - 6; x++) {
    if (Math.abs(x - crag.x) < 10) continue;
    const centre = Math.round(riverZ(x));
    let north = centre,
      south = centre;
    while (wet(x, north)) north--;
    while (wet(x, south)) south++;
    if (wet(x, centre) === false) continue;
    const span = south - north - 1;
    const [hn, hs] = [natural(x, north), natural(x, south)];
    const cost = span * 3 + Math.abs(hn - hs) * 4 + Math.abs(x - crag.x - 18) * 0.1;
    if (cost < best) {
      best = cost;
      bridge = { x, north, south, deck: Math.max(hn, hs, 1.5) };
    }
  }
  const { x: bridgeX, north, south, deck } = bridge!;
  // Embankments carry the road down to the ground in half-unit steps.
  for (const [start, step] of [
    [north, -1],
    [south, 1],
  ]) {
    for (let k = 0, h = deck; h > natural(bridgeX, start + k * step); k++, h -= 0.5)
      for (const dx of [-1, 0, 1])
        level(bridgeX + dx, start + k * step, Math.max(h, natural(bridgeX + dx, start + k * step)));
  }

  const elevation = (x: number, z: number) => levelled.get(`${x},${z}`) ?? natural(x, z);
  const cell = nearestCell(elevation);

  const batch = voxelBatch();
  const { box } = batch;
  const clear = clearings();
  clear.circle(keep, 5);
  ruinedKeep(at(box, keep.x, keepFloor, keep.z));
  // A run of curtain wall follows the crag's rim round the river side,
  // broken where it has fallen.
  for (let a = -0.35; a <= 1.25; a += 0.07) {
    const x = Math.round(keep.x + 5 * Math.cos(a * Math.PI)),
      z = Math.round(keep.z + 5 * Math.sin(a * Math.PI));
    const standing = Math.floor(4 + 6 * cellNoise(x, z, 1, seed)) - (a > 0.4 && a < 0.6 ? 10 : 0);
    if (standing < 2 || levelled.has(`${x},${z}`)) continue;
    const wall = at(box, x, natural(x, z), z);
    masonryCourses(wall)(-2, 0, -2, 4, standing, 4, palette.ground.stone);
    clear.circle({ x, z }, 1);
  }
  const spanCourses = (south - north) * 4;
  stoneArch(at(box, bridgeX, 0, (north + south) / 2, true), spanCourses, deck * 4, 6);
  clear.add((x, z) => Math.abs(x - bridgeX) <= 2 && z >= north - 4 && z <= south + 4);

  // The cottage stands on the near bank, near the bridge.
  const cottage = findSite(bridgeX - 16, bridgeX + 6, south + 4, Math.min(radiusZ - 4, south + 14), 1, (x, z) => {
    const range = footprintRange(
      elevation,
      x,
      z,
      [-3, 3],
      [-2, 3],
      (cx, cz) => wet(cx, cz) || Math.abs(cx - bridgeX) < 3,
    );
    if (!range) return Infinity;
    return terraceCost(elevation, x, z, 1) + Math.hypot(x - bridgeX + 6, z - south - 6) * 0.3;
  })!;
  const doorX = Math.round(cottage.x + cottageDoor(designs.cottage));
  const floor = elevation(doorX, cottage.z + 2);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -2; dx <= 2; dx++) level(cottage.x + dx, cottage.z + dz, floor);
  const chimney = buildCottage(at(box, cottage.x, floor, cottage.z), designs.cottage).add(
    new THREE.Vector3(cottage.x, floor, cottage.z),
  );
  clear.circle(cottage, 3.5);

  // A wheat field on the gentlest ground beside the cottage, with the
  // scarecrow in the middle of it, and the windmill on the nearest rise.
  const fieldHalf = [4, 3];
  const field = findSite(cottage.x - 18, cottage.x + 18, south + 3, radiusZ - 5, 1, (x, z) => {
    const range = footprintRange(
      elevation,
      x,
      z,
      [-fieldHalf[0], fieldHalf[0]],
      [-fieldHalf[1], fieldHalf[1]],
      (cx, cz) =>
        wet(cx, cz) ||
        clear.covers(cx, cz) ||
        Math.abs(cx - bridgeX) < 3 ||
        Math.hypot(cx - cottage.x, cz - cottage.z) < 4,
    );
    return range && range.high - range.low <= 0.5
      ? (range.high - range.low) * 4 + Math.hypot(x - cottage.x, z - cottage.z) * 0.3
      : Infinity;
  });
  const inField = (x: number, z: number) =>
    !!field && Math.abs(x - field.x) <= fieldHalf[0] && Math.abs(z - field.z) <= fieldHalf[1];
  clear.add(
    (x, z) => !!field && Math.abs(x - field.x) <= fieldHalf[0] + 1 && Math.abs(z - field.z) <= fieldHalf[1] + 1,
  );
  if (field) {
    const h = elevation(field.x, field.z);
    scarecrow(at(box, field.x + 0.5, h, field.z, 3));
  }
  const millSite = findSite(cottage.x - 20, cottage.x + 20, south + 3, radiusZ - 4, 1, (x, z) => {
    const range = footprintRange(elevation, x, z, [-1, 1], [-1, 1], (cx, cz) => wet(cx, cz) || clear.covers(cx, cz));
    if (!range || range.high - range.low > 0.5) return Infinity;
    const target = field ?? cottage;
    return -2 * range.high + Math.hypot(x - target.x, z - target.z) * 0.25;
  });
  let millFloor = 0;
  if (millSite) {
    millFloor = footprintRange(elevation, millSite.x, millSite.z, [-1, 1], [-1, 1])!.high;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) level(millSite.x + dx, millSite.z + dz, millFloor);
    windmill(at(box, millSite.x, millFloor, millSite.z));
    clear.circle(millSite, 3);
  }

  // Tracks join the bridge to the keep's gate, the cottage door and the mill.
  const trail = terrainTrail(elevation, (x, z) => !wet(x, z) && !inField(x, z));
  trail.tryRoute([
    [bridgeX, north - 1],
    [keep.x - 1, keep.z + 3],
  ]);
  trail.tryRoute([
    [bridgeX, south + 1],
    [doorX, cottage.z + 2],
  ]);
  if (millSite)
    trail.tryRoute([
      [doorX, cottage.z + 2],
      [millSite.x, millSite.z + 2],
    ]);
  clear.add(trail.near);

  // A pair of swans keeps to open water, clear of the bridge.
  const swans = weightedSite(
    -radiusX + 3,
    radiusX - 3,
    -radiusZ + 3,
    radiusZ - 3,
    1,
    (x, z) => (natural(x, z) <= -1.5 && natural(x + 2, z) <= -1.5 && Math.abs(x - bridgeX) > 5 ? 1 : 0),
    wildlife,
  );
  if (swans) {
    const heading = Math.atan2(-(riverZ(swans.x + 1) - riverZ(swans.x)), 1) + (wildlife() < 0.5 ? Math.PI : 0);
    swan(turned(box, swans.x, 0, swans.z, heading));
    swan(turned(box, swans.x + 1.75 * Math.cos(heading), 0, swans.z - 1.75 * Math.sin(heading) + 0.5, heading + 0.3));
  }

  const plant = treePlanter(box, designs, seed);
  const land = landColumns(batch, { model, bounds: boundsAround(radiusX, radiusZ), seed, dry: (x, z) => !wet(x, z) });
  for (let z = -radius; z <= radius; z++) {
    for (let x = -radius; x <= radius; x++) {
      const chance = random(),
        sapling = random() < 0.25;
      if (Math.abs(x) > radiusX || Math.abs(z) > radiusZ) continue;
      const path = trail.height(x, z);
      const h = path ?? cell(x, z);
      const slope = Math.max(...[-1, 1].flatMap(d => [elevation(x + d, z), elevation(x, z + d)]).map(n => h - n));
      const rocky = outcrop(x, z) && slope >= 1;
      const color =
        h < 0
          ? palette.ground.riverbed
          : path !== undefined
            ? palette.ground.path
            : inField(x, z)
              ? (z - (field?.z ?? 0)) % 2
                ? palette.harvest.straw
                : palette.harvest.wheat
              : rocky || slope > 1.5
                ? palette.ground.stone
                : grassShade(h / 14 + 0.3 * relief(x - 29, z + 47));
      // Bedrock reaches the surface on the crag, so its faces show stone.
      const bedrock = outcrop(x, z) ? h - 0.5 : h - 2.5 + 2 * relief(x + 76, z - 43);
      land.cell(x, z, h, color, { water: h < 0 ? 0 : undefined, bedrock, reeds: Math.abs(x - bridgeX) > 4 });
      if (h < 0.5 || Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1 || clear.covers(x, z)) continue;
      // Woods cover the far slopes behind the crag; the near bank is open
      // farmland with a few stands.
      const far = z < riverZ(x);
      const cover =
        relief(x + 41, z - 67) +
        (far ? 0.25 * smooth(Math.hypot(x - crag.x, z - crag.z), 8, 20) : -0.15) -
        (outcrop(x, z) ? 1 : 0);
      plantStand(plant, x, h, z, cover, chance, 0.3, () => sapling);
    }
  }

  return {
    mesh: batch.buildMesh(),
    chimney,
    routes: trail.routes,
    focus: new THREE.Vector3(keep.x, keepFloor, keep.z),
    bounds: boundsAround(radiusX, radiusZ),
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 1),
  };
}
