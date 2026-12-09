import { voxel } from "./scale";
import * as THREE from "three";
import { roofCoverings } from "./building";
import { christmasTree, snowman, wreath } from "./christmas";
import { buildCottage, cottageDoor } from "./cottage";
import { designsFor } from "./designs";
import type { GenerateOptions, Generated } from "./landscape";
import { clearings } from "./clearings";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { palette, snowShade } from "./palette";
import { cellNoise, seededRandom, wildlifeRandom } from "./random";
import { findSite, terraceCost } from "./sites";
import { boundsAround, cachedLattice, groundColumns, nearestCell, onBoundsRim, terrainField } from "./terrain";
import { firewood } from "./trail-details";
import { terrainTrail } from "./trails";
import { standDensity, treePlanter } from "./trees";
import { deer, villageYard } from "./village";
import { at, voxelBatch, type Box } from "./voxels";
import { riverDepthMap } from "./water";

// A cottage in a snowbound dell at Christmas: deep snow over the fields,
// the roofs and the firs, a frozen pond below the door, and a decorated
// tree, a snowman and a wreath for a closer look.
export function buildYuletide({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const radius = Math.ceil(Math.min(108 * density, Math.max(108, 72 * density)));
  const radiusX = model ? Math.round(30 * density) : radius,
    radiusZ = model ? Math.round(20 * density) : radius;

  // The pond lies in front of the cottage, toward the camera.
  const pond = { x: 3 + random() * 4, z: 4 + random() * 2, rx: 6 + random() * 2, rz: 3.5 + random() };
  const phase = random() * Math.PI * 2;
  const pondEdge = (x: number, z: number) => {
    const angle = Math.atan2((z - pond.z) / pond.rz, (x - pond.x) / pond.rx);
    const edge = 1 + 0.12 * Math.sin(3 * angle + phase) + 0.08 * Math.cos(5 * angle - phase);
    return Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) - edge;
  };
  const frozen = (x: number, z: number) => pondEdge(x, z) < 0;
  // A level dell, with snowy hills rising higher behind the cottage than in
  // front of it.
  const natural = cachedLattice((x, z) => {
    if (frozen(x, z)) return 0.5;
    const d = Math.hypot(x / 1.4, z + 4);
    const behind = z < 0 ? 1.3 : 0.7;
    const hills = (6 + 9 * relief(x, z)) * behind * THREE.MathUtils.smoothstep(d, 6, 22);
    // Low drifts and hummocks roll across the dell itself.
    const drifts = 1.5 * Math.max(0, relief(1.7 * x + 31, 1.7 * z - 17)) * THREE.MathUtils.smoothstep(d, 4, 10);
    return 1 + Math.round(2 * Math.max(0, hills + drifts)) / 2;
  }, radius + 2);

  const cabin = findSite(-12, -2, -10, -3, 1, (x, z) =>
    pondEdge(x, z) < 1.5 ? Infinity : terraceCost(natural, x, z, 1) + Math.hypot(x + 6, z + 5) * 0.3,
  )!;
  const { x: cabinX, z: cabinZ } = cabin;
  const doorX = cabinX + cottageDoor(designs.cottage);
  const pathX = Math.round(doorX);
  const floor = natural(pathX, cabinZ + 2);
  // Level the cottage's footprint to its doorstep.
  const elevation = (x: number, z: number) =>
    Math.abs(x - cabinX) <= 2 && Math.abs(z - cabinZ) <= 1.5 ? floor : natural(x, z);
  const level = nearestCell(elevation);

  const batch = voxelBatch();
  const { buildMesh } = batch;
  const columns = groundColumns(batch);
  // Deep snow lies on every roof, half a voxel deep over each step.
  const box: Box = (x, y, z, w, h, d, color, yaw) => {
    batch.box(x, y, z, w, h, d, color, yaw);
    if (roofCoverings.has(color))
      batch.box(x, y + h / 2 + voxel / 4, z, w, voxel / 2, d, palette.ground.snow, yaw);
  };
  const glow = voxelBatch();
  const bounds = boundsAround(radiusX, radiusZ);
  const plantTree = treePlanter(box, designs, seed, true);
  const clear = clearings();

  const chimney = buildCottage(at(box, cabinX, floor, cabinZ), designs.cottage).add(
    new THREE.Vector3(cabinX, floor, cabinZ),
  );
  wreath(box, doorX, floor + 0.7, cabinZ + 1);
  clear.circle(cabin, 3.5);

  // A trodden path runs from the door down to the ice and out along a lane.
  const trail = terrainTrail(elevation, (x, z) => !frozen(x, z) && (Math.abs(x - cabinX) > 2 || z >= cabinZ + 2));
  const shoreX = Math.round(pond.x - pond.rx - 1);
  trail.route([
    [pathX, cabinZ + 2],
    [shoreX, Math.round(pond.z)],
  ]);
  trail.route([
    [pathX, cabinZ + 2],
    [-Math.min(radiusX - 1, 40), Math.round(cabinZ + 4 + 6 * relief(19, 7))],
  ]);
  clear.add(trail.near);
  const free = (x: number, z: number) =>
    Math.abs(x) <= radiusX - 1 &&
    Math.abs(z) <= radiusZ - 1 &&
    !frozen(x, z) &&
    pondEdge(x, z) > 0.5 &&
    Math.hypot(x - cabinX, z - cabinZ) > 3 &&
    !trail.near(Math.round(x), Math.round(z));

  // The Christmas tree stands on level snow beside the path, in view of the door.
  const treeSite = findSite(cabinX + 2, cabinX + 8, cabinZ + 2, cabinZ + 6, 1, (x, z) => {
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      if (!free(x + dx, z + dz) || elevation(x + dx, z + dz) !== elevation(x, z)) return Infinity;
    return Math.hypot(x - cabinX - 4, z - cabinZ - 3);
  });
  if (treeSite) {
    const h = elevation(treeSite.x, treeSite.z);
    christmasTree(at(box, treeSite.x, h, treeSite.z), at(glow.box, treeSite.x, h, treeSite.z));
    clear.circle(treeSite, 3);
  }
  const awayFromTree = (x: number, z: number) => !treeSite || Math.hypot(x - treeSite.x, z - treeSite.z) > 2.5;

  const stack = findSite(cabinX - 4, cabinX - 3, cabinZ - 1, cabinZ + 1, 1, (x, z) =>
    elevation(x - 0.5, z) === elevation(x + 0.5, z) && free(x - 0.5, z) && free(x + 0.5, z)
      ? Math.abs(z - cabinZ)
      : Infinity,
  );
  if (stack) {
    firewood(box, stack.x, elevation(stack.x - 0.5, stack.z), stack.z);
    clear.circle(stack, 2);
  }
  const yards = placeOutbuildings(
    box,
    outbuildingsFor(density, ["shelter", "store"]),
    trail.cells(),
    1,
    level,
    (x, z) => free(x, z) && awayFromTree(x, z) && (!stack || Math.hypot(x - stack.x, z - stack.z) > 2),
  );
  clear.add(yards.near);
  clear.add(yards.onPath);
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      free(x, z) && awayFromTree(x, z) && !yards.near(x, z) && (!stack || Math.hypot(x - stack.x, z - stack.z) > 1.5),
  );
  clear.add((x, z) => yard.near(x, z, 1.5));
  // The snowman faces the camera across the yard.
  yard.place(snowman, cabinX - 3, cabinZ + 4, 0.6, 3);
  const woodEdge = (x: number, z: number) => 0.05 + Math.max(0, relief(x + 41, z - 67) + 0.2);
  yard.place(deer, cabinX - 14, cabinZ + 8, 0.7, true, { random: wildlife, habitat: woodEdge });

  for (let z = -radius; z <= radius; z++) {
    for (let x = -radius; x <= radius; x++) {
      // Draw for every cell, inside the model or not, so a rectangular
      // model grows the same trees as the vista around it.
      const chance = random(),
        sapling = random() < 0.25;
      if (Math.abs(x) > radiusX || Math.abs(z) > radiusZ) continue;
      const path = trail.height(x, z);
      const h = path ?? elevation(x, z);
      if (frozen(x, z)) {
        columns.solid(x, z, h, palette.ground.riverbed);
        // Snow drifts across the ice in patches, thicker near the bank.
        const drift = cellNoise(x, z, 1, phase) < 0.05 + 0.5 * Math.max(0, 1 + 4 * pondEdge(x, z));
        box(x, h + 0.125, z, 1, 0.25, 1, drift ? palette.ground.snow : palette.water.frozen);
        continue;
      }
      const slope = Math.max(...[-1, 1].flatMap(d => [elevation(x + d, z), elevation(x, z + d)]).map(n => h - n));
      const color =
        path !== undefined || yards.onPath(x, z)
          ? palette.ground.trodden
          : slope > 1.5
            ? palette.ground.stone
            : snowShade(h / 16 + 0.25 * relief(x - 29, z + 47));
      // Snow lies a half-unit deep over soil and the rock beneath, which a
      // rectangular model shows on its cut faces.
      if (model && onBoundsRim(bounds, x, z)) columns.layered(x, z, h, color, h - 2.5 + 2 * relief(x + 76, z - 43));
      else columns.solid(x, z, h, color);
      if (Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1 || clear.covers(x, z) || frozen(x, z)) continue;
      // Keep the banks open so the ice shows from the cottage.
      if (pondEdge(x, z) < 0.5) continue;
      // Snowy firs fill the hills round the dell, thinning toward the cottage.
      const home = Math.hypot(x - cabinX, z - cabinZ);
      // An open snowfield runs down past the pond toward the camera.
      const field = 0.5 * Math.exp(-((x - pond.x) ** 2 / 200 + (z - pond.z - 8) ** 2 / 120));
      const cover = relief(x + 41, z - 67) + 0.35 * THREE.MathUtils.smoothstep(home, 8, 30) - 0.15 - field;
      if (chance < standDensity(cover)) plantTree(x, h, z, "pine", sapling);
    }
  }

  const lights = glow.buildMesh();
  const shine = new THREE.MeshBasicMaterial();
  lights.traverse(part => {
    if (!(part instanceof THREE.InstancedMesh)) return;
    part.material = shine;
    part.castShadow = part.receiveShadow = false;
  });
  return {
    mesh: buildMesh(),
    chimneys: [chimney],
    routes: trail.routes,
    focus: new THREE.Vector3(cabinX, floor, cabinZ),
    bounds,
    extras: [lights],
    depth: riverDepthMap(() => 0, 2 * radius + 1),
  };
}
