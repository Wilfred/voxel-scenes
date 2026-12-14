import { voxel } from "./scale";
import * as THREE from "three";
import { roofCoverings } from "./building";
import { christmasTree, snowman } from "./christmas";
import { buildCottage, cottageDoor } from "./cottage";
import { designNames, designsFor } from "./designs";
import { cellKey } from "./cells";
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
import { reindeer, villageYard } from "./village";
import { at, voxelBatch, type Box } from "./voxels";
import { riverDepthMap } from "./water";

// A cottage in a snowbound dell at Christmas: deep snow over the fields,
// the roofs and the firs, a frozen pond below the door, and a decorated
// tree and a snowman for a closer look.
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
  // Rocky crags break out of the hillsides: knolls and ridges standing a few
  // layers proud of the slope, with sheer stone faces.
  const crag = (x: number, z: number) => {
    // Thin, broken ridges of rock, kept off the slopes facing the camera so
    // the crags stand behind the dell.
    const ridge = 1 - Math.abs(relief(2.2 * x - 53, 2.2 * z + 89));
    const broken = relief(5 * x + 17, 5 * z - 23);
    const height = ridge > 0.92 && broken > -0.1 ? 1 + 20 * (ridge - 0.92) : 0;
    return height * THREE.MathUtils.smoothstep(-z, -10, 6);
  };
  // A level dell, with snowy hills rising higher behind the cottage than in
  // front of it.
  const natural = cachedLattice((x, z) => {
    if (frozen(x, z)) return 0.5;
    const d = Math.hypot(x / 1.4, z + 4);
    const behind = 0.7 + 0.6 * THREE.MathUtils.smoothstep(-z, -12, 12);
    const rise = THREE.MathUtils.smoothstep(d, 6, 22);
    const hills = (6 + 9 * relief(x, z)) * behind * rise;
    // Low drifts and hummocks roll across the dell itself.
    const drifts = 1.5 * Math.max(0, relief(1.7 * x + 31, 1.7 * z - 17)) * THREE.MathUtils.smoothstep(d, 4, 10);
    return 1 + Math.round(2 * Math.max(0, hills + drifts + crag(x, z) * rise)) / 2;
  }, radius + 2);

  const cabin = findSite(-12, -2, -10, -3, 1, (x, z) =>
    pondEdge(x, z) < 1.5 ? Infinity : terraceCost(natural, x, z, 1) + Math.hypot(x + 6, z + 5) * 0.3,
  )!;
  const { x: cabinX, z: cabinZ } = cabin;
  const doorX = cabinX + cottageDoor(designs.cottage);
  const pathX = Math.round(doorX);
  const floor = natural(pathX, cabinZ + 2);
  // Level the cottage's footprint to its doorstep.
  // Pads levelled for the Christmas tree and the snowman.
  const pads = new Map<string, number>();
  const elevation = (x: number, z: number) =>
    Math.abs(x - cabinX) <= 2 && Math.abs(z - cabinZ) <= 1.5
      ? floor
      : (pads.get(cellKey(Math.round(x), Math.round(z))) ?? natural(x, z));
  // The level site within a range whose footprint, `reach` cells each way,
  // is free and needs the least ground moved, nearest the target among
  // equals. Its footprint is levelled to its centre.
  const pad = (
    left: number,
    right: number,
    back: number,
    front: number,
    reach: number,
    target: [number, number],
    free: (x: number, z: number) => boolean,
  ) => {
    const site = findSite(left, right, back, front, 1, (x, z) => {
      let moved = 0;
      for (let dz = -reach; dz <= reach; dz++)
        for (let dx = -reach; dx <= reach; dx++) {
          if (!free(x + dx, z + dz)) return Infinity;
          moved += Math.abs(elevation(x + dx, z + dz) - elevation(x, z));
        }
      return moved * 4 + Math.hypot(x - target[0], z - target[1]);
    });
    if (!site) return undefined;
    const h = elevation(site.x, site.z);
    for (let dz = -reach; dz <= reach; dz++)
      for (let dx = -reach; dx <= reach; dx++) pads.set(cellKey(site.x + dx, site.z + dz), h);
    return site;
  };
  const level = nearestCell(elevation);

  const batch = voxelBatch();
  const { buildMesh } = batch;
  const columns = groundColumns(batch);
  // Deep snow lies on every roof, half a voxel deep over each step.
  const box: Box = (x, y, z, w, h, d, color, yaw) => {
    batch.box(x, y, z, w, h, d, color, yaw);
    if (roofCoverings.has(color)) batch.box(x, y + h / 2 + voxel / 4, z, w, voxel / 2, d, palette.ground.snow, yaw);
  };
  const glow = voxelBatch();
  const bounds = boundsAround(radiusX, radiusZ);
  const plantTree = treePlanter(box, designs, seed, true);
  const spruce = designNames.pine.indexOf("Norway spruce");
  const clear = clearings();

  const chimney = buildCottage(at(box, cabinX, floor, cabinZ), designs.cottage).add(
    new THREE.Vector3(cabinX, floor, cabinZ),
  );
  clear.circle(cabin, 3.5);

  // A trodden path runs from the door down to the ice and out along a lane.
  const trail = terrainTrail(elevation, (x, z) => !frozen(x, z) && (Math.abs(x - cabinX) > 2 || z >= cabinZ + 2));
  // Walk west from the middle of the pond to the first dry cell.
  let shoreX = Math.round(pond.x);
  while (frozen(shoreX, Math.round(pond.z))) shoreX--;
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
  const treeSite = pad(cabinX + 1, cabinX + 10, cabinZ + 1, cabinZ + 9, 1, [cabinX + 4, cabinZ + 3], free);
  if (!treeSite) throw new Error("No site for the Christmas tree");
  const treeHeight = elevation(treeSite.x, treeSite.z);
  christmasTree(at(box, treeSite.x, treeHeight, treeSite.z), at(glow.box, treeSite.x, treeHeight, treeSite.z));
  clear.circle(treeSite, 3);
  const awayFromTree = (x: number, z: number) => Math.hypot(x - treeSite.x, z - treeSite.z) > 2.5;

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
  const open = (x: number, z: number) =>
    free(x, z) && awayFromTree(x, z) && !yards.near(x, z) && (!stack || Math.hypot(x - stack.x, z - stack.z) > 1.5);
  const yard = villageYard(box, level, open, glow.box);
  clear.add((x, z) => yard.near(x, z, 1.5));
  // The snowman faces the camera across the yard.
  const snowmanSite = pad(cabinX - 8, cabinX + 2, cabinZ + 2, cabinZ + 9, 1, [cabinX - 3, cabinZ + 4], open);
  if (!snowmanSite || !yard.place(snowman, snowmanSite.x, snowmanSite.z, 0.6, 3))
    throw new Error("No site for the snowman");
  // Snowy spruces fill the hills round the dell, thinning toward the
  // cottage, and an open snowfield runs down past the pond toward the camera.
  const cover = (x: number, z: number) => {
    const home = Math.hypot(x - cabinX, z - cabinZ);
    const field = 0.5 * Math.exp(-((x - pond.x) ** 2 / 200 + (z - pond.z - 8) ** 2 / 120));
    return relief(x + 41, z - 67) + 0.35 * THREE.MathUtils.smoothstep(home, 8, 30) - 0.15 - field;
  };
  // A reindeer grazes out on the open snow below the pond, or else in the
  // yard where a small model leaves no room below it.
  const openSnow = (x: number, z: number) => 0.05 + Math.max(0, 0.2 - cover(x, z));
  const grazing = { random: wildlife, habitat: openSnow, spread: 10 };
  if (
    !yard.place(reindeer, pond.x - 3, Math.min(pond.z + 6, radiusZ - 3), 0.7, false, grazing) &&
    !yard.place(reindeer, cabinX - 6, cabinZ + 5, 0.7, false, grazing)
  )
    throw new Error("No site for the reindeer");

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
      const trodden = path !== undefined || yards.onPath(x, z);
      const color = trodden
        ? palette.ground.trodden
        : slope > 2.5 || (crag(x, z) > 0 && slope >= 1)
          ? palette.ground.stone
          : snowShade(h / 16 + 0.25 * relief(x - 29, z + 47));
      // Snow lies a half-unit deep over soil and the rock beneath, which a
      // rectangular model shows on its cut faces. Where the ground drops a
      // whole unit or more, the snow caps bare rock.
      if (!trodden && slope >= 1) columns.layered(x, z, h, color, h - 0.5);
      else if (model && onBoundsRim(bounds, x, z))
        columns.layered(x, z, h, color, h - 2.5 + 2 * relief(x + 76, z - 43));
      else columns.solid(x, z, h, color);
      if (Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1 || clear.covers(x, z) || frozen(x, z)) continue;
      // Keep the banks open so the ice shows from the cottage.
      if (pondEdge(x, z) < 0.5) continue;
      // Clusters of spruces stand laden with snow, more of them up the hills.
      const laden = relief(3 * x - 7, 3 * z + 61) + h / 40 > 0.3;
      if (chance < standDensity(cover(x, z))) plantTree(x, h, z, "pine", sapling, spruce, laden);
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
