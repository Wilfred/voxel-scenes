import * as THREE from "three";
import { cardinal, diagonal, type Cell } from "./cells";
import { clearings } from "./clearings";
import { designsFor } from "./designs";
import type { GenerateOptions, Generated } from "./landscape";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { bankApproach, findSite, levelGround, riverBanks } from "./sites";
import { cachedLattice, insideBounds, landColumns, nearestCell, terrainField } from "./terrain";
import { footbridge, waypost } from "./trail-details";
import { terrainTrail } from "./trails";
import { shrubFor, treePlanter } from "./trees";
import { deer, villageYard } from "./village";
import { voxelBatch } from "./voxels";
import { vistaEye, vistaReach } from "./framing";
import { sightlines } from "./sightline";
import { weatheredLand } from "./erosion";
import { ducksOnWater, gatheringSite } from "./wildlife";
import { riverDepthMap } from "./water";

// How the scene is framed, which sets where the vista's camera stands.
export const woodsFraming = { modelHeight: 38, pitch: 15 };

export function buildWoods({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);

  const wildlife = wildlifeRandom(seed);
  const phase = random() * 2 * Math.PI;
  const radius = Math.round(98 * density);
  const bends = new Map<number, number>();
  function riverX(z: number) {
    let x = bends.get(z);
    if (x === undefined) {
      x = 14 * relief(33, z) + 4 * Math.sin(z * 0.1 + phase);
      bends.set(z, x);
    }
    return x;
  }
  function bankDistance(x: number, z: number) {
    return Math.abs(x - riverX(z)) - 3 - 0.8 * Math.cos(z * 0.19);
  }
  function landform(x: number, z: number) {
    const bank = bankDistance(x, z);
    const shoulder = 1 - Math.exp(-Math.max(0, bank) / 17);
    return bank < 0 ? bank * 0.75 : shoulder * (16 + 14 * relief(x, z));
  }
  const weathered = weatheredLand(seed, radius + 2, landform, (x, z) => bankDistance(x, z) < 0);
  const elevation = cachedLattice((x, z) => Math.floor(weathered.height(x, z) * 2) / 2 + 0.25, radius + 20);
  const level = nearestCell(elevation);
  const batch = voxelBatch();
  const { box, buildMesh } = batch;

  function underwater(x: number, z: number) {
    return elevation(x, z) < 0;
  }
  function banks(z: number) {
    return riverBanks(z, riverX(z), underwater);
  }
  // The view from the vista's camera of a bridge at row `z`.
  function viewOf(z: number) {
    const { west, east } = banks(z);
    const focus = new THREE.Vector3((west + east) / 2, Math.max(elevation(west, z), elevation(east, z)), z);
    const reach = vistaReach(woodsFraming.modelHeight, density);
    return sightlines(elevation, vistaEye(focus, 0, woodsFraming.pitch, reach));
  }
  // Cross where the banks are close and easily reached, and where no hill
  // hides the bridge or the ground its paths climb from the vista.
  const range = Math.round(16 * density);
  const crossing = findSite(0, 0, -3 - range, -3 + range, 1, (_, z) => {
    const { west, east } = banks(z);
    if (elevation(east, z + 1) <= 0 && elevation(east, z - 1) <= 0) return Infinity;
    const view = viewOf(z);
    let hidden = 0;
    for (let x = west; x <= east; x++) hidden += 2 * Math.min(2, view.hidden(x, elevation(west, z), z));
    for (let out = 1; out <= 16; out++)
      for (const x of [west - out, east + out]) hidden += 0.5 * Math.min(2, view.hidden(x, elevation(x, z), z));
    return east - west + bankApproach(elevation, west, east, z) + Math.abs(z + 3) * 0.1 + hidden;
  })!;
  const bridgeZ = crossing.z;
  const { west, east } = banks(bridgeZ);

  const centreX = (west + east) / 2;
  const centreZ = bridgeZ;
  const width = 2 * Math.round(34 * density) + 1;
  const depth = 2 * Math.round(24 * density) + 1;
  // Snap the sides to terrain cell boundaries.
  const left = Math.floor(centreX) - width / 2;
  const back = centreZ - depth / 2;
  const bounds = { x: left + width / 2, z: back + depth / 2, width, depth };
  function inside(x: number, z: number) {
    return insideBounds(bounds, x, z);
  }
  const land = landColumns(batch, { model, bounds });
  const plantTree = treePlanter(box, designs, seed);
  const clear = clearings();
  const view = viewOf(bridgeZ);
  // The paths near the bridge keep in view of the vista.
  function nearBridge(x: number, z: number) {
    return Math.hypot(x - centreX, z - bridgeZ) < 24 * density;
  }
  // Start on each bridge landing. Stay on the bank until the route has
  // climbed out of the channel, then turn towards the forest tracks.
  const signZ = elevation(east, bridgeZ + 1) > 0 ? bridgeZ + 1 : bridgeZ - 1;
  const sign = { x: east, z: signZ };
  const trail = terrainTrail(
    elevation,
    (x, z) => elevation(x, z) > 0 && Math.abs(x) <= radius && (x !== sign.x || z !== sign.z),
  );
  const forkX = east + 9;
  for (const [bank, side] of [
    [west, -1],
    [east, 1],
  ]) {
    let x = bank + 9 * side,
      z = bridgeZ;
    const points: [number, number][] = [
      [bank, z],
      [x, z],
    ];
    // Survey successive passes across the hills. Local slope and distance
    // determine the tread between these longer-distance destinations.
    while (Math.abs(x) < radius) {
      x = side * Math.min(radius, side * x + 12);
      const line = bridgeZ + side * (6 + 26 * relief(x, 51));
      const pass = findSite(x, x, z - 9, z + 9, 1, (px, pz) =>
        side * (px - riverX(pz)) < 5
          ? Infinity
          : elevation(px, pz) +
            0.45 * Math.abs(pz - line) +
            (nearBridge(px, pz) ? 3 * Math.min(4, view.hidden(px, elevation(px, pz), pz)) : 0),
      );
      if (pass) z = pass.z;
      points.push([x, z]);
    }
    trail.route(points);
  }
  // The river track departs the eastern trail for the upstream woods.
  const branch: [number, number][] = [[forkX, bridgeZ]];
  for (let z = bridgeZ - 8; z >= -radius; z -= 8) {
    branch.push([Math.round(riverX(z) + 13 + 6 * relief(73, z)), z]);
  }
  trail.route(branch);
  clear.add(trail.near);
  const junction = findSite(forkX - 12, forkX + 12, bridgeZ - 10, bridgeZ + 10, 1, (x, z) =>
    trail.has(x, z) && cardinal.filter(([dx, dz]) => trail.has(x + dx, z + dz)).length >= 3
      ? Math.hypot(x - forkX, z - bridgeZ)
      : Infinity,
  );
  const signs = [sign];
  if (junction) {
    const verge = [...cardinal, ...diagonal]
      .map(([dx, dz]) => ({ x: junction.x + dx, z: junction.z + dz }))
      .find(p => !trail.has(p.x, p.z) && elevation(p.x, p.z) > 0 && Math.abs(p.x - east) > 2);
    if (verge) signs.push(verge);
  }
  for (const p of signs) {
    waypost(box, p.x, elevation(p.x, p.z), p.z, true);
    clear.circle(p, 2);
  }
  function awayFromSigns(x: number, z: number) {
    return signs.every(p => Math.hypot(x - p.x, z - p.z) > 1);
  }
  // Feet wear the path a second voxel wide on the camera's side, cutting the
  // ground there down to the tread so that it doesn't hide the path.
  function wornHeight(x: number, z: number) {
    const tread = trail.height(x, z);
    if (tread !== undefined) return tread;
    const beside = trail.height(x, z - 1) ?? trail.height(x - 1, z);
    const h = elevation(x, z);
    if (beside === undefined || h < 0 || h > beside + 1 || h < beside - 0.5) return undefined;
    return awayFromSigns(x, z) ? Math.min(h, beside) : undefined;
  }
  function waterDepth(x: number, z: number) {
    return -level(x, z);
  }
  function swimmingDepth(x: number, z: number) {
    return Math.abs(z - bridgeZ) < 1 || (model && !inside(x, z)) ? 0 : waterDepth(x, z);
  }
  // Wildlife keeps within the frame of a rectangular model, about the bridge.
  const area = { left, right: left + width, back, front: back + depth };
  const bridge = { x: centreX, z: bridgeZ };
  ducksOnWater(box, 2, area, bridge, 0, 16 * density, swimmingDepth, wildlife);

  const tracks = trail
    .cells()
    .filter(p => Math.abs(p.x - centreX) < 30 * density && Math.abs(p.z - centreZ) < 20 * density);
  const yards = placeOutbuildings(
    box,
    outbuildingsFor(density, ["shelter", "store"]),
    tracks,
    1,
    level,
    (x, z) =>
      inside(x, z) && Math.abs(x - riverX(z)) > 5 && !trail.has(Math.round(x), Math.round(z)) && awayFromSigns(x, z),
  );
  clear.add(yards.near);
  clear.add(yards.onPath);
  const yard = villageYard(
    box,
    level,
    (x, z) =>
      (!model || inside(x, z)) && !trail.near(Math.round(x), Math.round(z)) && !yards.near(x, z) && awayFromSigns(x, z),
  );
  clear.add((x, z) => yard.near(x, z, 1.5));
  // Keep the bridge approaches open.
  clear.add((x, z) => Math.abs(z - bridgeZ) < 3 && x >= west - 2 && x <= east + 2);
  // Thin the woods in front of the bridge and the paths near it. Where a hill
  // hides the path, leave its trees.
  for (let x = west; x <= east; x++) view.keepOpen(x, elevation(west, bridgeZ), bridgeZ);
  for (const { x, z } of trail.cells()) {
    const h = trail.height(x, z)!;
    if (nearBridge(x, z) && !view.hidden(x, h, z)) view.keepOpen(x, h, z);
  }
  // Seed stands along each bank independently, with gaps between seed sources.
  const groves: { x: number; z: number; radius: number }[] = [];
  for (const side of [-1, 1]) {
    for (let z = -radius; z <= radius; z += 9 + random() * 13) {
      groves.push({ x: riverX(z) + side * (7 + random() * 10), z, radius: 4 + random() * 6 });
      groves.push({ x: riverX(z) + side * (19 + random() * 22), z: z + 5, radius: 5 + random() * 6 });
    }
  }
  function groveEdge(x: number, z: number) {
    const distance = Math.min(...groves.map(g => Math.abs(Math.hypot(x - g.x, z - g.z) - g.radius)));
    return 0.05 + 1 / (1 + distance * distance);
  }
  const haunt = gatheringSite(
    area,
    bridge,
    0,
    16 * density,
    (x, z) =>
      elevation(x, z) > 0.5 && levelGround(elevation, x, z) && !trail.near(x, z) && !yards.near(x, z)
        ? groveEdge(x, z)
        : 0,
    wildlife,
  );
  if (haunt) {
    // The deer looks out from the nearest grove.
    function fromEdge({ x, z }: Cell, g: (typeof groves)[number]) {
      return Math.abs(Math.hypot(x - g.x, z - g.z) - g.radius);
    }
    const grove = groves.reduce((a, b) => (fromEdge(haunt, b) < fromEdge(haunt, a) ? b : a));
    const outward = Math.atan2(grove.z - haunt.z, haunt.x - grove.x);
    yard.graze(deer, haunt.x, haunt.z, 0.7, outward, { random: wildlife, habitat: groveEdge });
  }
  const candidates: { x: number; z: number; leafPatch: number }[] = [];
  const shrubs: { x: number; z: number; shrub: number }[] = [];
  for (let z = -radius; z <= radius; z++) {
    const nearbyGroves = groves.filter(grove => Math.abs(z - grove.z) < grove.radius);
    for (let x = -radius; x <= radius; x++) {
      const pathHeight = wornHeight(x, z);
      const h = pathHeight ?? elevation(x, z);
      const leafPatch = 2 * relief(x + 93, z - 71);
      if (!model || inside(x, z)) {
        const groundColor =
          h < 0
            ? palette.mud
            : weathered.rocky(x, z, elevation)
              ? palette.stone
              : h < 1
                ? palette.sand
                : grassShade(h / 24 + 0.25 * relief(x - 29, z + 47));
        // Feet leave no path on the sandy banks.
        const onPath = yards.onPath(x, z) || pathHeight !== undefined;
        const tint = onPath && groundColor !== palette.sand ? palette.tan : groundColor;
        land.cell(x, z, h, tint, { water: h < 0 ? 0 : undefined, solid: true });
      }
      if (h < 0.5 || clear.covers(x, z)) continue;

      const bankDistance = Math.abs(x - riverX(z));
      const slope = Math.hypot(elevation(x + 1, z) - h, elevation(x, z + 1) - h);
      const moisture = Math.exp(-((bankDistance - 9) ** 2) / 65);
      let density = 0.009 + (0.35 * Math.max(0, leafPatch) ** 2) / (1 + slope);
      for (const grove of nearbyGroves) {
        const distance = Math.hypot(x - grove.x, z - grove.z) / grove.radius;
        if (distance < 1) density += ((1 - distance) ** 2 * (0.95 + moisture)) / (1 + slope);
      }
      const chance = random();
      if (chance < density) candidates.push({ x, z, leafPatch });
      else {
        // Where no tree grows, the same draw decides on a shrub, by the
        // woodland cover this density implies. Shrubs go in after the trees.
        const clamped = Math.min(density, 0.99);
        const shrub = shrubFor((clamped - 0.05) / 0.9 + 0.08, (chance - clamped) / (1 - clamped));
        if (shrub !== undefined && (!model || (inside(x - 1, z - 1) && inside(x + 1, z + 1))))
          shrubs.push({ x, z, shrub });
      }
    }
  }
  // Plant in random order. The planter compares whole tiers, so a sapling can
  // grow beside a high canopy on a slope.
  while (candidates.length) {
    const index = Math.floor(random() * candidates.length);
    const { x, z, leafPatch } = candidates[index];
    candidates[index] = candidates[candidates.length - 1];
    candidates.pop();
    const sapling = random() < 0.27;
    const pine = leafPatch < 0.45;
    if (model && (!inside(x - 1.25, z - 1.25) || !inside(x + 1.25, z + 1.25))) continue;
    if (view.headroom(x, z) < (sapling ? 2 : 4)) continue;
    plantTree(x, elevation(x, z), z, pine ? "pine" : "broadleaf", sapling);
  }
  for (const { x, z, shrub } of shrubs)
    if (view.headroom(x, z) >= 1.25) plantTree(x, elevation(x, z), z, "shrub", false, shrub);

  const deck = footbridge(box, west, east, bridgeZ, elevation);

  return {
    mesh: buildMesh(),
    routes: trail.routes,
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 1),
    bounds,
    focus: new THREE.Vector3((west + east) / 2, deck, bridgeZ),
  };
}
