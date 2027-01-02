import * as THREE from "three";
import { cardinal, diagonal, plot, toPlot, type Cell } from "./cells";
import { clearings } from "./clearings";
import { designsFor } from "./designs";
import type { GenerateOptions, Generated } from "./landscape";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import { bankApproach, findSite, levelGround, riverBanks } from "./sites";
import { cachedLattice, insideBounds, landColumns, terrainField } from "./terrain";
import { footbridge, waypost } from "./trail-details";
import { terrainTrail } from "./trails";
import { shrubFor, treePlanter } from "./trees";
import { deer, villageYard } from "./village";
import { voxelBatch } from "./voxels";
import { vistaEye, vistaReach } from "./framing";
import { sightlines } from "./sightline";
import { weatheredLand } from "./erosion";
import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";
import { ducksOnWater, gatheringSite } from "./wildlife";
import { riverDepthMap } from "./water";

// How the scene is framed, which sets where the vista's camera stands.
export const woodsFraming = { modelHeight: 95, pitch: 15 };

export function buildWoods({ seed, model, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);

  const wildlife = wildlifeRandom(seed);
  const phase = random() * 2 * Math.PI;
  const radius = 246;
  const bends = new Map<number, number>();
  function riverX(z: number) {
    let x = bends.get(z);
    if (x === undefined) {
      x = 28 * relief(66, z) + 8 * Math.sin(z * 0.05 + phase);
      bends.set(z, x);
    }
    return x;
  }
  function bankDistance(x: number, z: number) {
    return Math.abs(x - riverX(z)) - 6 - 1.6 * Math.cos(z * 0.095);
  }
  function landform(x: number, z: number) {
    const bank = bankDistance(x, z);
    const shoulder = 1 - Math.exp(-Math.max(0, bank) / 34);
    return bank < 0 ? bank * 0.75 : shoulder * (32 + 28 * relief(x, z));
  }
  const weathered = weatheredLand(seed, radius + 4, landform, (x, z) => bankDistance(x, z) < 0);
  function layer(height: number) {
    return Math.floor(height) + 0.5;
  }
  const elevation = cachedLattice((x, z) => layer(weathered.height(x, z)), radius + 40);
  const level = nearestPlot(elevation);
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
    const reach = vistaReach(woodsFraming.modelHeight);
    return sightlines(elevation, vistaEye(focus, 0, woodsFraming.pitch, reach));
  }
  // Cross where the banks are close and easily reached, and where no hill
  // hides the bridge or the ground its paths climb from the vista.
  const range = 40;
  const crossing = findSite(0, 0, -6 - range, -6 + range, 2, (_, z) => {
    const { west, east } = banks(z);
    if (elevation(east, z + 2) <= 0 && elevation(east, z - 2) <= 0) return Infinity;
    const view = viewOf(z);
    let hidden = 0;
    for (let x = west; x <= east; x += plot) hidden += 2 * Math.min(4, view.hidden(x, elevation(west, z), z));
    for (let out = 2; out <= 32; out += plot)
      for (const x of [west - out, east + out]) hidden += 0.5 * Math.min(4, view.hidden(x, elevation(x, z), z));
    return east - west + bankApproach(elevation, west, east, z) + Math.abs(z + 6) * 0.1 + hidden;
  })!;
  const bridgeZ = crossing.z;
  const { west, east } = banks(bridgeZ);

  const centreX = (west + east) / 2;
  const centreZ = bridgeZ;
  const width = 2 * 86 + 2;
  const depth = 2 * 60 + 2;
  // Snap the sides to terrain cell boundaries.
  const left = plot * Math.floor(centreX / plot) - width / 2;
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
    return Math.hypot(x - centreX, z - bridgeZ) < 60;
  }
  // Start on each bridge landing. Stay on the bank until the route has
  // climbed out of the channel, then turn towards the forest tracks.
  const signZ = elevation(east, bridgeZ + 2) > 0 ? bridgeZ + 2 : bridgeZ - 2;
  const sign = { x: east, z: signZ };
  const trail = terrainTrail(
    elevation,
    (x, z) => elevation(x, z) > 0 && Math.abs(x) <= radius && (x !== sign.x || z !== sign.z),
  );
  const forkX = east + 18;
  for (const [bank, side] of [
    [west, -1],
    [east, 1],
  ]) {
    let x = bank + 18 * side,
      z = bridgeZ;
    const points: [number, number][] = [
      [bank, z],
      [x, z],
    ];
    // Survey successive passes across the hills. Local slope and distance
    // determine the tread between these longer-distance destinations.
    while (Math.abs(x) < radius) {
      x = side * Math.min(radius, side * x + 24);
      const line = bridgeZ + side * (12 + 52 * relief(x, 102));
      const pass = findSite(x, x, z - 18, z + 18, 2, (px, pz) =>
        side * (px - riverX(pz)) < 10
          ? Infinity
          : elevation(px, pz) +
            0.45 * Math.abs(pz - line) +
            (nearBridge(px, pz) ? 3 * Math.min(8, view.hidden(px, elevation(px, pz), pz)) : 0),
      );
      if (pass) z = pass.z;
      points.push([x, z]);
    }
    trail.route(points);
  }
  // The river track departs the eastern trail for the upstream woods.
  const branch: [number, number][] = [[forkX, bridgeZ]];
  for (let z = bridgeZ - 16; z >= -radius; z -= 16) {
    branch.push([toPlot(riverX(z) + 26 + 12 * relief(146, z)), z]);
  }
  trail.route(branch);
  clear.add(trail.near);
  const junction = findSite(forkX - 24, forkX + 24, bridgeZ - 20, bridgeZ + 20, 2, (x, z) =>
    trail.has(x, z) && cardinal.filter(([dx, dz]) => trail.has(x + dx * plot, z + dz * plot)).length >= 3
      ? Math.hypot(x - forkX, z - bridgeZ)
      : Infinity,
  );
  const signs = [sign];
  if (junction) {
    const verge = [...cardinal, ...diagonal]
      .map(([dx, dz]) => ({ x: junction.x + dx * plot, z: junction.z + dz * plot }))
      .find(p => !trail.has(p.x, p.z) && elevation(p.x, p.z) > 0 && Math.abs(p.x - east) > 4);
    if (verge) signs.push(verge);
  }
  for (const p of signs) {
    waypost(box, p.x, elevation(p.x, p.z), p.z, true);
    clear.circle(p, 4);
  }
  function awayFromSigns(x: number, z: number) {
    return signs.every(p => Math.hypot(x - p.x, z - p.z) > 2);
  }
  // Feet wear the path a second plot wide on the camera's side, cutting the
  // ground there down to the tread so that it doesn't hide the path.
  function wornHeight(x: number, z: number) {
    const tread = trail.height(x, z);
    if (tread !== undefined) return tread;
    const beside = trail.height(x, z - plot) ?? trail.height(x - plot, z);
    const h = elevation(x, z);
    if (beside === undefined || h < 0 || h > beside + 2 || h < beside - 1) return undefined;
    return awayFromSigns(x, z) ? Math.min(h, beside) : undefined;
  }
  function waterDepth(x: number, z: number) {
    return -level(x, z);
  }
  function swimmingDepth(x: number, z: number) {
    return Math.abs(z - bridgeZ) < 2 || (model && !inside(x, z)) ? 0 : waterDepth(x, z);
  }
  // Wildlife keeps within the frame of a rectangular model, about the bridge.
  const area = { left, right: left + width, back, front: back + depth };
  const bridge = { x: centreX, z: bridgeZ };
  ducksOnWater(box, 2, area, bridge, 0, 40, swimmingDepth, wildlife);

  const yard = villageYard(
    box,
    level,
    (x, z) => (!model || inside(x, z)) && !trail.near(toPlot(x), toPlot(z)) && awayFromSigns(x, z),
  );
  clear.add((x, z) => yard.near(x, z, 3));
  // Keep the bridge approaches open.
  clear.add((x, z) => Math.abs(z - bridgeZ) < 6 && x >= west - 4 && x <= east + 4);
  // Thin the woods in front of the bridge and the paths near it. Where a hill
  // hides the path, leave its trees.
  for (let x = west; x <= east; x += plot) view.keepOpen(x, elevation(west, bridgeZ), bridgeZ);
  for (const { x, z } of trail.cells()) {
    const h = trail.height(x, z)!;
    if (nearBridge(x, z) && !view.hidden(x, h, z)) view.keepOpen(x, h, z);
  }
  // Seed stands along each bank independently, with gaps between seed sources.
  const groves: { x: number; z: number; radius: number }[] = [];
  for (const side of [-1, 1]) {
    for (let z = -radius; z <= radius; z += 18 + random() * 26) {
      groves.push({ x: riverX(z) + side * (14 + random() * 20), z, radius: 8 + random() * 12 });
      groves.push({ x: riverX(z) + side * (38 + random() * 44), z: z + 10, radius: 10 + random() * 12 });
    }
  }
  function groveEdge(x: number, z: number) {
    const distance = Math.min(...groves.map(g => Math.abs(Math.hypot(x - g.x, z - g.z) - g.radius)));
    return 0.05 + 4 / (4 + distance * distance);
  }
  const haunt = gatheringSite(
    area,
    bridge,
    0,
    40,
    (x, z) => (elevation(x, z) > 1 && levelGround(elevation, x, z) && !trail.near(x, z) ? groveEdge(x, z) : 0),
    wildlife,
  );
  if (haunt) {
    // The deer looks out from the nearest grove.
    function fromEdge({ x, z }: Cell, g: (typeof groves)[number]) {
      return Math.abs(Math.hypot(x - g.x, z - g.z) - g.radius);
    }
    const grove = groves.reduce((a, b) => (fromEdge(haunt, b) < fromEdge(haunt, a) ? b : a));
    const outward = Math.atan2(grove.z - haunt.z, haunt.x - grove.x);
    yard.graze(deer, haunt.x, haunt.z, 1.4, outward, { random: wildlife, habitat: groveEdge });
  }
  const ground = blockHeights(
    (x, z) => wornHeight(x, z) ?? elevation(x, z),
    (x, z) => clear.occupied(x, z) || wornHeight(x, z) !== undefined,
    (x, z) => layer(weathered.between(x, z)),
    radius + 4,
  );
  const candidates: { x: number; z: number; leafPatch: number }[] = [];
  const shrubs: { x: number; z: number; shrub: number }[] = [];
  for (let z = -radius; z <= radius; z += plot) {
    const nearbyGroves = groves.filter(grove => Math.abs(z - grove.z) < grove.radius);
    for (let x = -radius; x <= radius; x += plot) {
      const pathHeight = wornHeight(x, z);
      const h = pathHeight ?? elevation(x, z);
      const leafPatch = 2 * relief(x + 186, z - 142);
      if (!model || inside(x, z)) {
        eachBlock(x, z, (x, z) => {
          const h = ground(x, z);
          const color =
            h < 0
              ? palette.mud
              : weathered.rocky(x, z, ground)
                ? palette.stone
                : h < 2
                  ? palette.sand
                  : grassShade(h / 48 + 0.25 * relief(x - 58, z + 94));
          // Feet leave no path on the sandy banks.
          const trodden = pathHeight !== undefined && color !== palette.sand;
          land.block(x, z, h, trodden ? palette.tan : color, { water: h < 0 ? 0 : undefined, solid: true });
        });
      }
      if (h < 1 || clear.covers(x, z)) continue;

      const bankDistance = Math.abs(x - riverX(z));
      const slope = Math.hypot(elevation(x + 2, z) - h, elevation(x, z + 2) - h);
      const moisture = Math.exp(-((bankDistance - 18) ** 2) / 260);
      let density = 0.009 + (0.7 * Math.max(0, leafPatch) ** 2) / (2 + slope);
      for (const grove of nearbyGroves) {
        const distance = Math.hypot(x - grove.x, z - grove.z) / grove.radius;
        if (distance < 1) density += (2 * (1 - distance) ** 2 * (0.95 + moisture)) / (2 + slope);
      }
      const chance = random();
      if (chance < density) candidates.push({ x, z, leafPatch });
      else {
        // Where no tree grows, the same draw decides on a shrub, by the
        // woodland cover this density implies. Shrubs go in after the trees.
        const clamped = Math.min(density, 0.99);
        const shrub = shrubFor((clamped - 0.05) / 0.9 + 0.08, (chance - clamped) / (1 - clamped));
        if (shrub !== undefined && (!model || (inside(x - 2, z - 2) && inside(x + 2, z + 2))))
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
    if (model && (!inside(x - 2.5, z - 2.5) || !inside(x + 2.5, z + 2.5))) continue;
    if (view.headroom(x, z) < (sapling ? 4 : 8)) continue;
    plantTree(x, rootHeight(ground, x, z), z, pine ? "pine" : "broadleaf", sapling);
  }
  for (const { x, z, shrub } of shrubs)
    if (view.headroom(x, z) >= 2.5) plantTree(x, rootHeight(ground, x, z), z, "shrub", false, shrub);

  const deck = footbridge(box, west, east, bridgeZ, elevation);

  return {
    mesh: buildMesh(),
    routes: trail.routes,
    depth: riverDepthMap((x, z) => -elevation(x, z), 2 * radius + 2),
    bounds,
    focus: new THREE.Vector3((west + east) / 2, deck, bridgeZ),
  };
}
