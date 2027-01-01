import * as THREE from "three";
import { snowOnRoofs } from "./building";
import { christmasTree, snowman } from "./christmas";
import { placeCottage } from "./cottage";
import { designNames, designsFor } from "./designs";
import { beddedRock, weatheredLand } from "./erosion";
import { cellKey, type Cell } from "./cells";
import type { GenerateOptions, Generated } from "./landscape";
import { clearings } from "./clearings";
import { farmland, livestock } from "./fences";
import { buildOutbuilding, outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { palette } from "./palette";
import { cellNoise, seededRandom } from "./random";
import { findSite, footprintRange, terraceCost } from "./sites";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { firewood, footbridge, gableFirewood } from "./trail-details";
import { terrainTrail } from "./trails";
import { coverShare, standDensity, treePlanter } from "./trees";
import { towardCamera, vistaReach } from "./framing";
import { cardsFor } from "./variety";
import { cart, flyingSleigh, stall, villageYard } from "./village";
import { at, glowBatch, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

// The lie of the land round the hamlet. The plain dell has its pond to the
// front and right of the cottage.
type Dell = {
  pond: { x: number; z: number; rx: number; rz: number };
  // A frozen river in place of the pond, by its half-width.
  river?: number;
  // The height of the hills, their unevenness and how high those toward the
  // camera stand against those behind.
  hills: number;
  rough: number;
  front: number;
  // A mountain standing over the hamlet.
  peak?: { x: number; z: number; r: number; top: number };
  // The share of the land under trees.
  woods: number;
  pitch: number;
};

function plannedDell(plan: string, random: () => number): Dell {
  function between(a: number, b: number) {
    return a + random() * (b - a);
  }
  const pond = { x: 3 + random() * 4, z: 4 + random() * 2, rx: 6 + random() * 2, rz: 3.5 + random() };
  const plain = { pond, hills: 6, rough: 9, front: 0.7, woods: 0.4, pitch: yuletideFraming.pitch };
  switch (plan) {
    // A wide frozen lake with the hamlet on its far shore.
    case "lake":
      return {
        ...plain,
        pond: { x: between(-3, 5), z: 21, rx: between(24, 30), rz: between(11, 13) },
        front: 0.15,
        pitch: 20,
      };
    // A frozen river winding past, with a bridge over it.
    case "river":
      return { ...plain, pond: { x: 12, z: 5, rx: 3, rz: 3 }, river: between(2.4, 3.4), front: 0.4 };
    // A mountain fills the sky behind, above the trees.
    case "peak":
      return {
        ...plain,
        hills: 4,
        rough: 6,
        peak: { x: between(-14, 14), z: -46, r: between(17, 21), top: between(27, 31) },
        woods: 0.3,
        pitch: 15,
      };
    // Deep forest pressing in round a small clearing.
    case "clearing":
      return { ...plain, pond: { ...pond, rx: 3.5, rz: 2.5 }, hills: 4, rough: 5, woods: 0.8, pitch: 28 };
    // Open, windswept fells with hardly a tree.
    case "fell":
      return { ...plain, hills: 7, rough: 14, front: 0.5, woods: 0.05, pitch: 18 };
    default:
      return plain;
  }
}

// How far the vista looks down on the hamlet, in degrees, and the
// half-height of the model's frame, which sets the vista's distance. The
// sleigh is placed to suit them.
export const yuletideFraming = { pitch: 24, modelHeight: 26 };

// A hamlet in a snowbound dell at Christmas: deep snow over the fields,
// the roofs and the firs, three houses round a ringed green with a
// decorated tree at its centre, a snowman by a door and a frozen pond, with
// Santa's sleigh flying over.
export function buildYuletide({
  seed,
  model,
  density,
  designs = designsFor(seed),
  cards = cardsFor("christmas", seed)!,
}: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const extent = sceneExtent(density, model, 108, [30, 20]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The pond lies in front of the cottage, toward the camera.
  const { plan, feature } = cards;
  const dell = plannedDell(plan, random);
  const { pond } = dell;
  const phase = random() * Math.PI * 2;
  // Half the dells are mirrored, with the pond to the left.
  const flip = random() < 0.5 ? -1 : 1;
  pond.x *= flip;
  // The river comes down from the hills behind and winds toward the camera.
  function riverX(z: number) {
    return pond.x + flip * (3.5 * (Math.sin(z / 9 + phase) - Math.sin(pond.z / 9 + phase)) - z * 0.12);
  }
  function pondEdge(x: number, z: number) {
    if (dell.river) return Math.abs(x - riverX(z)) / dell.river - 1;
    const angle = Math.atan2((z - pond.z) / pond.rz, (x - pond.x) / pond.rx);
    const edge = 1 + 0.12 * Math.sin(3 * angle + phase) + 0.08 * Math.cos(5 * angle - phase);
    // Measure a big lake's banks in pond-sized steps rather than its own radii.
    return (Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) - edge) * Math.max(1, pond.rz / 4.5);
  }
  function frozen(x: number, z: number) {
    return pondEdge(x, z) < 0;
  }
  const toward = towardCamera(0);
  const slope = Math.tan(THREE.MathUtils.degToRad(dell.pitch));
  // The land in front of the hamlet rises at most half as steeply as the
  // vista looks down, so no hill hides the houses.
  function foreground(x: number, z: number) {
    const along = x * toward.x + z * toward.z,
      across = Math.abs(x * toward.z - z * toward.x);
    const aside = THREE.MathUtils.smoothstep(across, 12, 30) + THREE.MathUtils.smoothstep(-along, 0, 8);
    return 0.5 * slope * Math.max(0, along - 4) + 40 * aside;
  }
  // A level dell, with snowy hills rising higher behind the cottage than in
  // front of it. Weathering leaves crags of the harder rock standing from
  // them.
  function landform(x: number, z: number) {
    const d = Math.hypot(x / 1.4, z + 4);
    const behind = dell.front + (1.3 - dell.front) * THREE.MathUtils.smoothstep(-z, -12, 12);
    const rise = THREE.MathUtils.smoothstep(d, 6, 22);
    const hills = (dell.hills + dell.rough * relief(x, z)) * behind * rise;
    const { peak } = dell;
    // The mountain steepens toward a ragged summit.
    const away = peak ? Math.hypot((x - peak.x) / 1.3, z - peak.z) / peak.r : Infinity;
    const mountain = peak ? peak.top * Math.exp(-1.6 * away) * (1 + 0.2 * relief(2 * x + 11, 2 * z - 5)) : 0;
    // The land falls to a wide lake or river rather than walling it in.
    const banks = plan === "lake" || dell.river ? THREE.MathUtils.smoothstep(pondEdge(x, z), 0, 3) : 1;
    // Low drifts and hummocks roll across the dell itself.
    const drifts = 1.5 * Math.max(0, relief(1.7 * x + 31, 1.7 * z - 17)) * THREE.MathUtils.smoothstep(d, 4, 10);
    return Math.min((hills + drifts) * banks, foreground(x, z)) + mountain;
  }
  // Rock softer than other scenes' wears the crags of steep hills back to
  // snowy slopes rather than tall, blocky cliffs.
  const rock = beddedRock(seed);
  const weathered = weatheredLand(
    seed,
    radius + 2,
    (x, z) => (frozen(x, z) ? -0.5 : landform(x, z)),
    frozen,
    (x, y, z) => 0.5 * rock(x, y, z),
  );
  const natural = cachedLattice((x, z) => {
    if (frozen(x, z)) return 0.5;
    return 1 + Math.round(2 * Math.max(0, weathered.height(x, z))) / 2;
  }, radius + 2);

  const batch = voxelBatch();
  const { buildMesh } = batch;
  const land = landColumns(batch, { model, bounds });
  const box = snowOnRoofs(batch.box);
  const glow = glowBatch();
  const plantTree = treePlanter(box, designs, seed, true);
  const spruce = designNames.pine.indexOf("Norway spruce");
  const clear = clearings();

  const cottage = placeCottage(
    box,
    natural,
    flip > 0 ? { left: -12, right: -2, back: -10, front: -3 } : { left: 2, right: 12, back: -10, front: -3 },
    designs.cottage,
    (x, z) => (pondEdge(x, z) < 1.5 ? Infinity : Math.hypot(x + 6 * flip, z + 5) * 0.3),
    clear,
  )!;
  const { x: cabinX, z: cabinZ } = cottage;
  // Pads levelled for the green and the snowman.
  const pads = new Map<string, number>();
  const houses = [cottage];
  function elevation(x: number, z: number) {
    return (
      houses.find(house => house.footprint(x, z))?.floor ??
      pads.get(cellKey(Math.round(x), Math.round(z))) ??
      natural(x, z)
    );
  }
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX - 6 && Math.abs(z) <= radiusZ - 6;
  }

  let shoreX = Math.round(pond.x),
    shoreZ = Math.round(pond.z);
  if (plan === "lake") {
    // The path meets a lake at the near point of its shore.
    shoreX = cottage.door.x + 6 * flip;
    while (frozen(shoreX, shoreZ)) shoreZ--;
  } else while (frozen(shoreX, shoreZ)) shoreX -= flip;
  // The hamlet's centre is a round green ringed by a cobbled path, with the
  // Christmas tree in the middle, a few steps out from the cottage door
  // toward the pond. It takes the dry ground there that needs the least
  // moved, and is levelled.
  const ring = 3;
  // How far the ground toward the camera rises above the sightline to a
  // spot, `reach` cells either side. The vista looks down about 24 degrees.
  function hidden(x: number, z: number, h: number, reach: number, field = natural) {
    let excess = 0;
    for (let k = 1; k <= 12; k++)
      for (let dx = -reach; dx <= reach; dx++) excess = Math.max(excess, field(x + dx, z + reach + k) - h - 0.44 * k);
    return excess;
  }
  const target = { x: Math.round((cottage.door.x + shoreX) / 2), z: cottage.door.z + ring + 2 };
  const green = findSite(target.x - 8, target.x + 8, target.z - 2, target.z + 6, 1, (x, z) => {
    let moved = 0;
    const h = natural(x, z);
    for (let dz = -ring - 1; dz <= ring + 1; dz++)
      for (let dx = -ring - 1; dx <= ring + 1; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > ring + 1) continue;
        const px = x + dx,
          pz = z + dz;
        if (!inBounds(px, pz) || cottage.footprint(px, pz) || (cottage.door.x === px && cottage.door.z === pz))
          return Infinity;
        if (frozen(px, pz) || (d <= ring + 0.5 && pondEdge(px, pz) < 0.5)) return Infinity;
        moved += Math.abs(natural(px, pz) - h);
      }
    return moved + Math.hypot(x - target.x, z - target.z) + hidden(x, z, h, ring) * 6;
  });
  if (!green) throw new Error("No site for the green");
  const centre: Cell = green;
  const centreHeight = natural(centre.x, centre.z);
  function onCircle(x: number, z: number) {
    return Math.hypot(x - centre.x, z - centre.z) <= ring + 0.5;
  }
  for (let dz = -ring; dz <= ring; dz++)
    for (let dx = -ring; dx <= ring; dx++)
      if (onCircle(centre.x + dx, centre.z + dz)) pads.set(cellKey(centre.x + dx, centre.z + dz), centreHeight);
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

  // Two neighbours face the green: one in a row beside the cottage, the
  // other turned to face across it from the far side, none in front of the
  // ice, so every house shows from the camera.
  const facings: [number, number][] = [
    [0, 1],
    [1, 0],
    [-1, 0],
  ];
  for (const offset of [1, 2]) {
    const design = (designs.cottage + offset) % designNames.cottage.length;
    const first = houses[1];
    let best: { x: number; z: number; forward: [number, number]; cost: number } | undefined;
    for (const forward of facings) {
      const [fx, fz] = forward;
      function cost(x: number, z: number) {
        const dx = x - centre.x,
          dz = z - centre.z;
        // The front faces the green: from its side, or from beside the
        // cottage in a row along its back.
        if (fz ? Math.abs(z - cabinZ) > 3 || Math.abs(dx) < 5 : fx * dx > -Math.abs(dz) || Math.abs(dz) > 5)
          return Infinity;
        if (!inBounds(x, z) || houses.some(house => Math.hypot(x - house.x, z - house.z) < 7)) return Infinity;
        if (Math.hypot(dx, dz) < ring + 4) return Infinity;
        // The house stands clear of the ice, its footprint spanning at most
        // two terrain layers.
        const [halfX, halfZ] = fx ? [1, 2] : [2, 1];
        const range = footprintRange(
          elevation,
          x,
          z,
          [-halfX, halfX],
          [-halfZ, halfZ],
          (px, pz) => pondEdge(px, pz) < 1 || onCircle(px, pz),
        );
        if (!range || range.high - range.low > 1) return Infinity;
        return (
          terraceCost(elevation, x, z, 1, forward) +
          Math.abs(Math.hypot(dx, dz) - 7) * 0.6 +
          Math.abs(elevation(x, z) - cottage.floor) * 2 +
          (!first === !fz ? 0 : 5) +
          (first && Math.sign(x - cabinX) === Math.sign(first.x - cabinX) ? 8 : 0)
        );
      }
      const site = findSite(
        centre.x - 14,
        centre.x + 14,
        centre.z - 12,
        Math.max(centre.z + 2, Math.round(pond.z)),
        1,
        cost,
      );
      const score = site ? cost(site.x, site.z) : Infinity;
      if (site && score < (best?.cost ?? Infinity)) best = { ...site, forward, cost: score };
    }
    if (!best) continue;
    const { x, z, forward } = best;
    const house = placeCottage(
      box,
      elevation,
      { left: x, right: x, back: z, front: z },
      design,
      () => 0,
      clear,
      1,
      forward,
    );
    if (house) houses.push(house);
  }

  // The day's feature may add buildings behind or beside the houses, in the
  // camera's view. They are sited before the paths, so one leads to each door.
  const extra = seededRandom(seed ^ 0x1b873593);
  const side = extra() < 0.5 ? -1 : 1;
  type Plot = Cell & { height: number; door: Cell; covers: (x: number, z: number, margin?: number) => boolean };
  const plots: Plot[] = [];
  const laneEnd: [number, number] = [-flip * Math.min(radiusX - 1, 40), Math.round(cabinZ + 4 + 6 * relief(19, 7))];
  const shore: [number, number] = [shoreX, shoreZ];
  // Whether a cell lies by the way from the green to the shore or the lane.
  function onWay(x: number, z: number) {
    return [laneEnd, shore].some(([toX, toZ]) => {
      const [dx, dz] = [toX - centre.x, toZ - centre.z];
      const t = THREE.MathUtils.clamp(((x - centre.x) * dx + (z - centre.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x - centre.x - t * dx, z - centre.z - t * dz) < 1.5;
    });
  }
  // Level a plot facing the camera, reaching `halfX` cells either side of its
  // centre, `back` behind and `front` before it, with its door beyond.
  function plot(halfX: number, back: number, front: number, target: { x: number; z: number }) {
    function siteNear(near: Cell, maxRise: number) {
      return findSite(near.x - 14, near.x + 14, near.z - 10, near.z + 7, 1, (x, z) => {
        const range = footprintRange(
          elevation,
          x,
          z,
          [-halfX, halfX],
          [-back, front + 1],
          (px, pz) =>
            pondEdge(px, pz) < 1 ||
            onCircle(px, pz) ||
            onWay(px, pz) ||
            [...houses, ...plots].some(p => Math.hypot(px - p.x, pz - p.z) < 4),
        );
        if (!range || range.high - range.low > maxRise || !inBounds(x, z)) return Infinity;
        const neighbours = [...houses, ...plots];
        if (neighbours.some(p => Math.hypot(x - p.x, z - p.z) < 7.5)) return Infinity;
        return (
          (range.high - range.low) * 5 +
          Math.hypot(x - near.x, z - near.z) +
          Math.abs(range.low - centreHeight - 1) * 1.5 +
          // Neither stands in front of the other, nor of the Christmas tree.
          [...neighbours, centre].filter(p => Math.abs(p.x - x) < 5).length * 8 +
          3 * hidden(x, z, range.low, 2, elevation)
        );
      });
    }
    // On rough ground look to the other side of the green, then cut deeper.
    const mirrored = { x: 2 * centre.x - target.x, z: target.z };
    const site = siteNear(target, 2.5) ?? siteNear(mirrored, 2.5) ?? siteNear(target, 4) ?? siteNear(mirrored, 4);
    if (!site) return;
    // Cut the site down to its lowest ground, so it never stands on a ledge.
    const { low } = footprintRange(elevation, site.x, site.z, [-halfX, halfX], [-back, front + 1])!;
    for (let dz = -back; dz <= front + 1; dz++)
      for (let dx = -halfX; dx <= halfX; dx++) pads.set(cellKey(site.x + dx, site.z + dz), low);
    const added: Plot = {
      ...site,
      height: low,
      door: { x: site.x, z: site.z + front + 1 },
      covers: (x, z, margin = 0) =>
        Math.abs(x - site.x) <= halfX + margin && z >= site.z - back - margin && z <= site.z + front + margin,
    };
    plots.push(added);
    clear.circle(site, 5);
    // Its front stays open to the camera.
    clear.add((x, z) => Math.abs(x - site.x) <= 4 && z > site.z && z - site.z <= 12);
    return added;
  }
  function beside(across: number, along: number) {
    return { x: centre.x + side * across, z: centre.z + along };
  }
  if (feature === "village") {
    // Two more houses, one to each side, so every design stands in the village.
    for (const [offset, target] of [
      [3, beside(13, -5)],
      [4, beside(-13, -5)],
    ] as const) {
      const site = plot(2, 1, 1, target);
      if (!site) continue;
      const { x, z } = site;
      const design = (designs.cottage + offset) % designNames.cottage.length;
      const house = placeCottage(box, elevation, { left: x, right: x, back: z, front: z }, design, () => 0, clear);
      if (!house) continue;
      plots.pop();
      houses.push(house);
    }
  }
  const barn = feature === "farm" ? plot(2, 1, 1, beside(12, -7)) : undefined;
  if (barn) buildOutbuilding(at(box, barn.x, barn.height, barn.z), "store");
  if (feature === "woodyard") {
    // Rows of split logs line a yard in front of the shelter, with a cart to
    // carry them.
    const yard = plot(4, 1, 5, beside(13, -4));
    if (yard) {
      const { x, z, height } = yard;
      buildOutbuilding(at(box, x, height, z), "shelter");
      for (const dx of [-3, 3]) for (const dz of [1, 3, 5]) firewood(box, x + dx, height, z + dz);
      cart(at(box, x, height, z + 4, 1));
    }
  }
  function built(x: number, z: number, margin = 0) {
    return plots.some(p => p.covers(x, z, margin));
  }

  const doors = houses.map(house => house.door);
  doors.push(...plots.map(p => p.door));
  const level = nearestCell(elevation);

  // The ring runs round the green in two halves, and paths radiate from it
  // to each door, down to the ice and out along a lane. All are swept down
  // to the rock, so they read from afar.
  function inside(x: number, z: number) {
    return Math.hypot(x - centre.x, z - centre.z) < ring - 0.6;
  }
  const trail = terrainTrail(
    elevation,
    (x, z) => !frozen(x, z) && !inside(x, z) && !built(x, z) && !houses.some(house => house.footprint(x, z)),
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
  function nearestRim(x: number, z: number) {
    return rim.reduce((best, cell) =>
      Math.hypot(cell[0] - x, cell[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? cell : best,
    );
  }
  for (const door of doors) trail.tryRoute([[door.x, door.z], nearestRim(door.x, door.z)]);
  trail.route([nearestRim(...shore), shore]);
  trail.route([nearestRim(...laneEnd), laneEnd]);
  if (dell.river) {
    // A footbridge carries a second lane over the ice.
    const spans = Array.from({ length: 15 }, (_, i) => {
      const z = Math.round(pond.z) - 7 + i;
      let west = Math.round(riverX(z)),
        east = west;
      while (frozen(west, z)) west--;
      while (frozen(east, z)) east++;
      const step = Math.abs(elevation(west, z) - elevation(east, z));
      return { z, west, east, cost: east - west + 4 * step + 0.3 * Math.abs(z - centre.z) };
    }).sort((a, b) => a.cost - b.cost);
    const crossing = spans.find(({ west, east, z }) => {
      const near: [number, number] = flip > 0 ? [west, z] : [east, z];
      return trail.tryRoute([nearestRim(...near), near]);
    });
    if (crossing) {
      const { west, east, z } = crossing;
      footbridge(box, west, east, z, elevation);
      clear.add((x, cz) => Math.abs(cz - z) < 3 && x >= west - 2 && x <= east + 2);
      const far = flip > 0 ? east : west;
      trail.tryRoute([
        [far, z],
        [flip * Math.min(radiusX - 1, 40), z - 6],
      ]);
    }
  }
  clear.add(trail.near);
  function dry(x: number, z: number) {
    return Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1 && !frozen(x, z) && pondEdge(x, z) > 0.5;
  }
  function inDell(x: number, z: number) {
    return dry(x, z) && !trail.near(Math.round(x), Math.round(z));
  }
  function free(x: number, z: number) {
    return (
      inDell(x, z) &&
      !onCircle(x, z) &&
      !built(x, z, 1) &&
      houses.every(house => Math.hypot(x - house.x, z - house.z) > 3)
    );
  }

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
  // A farm keeps horses and cattle in fenced paddocks on gentle ground, no
  // higher than the houses and clear of the view of the green.
  const fields = farmland(
    box,
    elevation,
    trail.cells(),
    seed,
    [barn ?? cottage],
    (x, z, h) =>
      !free(x, z) ||
      !inBounds(x, z) ||
      yards.near(x, z) ||
      yards.onPath(x, z) ||
      pondEdge(x, z) < 1 ||
      h > centreHeight + 1.5 ||
      (Math.abs(x - centre.x) < ring + 2 && z > centre.z) ||
      houses.some(house => Math.hypot(x - house.x, z - house.z) < 4),
    2,
    { maxRise: 2, rise: 3, target: 1, anchor: 0.2 },
  );
  if (feature === "farm")
    for (const stock of [livestock.horses(3), livestock.cattle(4)]) {
      const search = { left: centre.x - 24, right: centre.x + 24, back: centre.z - 8, front: centre.z + 15 };
      const field =
        fields.field(search, 3, beside(11, 5), stock) ?? fields.field(search, 2, beside(11, 5), { ...stock, count: 2 });
      if (!field) continue;
      const { half } = field;
      const floor = fields.height(field.x, field.z)!;
      for (let dz = -half; dz <= half; dz++)
        for (let dx = -half; dx <= half; dx++) pads.set(cellKey(field.x + dx, field.z + dz), floor);
      clear.add((x, z) => Math.abs(x - field.x) <= 5 && z >= field.z - 5 && z <= field.z + 12);
    }
  // The snowman may stand at the edge of a path.
  function open(x: number, z: number) {
    return (
      dry(x, z) &&
      !trail.has(Math.round(x), Math.round(z)) &&
      !onCircle(x, z) &&
      !built(x, z, 1) &&
      !fields.inField(x, z, 1) &&
      houses.every(house => !house.footprint(x, z) && Math.hypot(x - house.door.x, z - house.door.z) >= 1.5) &&
      !yards.near(x, z) &&
      (!stack || Math.hypot(x - stack.x, z - stack.z) > 1.5)
    );
  }
  const yard = villageYard(box, level, open, glow.box);
  clear.add((x, z) => yard.near(x, z, 1.5));

  const stalls: Cell[] = [];
  if (feature === "market") {
    // Stalls round the green, with a cart drawn up beside them, leaving the
    // side toward the camera open.
    const start = Math.atan2(toward.z, toward.x) + Math.PI / 5 + (extra() - 0.5) * 0.4;
    for (let i = 0; i < 5; i++) {
      const angle = start + (i / 5) * Math.PI * 2;
      const [x, z] = [centre.x + (ring + 3) * Math.cos(angle), centre.z + (ring + 3) * Math.sin(angle)];
      // Each takes a levelled pad at the nearest nearly level ground.
      const site = findSite(Math.round(x) - 3, Math.round(x) + 3, Math.round(z) - 3, Math.round(z) + 3, 1, (px, pz) => {
        const range = footprintRange(
          elevation,
          px,
          pz,
          [-1, 1],
          [-1, 1],
          (cx, cz) => !open(cx, cz) || yard.near(cx, cz, 1),
        );
        return range && range.high - range.low <= 1 ? range.high - range.low + Math.hypot(px - x, pz - z) : Infinity;
      });
      if (!site) continue;
      const h = elevation(site.x, site.z);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) pads.set(cellKey(site.x + dx, site.z + dz), h);
      const placed = yard.place(i === 4 ? cart : stall, site.x, site.z, 1, Math.abs(Math.cos(angle)) > 0.8 ? 1 : 0);
      if (placed) stalls.push(placed);
    }
  }

  // The snowman stands in a front garden beside a door, facing the camera,
  // on the level cells nearest a spot two cells to one side of the step.
  let snowmanSite: { x: number; z: number; cost: number } | undefined;
  // Look further from the doors only where the ground beside them is taken.
  for (const reach of [2, 6, 12]) {
    if (snowmanSite) break;
    for (const house of houses) {
      const [fx, fz] = house.forward;
      for (const side of [-1, 1]) {
        const tx = house.door.x + fx + side * 2 * fz,
          tz = house.door.z + fz - side * 2 * fx;
        const site = findSite(tx - reach, tx + reach, tz - reach, tz + reach, 1, (x, z) => {
          let moved = 0;
          for (let dz = -1; dz <= 1; dz++)
            for (let dx = -1; dx <= 1; dx++) {
              if (!open(x + dx, z + dz) || yard.near(x + dx, z + dz, 0.6)) return Infinity;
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
  }
  if (!snowmanSite) throw new Error("No site for the snowman");
  const snowmanHeight = elevation(snowmanSite.x, snowmanSite.z);
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) pads.set(cellKey(snowmanSite.x + dx, snowmanSite.z + dz), snowmanHeight);
  if (!yard.place(snowman, snowmanSite.x, snowmanSite.z, 0.6, 3)) throw new Error("No site for the snowman");

  // Father Christmas's sleigh flies over the dell. It is its own mesh, so
  // the camera frames the land alone.
  const sky = voxelBatch();
  const nose = glowBatch();
  // The sleigh may cross anywhere above the hamlet.
  const sleighShift = Math.round((extra() - 0.5) * 24);
  const view = { pitch: dell.pitch };
  const sleighAt = new THREE.Vector3();
  {
    // It crosses the sky just above the skyline as the vista camera sees
    // it, a little behind the hamlet. The camera stands back from the green
    // and looks down on it, as the scene's framing sets.
    const pitch = THREE.MathUtils.degToRad(view.pitch);
    const reach = vistaReach(yuletideFraming.modelHeight, density);
    const camera = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(reach);
    camera.add(new THREE.Vector3(centre.x, centreHeight, centre.z));
    const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)];
    // The tangent of a point's angle above the line of sight.
    function above(y: number, z: number) {
      const dy = y - camera.y,
        dz = z - camera.z;
      return (dy * cos - dz * sin) / (-dy * sin - dz * cos);
    }
    const [x, z] = [centre.x - 4 + sleighShift, centre.z - 14];
    // Firs stand a few voxels above the ground along the skyline.
    let skyline = -Infinity;
    for (let cz = -radiusZ; cz < z; cz++)
      for (let cx = x - 12; cx <= x + 8; cx++) skyline = Math.max(skyline, above(natural(cx, cz) + 4, cz));
    // Where the land rises to the top of the frame, keep the sleigh low
    // enough to stay in it, crossing in front of the far hills.
    const t = Math.min(skyline + 0.035, 0.27);
    const y = model
      ? centreHeight + 12
      : Math.round(4 * (camera.y + ((z - camera.z) * (sin - t * cos)) / (cos + t * sin))) / 4;
    const over = model ? centre.z - 6 : z;
    flyingSleigh(sky.box, nose.box);
    sleighAt.set(x, y, over);
  }
  const sleigh = [flying(sky.buildMesh(), model ? 0 : 0.3), nose.buildMesh()];
  for (const part of sleigh) part.position.copy(sleighAt);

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
  // Keep trees below the sightlines from the camera to the green, the
  // buildings and the snowman, and low enough for a closer, lower camera.
  const cameraReach = vistaReach(yuletideFraming.modelHeight, density) * Math.cos(Math.atan(slope));
  const treeTop = 4;
  for (const { site, half } of [
    { site: centre, half: ring + 2 },
    { site: snowmanSite, half: 2 },
    ...[...houses, ...plots].map(site => ({ site, half: 3.5 })),
  ]) {
    const base = elevation(site.x, site.z);
    const [viewX, viewZ] = [centre.x + toward.x * cameraReach - site.x, centre.z + toward.z * cameraReach - site.z];
    const far = Math.hypot(viewX, viewZ);
    clear.add((x, z) => {
      const [dx, dz] = [x - site.x, z - site.z];
      const along = (dx * viewX + dz * viewZ) / far;
      if (along <= 0 || Math.abs(dx * viewZ - dz * viewX) / far > half) return false;
      return elevation(x, z) + treeTop > base + along * Math.min(slope, 0.3);
    });
  }
  if (plan === "clearing") clear.circle(centre, 13);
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
    dell.woods,
  );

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
    const color = trodden || slope > 2.5 || weathered.rocky(x, z, elevation) ? palette.stone : palette.white;
    // Snow lies half a voxel deep over soil and the rock beneath, which a
    // rectangular model shows on its cut faces. Where the ground drops a
    // whole voxel or more, the snow caps bare rock.
    const steep = !trodden && slope >= 1;
    land.cell(x, z, h, color, { bedrock: steep ? h - 0.5 : h - 2.5 + 2 * relief(x + 76, z - 43), solid: !steep });
    if (Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1 || clear.covers(x, z)) return;
    // Keep the banks open so the ice shows from the cottage.
    if (pondEdge(x, z) < 0.5) return;
    // Clusters of spruces stand laden with snow, more of them up the hills.
    const laden = relief(3 * x - 7, 3 * z + 61) + h / 40 > 0.3;
    // No tree grows high on the mountain.
    if (dell.peak && h > 15 + 3 * relief(x, z)) return;
    if (chance < standDensity(cover(x, z))) plantTree(x, h, z, "pine", sapling < 0.25, spruce, laden);
  });

  function subject(x: number, y: number, z: number, halfX: number, height: number, halfZ: number) {
    return new THREE.Box3(
      new THREE.Vector3(x - halfX, y, z - halfZ),
      new THREE.Vector3(x + halfX, y + height, z + halfZ),
    );
  }
  const subjects = [
    subject(centre.x, centreHeight, centre.z, 1, 3.25, 1),
    ...houses.map(({ x, z, floor, forward }) =>
      forward[0] ? subject(x, floor, z, 1.5, 3.25, 2) : subject(x, floor, z, 2, 3.25, 1.5),
    ),
    ...plots.map(({ x, z, height }) => subject(x, height, z, 2, 2.5, 1.5)),
    ...stalls.map(({ x, z }) => subject(x, elevation(x, z), z, 1, 1.5, 1)),
    subject(snowmanSite.x, snowmanHeight, snowmanSite.z, 0.5, 1.25, 0.5),
  ];

  return {
    mesh: buildMesh(),
    chimneys: houses.map(house => house.chimney),
    routes: trail.routes,
    focus: new THREE.Vector3(centre.x, centreHeight, centre.z),
    view,
    bounds,
    extras: [glow.buildMesh(), ...sleigh],
    flying: sleigh,
    subjects,
    depth: riverDepthMap(() => 0, 2 * radius + 1),
  };
}

// A flying sleigh catches the scene's haze, a share of the way to the
// fog colour, so it reads as out in the misty air above the dell.
function flying(mesh: THREE.Mesh, mist: number): THREE.Mesh {
  if (!mist) return mesh;
  for (const material of [mesh.material].flat()) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "-mist";
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <fog_fragment>",
        `#include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, ${mist.toFixed(2)});
        #endif`,
      );
    };
  }
  return mesh;
}
