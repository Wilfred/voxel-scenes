import * as THREE from "three";
import { snowOnRoofs } from "./building";
import { christmasTree, snowman } from "./christmas";
import { cottageDoor, placeCottage, type Cottage } from "./cottage";
import { designNames, designsFor } from "./designs";
import { cellKey } from "./cells";
import type { GenerateOptions, Generated } from "./landscape";
import { clearings } from "./clearings";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { palette } from "./palette";
import { cellNoise, seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange, terraceCost, weightedSite } from "./sites";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { gableFirewood } from "./trail-details";
import { terrainTrail } from "./trails";
import { coverShare, standDensity, treePlanter } from "./trees";
import { reindeer, villageYard } from "./village";
import { at, glowBatch, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

// A hamlet in a snowbound dell at Christmas: deep snow over the fields,
// the roofs and the firs, a street of three houses across from a ringed
// green with a decorated tree at its centre, a snowman by a door, a frozen
// pond, and a reindeer grazing at the edge of the woods.
export function buildYuletide({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const extent = sceneExtent(density, model, 108, [30, 20]);
  const { radius, radiusX, radiusZ, bounds } = extent;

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

  const batch = voxelBatch();
  const { buildMesh } = batch;
  const land = landColumns(batch, { model, bounds });
  const box = snowOnRoofs(batch.box);
  const glow = glowBatch();
  const plantTree = treePlanter(box, designs, seed, true);
  const spruce = designNames.pine.indexOf("Norway spruce");
  const clear = clearings();

  const inBounds = (x: number, z: number) => Math.abs(x) <= radiusX - 6 && Math.abs(z) <= radiusZ - 6;
  let shoreX = Math.round(pond.x);
  while (frozen(shoreX, Math.round(pond.z))) shoreX--;
  // How far the ground toward the camera rises above the sightline to a
  // spot, `reach` cells either side. The vista looks down about 24 degrees.
  const hidden = (x: number, z: number, h: number, reach: number, field = natural) => {
    let excess = 0;
    for (let k = 1; k <= 12; k++)
      for (let dx = -reach; dx <= reach; dx++) excess = Math.max(excess, field(x + dx, z + reach + k) - h - 0.44 * k);
    return excess;
  };

  // The hamlet is a little street: three houses side by side facing the
  // camera across a straight lane. Across the lane, a short path leads out
  // to a round green with the Christmas tree at its centre, on whichever
  // stretch of the street the ground allows. Neighbouring doors differ by
  // at most one terrain unit, and the lane steps between them.
  const ring = 3;
  const spacing = 7;
  const row = [
    (designs.cottage + 1) % designNames.cottage.length,
    designs.cottage,
    (designs.cottage + 2) % designNames.cottage.length,
  ];
  const doorOffsets = row.map(design => Math.round(cottageDoor(design)));
  const layout = (x0: number, z: number) => {
    const lane = z + 2;
    const doors = doorOffsets.map((along, i) => ({ x: x0 + (i - 1) * spacing + along, z: lane }));
    // The lane runs a cell past each end house.
    return { lane, doors, ends: [x0 - spacing - 3, x0 + spacing + 3] };
  };
  const greenCost = (x: number, z: number) => {
    let moved = 0;
    const h = natural(x, z);
    for (let dz = -ring - 1; dz <= ring + 1; dz++)
      for (let dx = -ring - 1; dx <= ring + 1; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > ring + 1.5) continue;
        const px = x + dx,
          pz = z + dz;
        if (
          Math.abs(px) > radiusX - 2 ||
          Math.abs(pz) > radiusZ - 2 ||
          frozen(px, pz) ||
          (d <= ring + 0.5 && pondEdge(px, pz) < 0.5)
        )
          return Infinity;
        moved += Math.abs(natural(px, pz) - h);
      }
    return moved + hidden(x, z, h, ring) * 6;
  };
  // The cost of a street of houses, without its green.
  const streetCost = (x0: number, z: number) => {
    const { lane, doors, ends } = layout(x0, z);
    let cost = 0;
    for (let i = 0; i < 3; i++) {
      const x = x0 + (i - 1) * spacing;
      const range = footprintRange(
        natural,
        x,
        z,
        [-2, 2],
        [-1, 1],
        (px, pz) => !inBounds(px, pz) || pondEdge(px, pz) < 1.5,
      );
      if (!range || range.high - range.low > 1) return Infinity;
      cost += terraceCost(natural, x, z, 1) + hidden(x, z, natural(doors[i].x, lane), 2) * 4;
    }
    for (let x = ends[0]; x <= ends[1]; x++) if (!inBounds(x, lane) || pondEdge(x, lane) < 1) return Infinity;
    for (let i = 1; i < 3; i++) {
      const rise = Math.abs(natural(doors[i].x, lane) - natural(doors[i - 1].x, lane));
      if (rise > 2) return Infinity;
      cost += rise > 0.5 ? 20 * rise : rise * 6;
    }
    return cost + Math.hypot(x0 + 1, lane) * 0.3;
  };
  // The best green across the lane from a street, `gap` cells out, with
  // the path to it climbing at most a unit.
  const greenFor = (x0: number, lane: number) => {
    let best: { x: number; z: number; gap: number; cost: number } | undefined;
    for (let gap = 3; gap <= 5; gap++)
      for (let x = x0 - spacing; x <= x0 + spacing; x++) {
        const z = lane + gap + ring;
        let cost = greenCost(x, z) + Math.abs(x - x0) * 0.3 + (gap - 3) * 2;
        for (let k = 1; k < gap; k++) if (pondEdge(x, lane + k) < 1) cost = Infinity;
        const rise = Math.abs(natural(x, z) - natural(x, lane));
        cost += rise > 1 ? Infinity : rise * 6;
        if (cost < (best?.cost ?? Infinity)) best = { x, z, gap, cost };
      }
    return best;
  };
  const street = findSite(-20, 20, -12, -2, 1, (x, z) => {
    const cost = streetCost(x, z);
    return cost === Infinity ? cost : cost + (greenFor(x, z + 2)?.cost ?? Infinity);
  });
  if (!street) throw new Error("No site for the street");
  const { lane, doors: plannedDoors, ends } = layout(street.x, street.z);
  const { gap, ...centre } = greenFor(street.x, lane)!;

  // Pads level the green, the lane and the snowman's plot.
  const pads = new Map<string, number>();
  const houses: Cottage[] = [];
  const elevation = (x: number, z: number) =>
    houses.find(house => house.footprint(x, z))?.floor ??
    pads.get(cellKey(Math.round(x), Math.round(z))) ??
    natural(x, z);
  const centreHeight = natural(centre.x, centre.z);
  const onCircle = (x: number, z: number) => Math.hypot(x - centre.x, z - centre.z) <= ring + 0.5;
  // The green is levelled a cell beyond its ring, so the ring can round
  // its corners on level ground.
  for (let dz = -ring - 1; dz <= ring + 1; dz++)
    for (let dx = -ring - 1; dx <= ring + 1; dx++)
      if (Math.hypot(dx, dz) <= ring + 1.5) pads.set(cellKey(centre.x + dx, centre.z + dz), centreHeight);
  // Low drifts between the green and the camera are cut down in whole
  // layers below the sightline, so they hide none of it.
  for (let k = 1; k <= 14; k++)
    for (let dx = -ring - 2 - k / 3; dx <= ring + 2 + k / 3; dx++) {
      const x = Math.round(centre.x + dx),
        z = centre.z + ring + k;
      const sightline = centreHeight + Math.floor(0.88 * k) / 2;
      const drift = natural(x, z) - sightline;
      if (drift > 0 && drift <= 0.5 && !frozen(x, z)) pads.set(cellKey(x, z), sightline);
    }
  // The lane keeps each doorstep's height and climbs between them in
  // half-unit treads, as does the path across to the green.
  const ramp = (h0: number, h1: number, t: number) => h0 + Math.round(2 * (h1 - h0) * t) / 2;
  const landings = plannedDoors.map(door => ({ x: door.x, h: natural(door.x, door.z) }));
  for (let x = ends[0]; x <= ends[1]; x++) {
    const next = landings.findIndex(landing => landing.x >= x);
    const b = landings[next < 0 ? landings.length - 1 : next],
      a = next > 0 ? landings[next - 1] : b;
    pads.set(cellKey(x, lane), ramp(a.h, b.h, b.x === a.x ? 0 : (x - a.x) / (b.x - a.x)));
  }
  const laneHeight = pads.get(cellKey(centre.x, lane))!;
  for (let k = 1; k < gap; k++) pads.set(cellKey(centre.x, lane + k), ramp(laneHeight, centreHeight, k / gap));
  row.forEach((design, i) => {
    const x = street.x + (i - 1) * spacing;
    const house = placeCottage(
      box,
      elevation,
      { left: x, right: x, back: street.z, front: street.z },
      design,
      () => 0,
      clear,
    );
    if (house) houses.push(house);
  });
  const cottage = houses[1];

  const doors = houses.map(house => house.door);
  const level = nearestCell(elevation);

  // The ring runs round the green in two halves, and paths radiate from it
  // to each door, down to the ice and out along a lane. All are swept down
  // to the rock, so they read from afar.
  const inside = (x: number, z: number) => Math.hypot(x - centre.x, z - centre.z) < ring - 0.6;
  const trail = terrainTrail(
    elevation,
    (x, z) => !frozen(x, z) && !inside(x, z) && !houses.some(house => house.footprint(x, z)),
  );
  const rim: [number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const angle = (i / 16) * 2 * Math.PI;
    const cell: [number, number] = [
      centre.x + Math.round(ring * Math.cos(angle)),
      centre.z + Math.round(ring * Math.sin(angle)),
    ];
    if (!rim.length || rim[rim.length - 1].join() !== cell.join()) rim.push(cell);
  }
  const half = rim.findIndex(([x]) => x === centre.x - ring);
  trail.route(rim.slice(0, half + 1));
  trail.route(rim.slice(half));
  const nearestRim = (x: number, z: number) =>
    rim.reduce((best, cell) =>
      Math.hypot(cell[0] - x, cell[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? cell : best,
    );
  // The street runs straight past the doors, a path crosses from the
  // middle door to the green, and the street leaves the hamlet as a lane
  // toward the nearer side of the scene.
  const walk: [number, number][] = [];
  for (let x = ends[0]; x <= ends[1]; x++) walk.push([x, lane]);
  trail.route(walk);
  const crossing: [number, number][] = [];
  for (let z = lane; z <= centre.z - ring; z++) crossing.push([centre.x, z]);
  trail.route(crossing);
  const shore: [number, number] = [shoreX, Math.round(pond.z)];
  trail.route([nearestRim(...shore), shore]);
  const exit = street.x > 0 ? 1 : -1;
  const laneEnd: [number, number] = [exit * Math.min(radiusX - 1, 40), Math.round(lane + 4 + 6 * relief(19, 7))];
  trail.route([[exit > 0 ? ends[1] : ends[0], lane], laneEnd]);
  clear.add(trail.near);
  const dry = (x: number, z: number) =>
    Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1 && !frozen(x, z) && pondEdge(x, z) > 0.5;
  const inDell = (x: number, z: number) => dry(x, z) && !trail.near(Math.round(x), Math.round(z));
  const free = (x: number, z: number) =>
    inDell(x, z) && !onCircle(x, z) && houses.every(house => Math.hypot(x - house.x, z - house.z) > 3);

  christmasTree(at(box, centre.x, centreHeight, centre.z), at(glow.box, centre.x, centreHeight, centre.z));
  clear.circle(centre, ring + 1);

  const stack = gableFirewood(box, elevation, cottage, inDell);
  if (stack) clear.circle(stack, 2);
  const yards = placeOutbuildings(
    box,
    outbuildingsFor(density, ["shelter", "store"]),
    trail.cells(),
    1,
    level,
    (x, z) => free(x, z) && (!stack || Math.hypot(x - stack.x, z - stack.z) > 2),
  );
  clear.add(yards.near);
  clear.add(yards.onPath);
  // The snowman may stand at the edge of a path.
  const open = (x: number, z: number) =>
    dry(x, z) &&
    !trail.has(Math.round(x), Math.round(z)) &&
    !onCircle(x, z) &&
    houses.every(house => !house.footprint(x, z) && Math.hypot(x - house.door.x, z - house.door.z) >= 1.5) &&
    !yards.near(x, z) &&
    (!stack || Math.hypot(x - stack.x, z - stack.z) > 1.5);
  const yard = villageYard(box, level, open, glow.box);
  clear.add((x, z) => yard.near(x, z, 1.5));

  // The snowman stands in a front garden beside a door, facing the camera,
  // on the level cells nearest a spot two cells to one side of the step.
  let snowmanSite: { x: number; z: number; cost: number } | undefined;
  for (const house of houses) {
    const [fx, fz] = house.forward;
    for (const side of [-1, 1]) {
      const tx = house.door.x + fx + side * 2 * fz,
        tz = house.door.z + fz - side * 2 * fx;
      const site = findSite(tx - 2, tx + 2, tz - 2, tz + 2, 1, (x, z) => {
        let moved = 0;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!open(x + dx, z + dz)) return Infinity;
            moved += Math.abs(elevation(x + dx, z + dz) - elevation(x, z));
          }
        return moved * 2 + Math.hypot(x - tx, z - tz) + Math.abs(elevation(x, z) - house.floor);
      });
      if (!site) continue;
      // Prefer the doors nearest the camera, where the snowman shows.
      const cost = Math.hypot(site.x - tx, site.z - tz) - 0.2 * site.z;
      if (!snowmanSite || cost < snowmanSite.cost) snowmanSite = { ...site, cost };
    }
  }
  if (!snowmanSite) throw new Error("No site for the snowman");
  const snowmanHeight = elevation(snowmanSite.x, snowmanSite.z);
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) pads.set(cellKey(snowmanSite.x + dx, snowmanSite.z + dz), snowmanHeight);
  if (!yard.place(snowman, snowmanSite.x, snowmanSite.z, 0.6, 3)) throw new Error("No site for the snowman");

  // Keep the green between the doors and the ring open, and the ground in
  // front of the houses and the snowman, so no tree hides them.
  const gathered = [
    ...doors,
    snowmanSite,
    { x: centre.x - ring, z: centre.z + ring },
    { x: centre.x + ring, z: centre.z - ring },
  ];
  const [west, east] = [Math.min(...gathered.map(p => p.x)) - 2, Math.max(...gathered.map(p => p.x)) + 2];
  const [north, south] = [Math.min(...gathered.map(p => p.z)) - 1, Math.max(...gathered.map(p => p.z)) + 2];
  clear.add((x, z) => x >= west && x <= east && z >= north && z <= south);
  for (const site of [...houses, snowmanSite])
    clear.add((x, z) => Math.abs(x - site.x) <= 3 && z > site.z && z - site.z <= 10);
  // Snowy spruces cover about two fifths of the hills round the dell,
  // thinning toward the hamlet, with an open snowfield running down past
  // the pond toward the camera.
  const cover = coverShare(
    (x, z) =>
      relief(x + 41, z - 67) +
      0.35 * THREE.MathUtils.smoothstep(Math.hypot(x - centre.x, z - centre.z), 10, 30) -
      0.5 * Math.exp(-((x - pond.x) ** 2 / 200 + (z - pond.z - 8) ** 2 / 120)),
    radius,
    (x, z) => pondEdge(x, z) >= 0.5,
    0.4,
  );
  // A reindeer grazes in the open at the edge of the woods, well away from
  // the houses, with the trees cleared between it and the camera.
  const edge = (x: number, z: number) => {
    // Depth foreshortens toward the camera, so separation counts mostly
    // across the view. The site stays within the framed land.
    const apart = (p: { x: number; z: number }) => Math.hypot(x - p.x, 0.5 * (z - p.z));
    if (Math.abs(x - centre.x) > 24 || z < centre.z - 12 || z > centre.z + 14) return 0;
    if (Math.abs(x) > radiusX - 4 || Math.abs(z) > radiusZ - 4) return 0;
    if ([...houses, centre].some(p => apart(p) < 12)) return 0;
    if (pondEdge(x, z) < 1.5 || trail.near(x, z) || yards.near(x, z) || yard.near(x, z, 2)) return 0;
    const h = elevation(x, z);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) if (elevation(x + dx, z + dz) !== h || frozen(x + dx, z + dz)) return 0;
    if (hidden(x, z, h, 1, elevation) > 0.5) return 0;
    // Best beside established woods, at the edge of open snow, and nearer
    // the hamlet rather than further.
    let woods = 0;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) woods = Math.max(woods, cover(x + dx, z + dz));
    return (
      (0.02 + THREE.MathUtils.smoothstep(woods, 0.25, 0.4)) *
      (1 - THREE.MathUtils.smoothstep(Math.max(cover(x, z), cover(x, z + 3), cover(x, z + 6)), 0.1, 0.3)) *
      (1 - THREE.MathUtils.smoothstep(apart(centre), 14, 24))
    );
  };
  const grazer = weightedSite(-radiusX, radiusX, -radiusZ, radiusZ, 1, edge, wildlife);
  if (grazer) {
    const h = elevation(grazer.x, grazer.z);
    // Side on to the camera, so its antlers and red nose show.
    const turn = wildlife() < 0.5 ? 0 : 2;
    reindeer(at(box, grazer.x, h, grazer.z, turn), at(glow.box, grazer.x, h, grazer.z, turn));
    clear.circle(grazer, 1.5);
    clear.add((x, z) => Math.abs(x - grazer.x) <= 1.5 && z > grazer.z && z - grazer.z <= 10);
  } else {
    const openSnow = (x: number, z: number) => 0.05 + Math.max(0, 0.2 - cover(x, z));
    const grazing = { random: wildlife, habitat: openSnow, spread: 10 };
    if (
      !yard.place(reindeer, pond.x - 3, Math.min(pond.z + 6, radiusZ - 3), 0.7, false, grazing) &&
      !yard.place(reindeer, cottage.x - 6, cottage.z + 5, 0.7, false, grazing)
    )
      throw new Error("No site for the reindeer");
  }

  eachCell(extent, random, (x, z, chance, sapling) => {
    const path = trail.height(x, z);
    const h = path ?? elevation(x, z);
    if (frozen(x, z)) {
      land.solid(x, z, h, palette.mud);
      // Snow drifts across the ice in patches, thicker near the bank.
      const drift = cellNoise(x, z, 1, phase) < 0.05 + 0.5 * Math.max(0, 1 + 4 * pondEdge(x, z));
      box(x, h + 0.125, z, 1, 0.25, 1, drift ? palette.white : palette.water.frozen);
      return;
    }
    const slope = Math.max(...[-1, 1].flatMap(d => [elevation(x + d, z), elevation(x, z + d)]).map(n => h - n));
    const trodden = path !== undefined || yards.onPath(x, z);
    const color = trodden || slope > 2.5 || (crag(x, z) > 0 && slope >= 1) ? palette.stone : palette.white;
    // Snow lies a half-unit deep over soil and the rock beneath, which a
    // rectangular model shows on its cut faces. Where the ground drops a
    // whole unit or more, the snow caps bare rock.
    const steep = !trodden && slope >= 1;
    land.cell(x, z, h, color, { bedrock: steep ? h - 0.5 : h - 2.5 + 2 * relief(x + 76, z - 43), solid: !steep });
    if (Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1 || clear.covers(x, z) || frozen(x, z)) return;
    // Keep the banks open so the ice shows from the cottage.
    if (pondEdge(x, z) < 0.5) return;
    // Clusters of spruces stand laden with snow, more of them up the hills.
    const laden = relief(3 * x - 7, 3 * z + 61) + h / 40 > 0.3;
    if (chance < standDensity(cover(x, z))) plantTree(x, h, z, "pine", sapling < 0.25, spruce, laden);
  });

  return {
    mesh: buildMesh(),
    chimneys: houses.map(house => house.chimney),
    routes: trail.routes,
    // Frame the street and its green together.
    focus: new THREE.Vector3(centre.x, centreHeight, (lane + centre.z) / 2),
    bounds,
    extras: [glow.buildMesh()],
    depth: riverDepthMap(() => 0, 2 * radius + 1),
  };
}
