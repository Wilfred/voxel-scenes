import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";
import * as THREE from "three";
import { snowOnRoofs } from "./building";
import { christmasTree, snowman } from "./christmas";
import { placeCottage } from "./cottage";
import { designNames, designsFor } from "./designs";
import { beddedRock, weatheredLand } from "./erosion";
import { cellKey, type Cell, plot, toPlot } from "./cells";
import type { GenerateOptions, Generated } from "./landscape";
import { clearings } from "./clearings";
import { farmland, livestock } from "./fences";
import { buildOutbuilding } from "./outbuildings";
import { palette } from "./palette";
import { cellNoise, seededRandom } from "./random";
import { findSite, footprintRange, terraceCost } from "./sites";
import { cachedLattice, eachCell, landColumns, landLayer, sceneExtent, terrainField } from "./terrain";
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
  const pond = { x: 6 + random() * 8, z: 8 + random() * 4, rx: 12 + random() * 4, rz: 7 + 2 * random() };
  const plain = { pond, hills: 12, rough: 18, front: 0.7, woods: 0.4, pitch: yuletideFraming.pitch };
  switch (plan) {
    // A wide frozen lake with the hamlet on its far shore.
    case "lake":
      return {
        ...plain,
        pond: { x: between(-6, 10), z: 42, rx: between(48, 60), rz: between(22, 26) },
        front: 0.15,
        pitch: 20,
      };
    // A frozen river winding past, with a bridge over it.
    case "river":
      return { ...plain, pond: { x: 24, z: 10, rx: 6, rz: 6 }, river: between(4.8, 6.8), front: 0.4 };
    // A mountain fills the sky behind, above the trees.
    case "peak":
      return {
        ...plain,
        hills: 8,
        rough: 12,
        peak: { x: between(-28, 28), z: -92, r: between(34, 42), top: between(54, 62) },
        woods: 0.3,
        pitch: 15,
      };
    // Deep forest pressing in round a small clearing.
    case "clearing":
      return { ...plain, pond: { ...pond, rx: 7, rz: 5 }, hills: 8, rough: 10, woods: 0.8, pitch: 28 };
    // Open, windswept fells with hardly a tree.
    case "fell":
      return { ...plain, hills: 14, rough: 28, front: 0.5, woods: 0.05, pitch: 18 };
    default:
      return plain;
  }
}

// How far the vista looks down on the hamlet, in degrees, and the
// half-height of the model's frame, which sets the vista's distance. The
// sleigh is placed to suit them.
export const yuletideFraming = { pitch: 24, modelHeight: 65 };

// A hamlet in a snowbound dell at Christmas: deep snow over the fields,
// the roofs and the firs, three houses round a ringed green with a
// decorated tree at its centre, a snowman by a door and a frozen pond, with
// Santa's sleigh flying over.
export function buildYuletide({
  seed,
  model,
  designs = designsFor(seed),
  cards = cardsFor("christmas", seed)!,
}: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const extent = sceneExtent(model, 216, [76, 50]);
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
    return pond.x + flip * (7 * (Math.sin(z / 18 + phase) - Math.sin(pond.z / 18 + phase)) - z * 0.12);
  }
  function pondEdge(x: number, z: number) {
    if (dell.river) return Math.abs(x - riverX(z)) / dell.river - 1;
    const angle = Math.atan2((z - pond.z) / pond.rz, (x - pond.x) / pond.rx);
    const edge = 1 + 0.12 * Math.sin(3 * angle + phase) + 0.08 * Math.cos(5 * angle - phase);
    // Measure a big lake's banks in pond-sized steps rather than its own radii.
    return (Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) - edge) * Math.max(1, pond.rz / 9);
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
    const aside = THREE.MathUtils.smoothstep(across, 24, 60) + THREE.MathUtils.smoothstep(-along, 0, 16);
    return 0.5 * slope * Math.max(0, along - 8) + 80 * aside;
  }
  // A level dell, with snowy hills rising higher behind the cottage than in
  // front of it. Weathering leaves crags of the harder rock standing from
  // them.
  function landform(x: number, z: number) {
    const d = Math.hypot(x / 1.4, z + 8);
    const behind = dell.front + (1.3 - dell.front) * THREE.MathUtils.smoothstep(-z, -24, 24);
    const rise = THREE.MathUtils.smoothstep(d, 12, 44);
    const hills = (dell.hills + dell.rough * relief(x, z)) * behind * rise;
    const { peak } = dell;
    // The mountain steepens toward a ragged summit.
    const away = peak ? Math.hypot((x - peak.x) / 1.3, z - peak.z) / peak.r : Infinity;
    const mountain = peak ? peak.top * Math.exp(-1.6 * away) * (1 + 0.2 * relief(2 * x + 22, 2 * z - 10)) : 0;
    // The land falls to a wide lake or river rather than walling it in.
    const banks = plan === "lake" || dell.river ? THREE.MathUtils.smoothstep(pondEdge(x, z), 0, 3) : 1;
    // Low drifts and hummocks roll across the dell itself.
    const drifts = 3 * Math.max(0, relief(1.7 * x + 62, 1.7 * z - 34)) * THREE.MathUtils.smoothstep(d, 8, 20);
    return Math.min((hills + drifts) * banks, foreground(x, z)) + mountain;
  }
  // Rock softer than other scenes' wears the crags of steep hills back to
  // snowy slopes rather than tall, blocky cliffs.
  const rock = beddedRock(seed);
  const weathered = weatheredLand(
    seed,
    radius + 4,
    (x, z) => (frozen(x, z) ? -1 : landform(x, z)),
    frozen,
    plot,
    (x, y, z) => 0.5 * rock(x, y, z),
  );
  function layer(x: number, z: number, land: number) {
    return frozen(x, z) ? 1 : 2 + Math.round(Math.max(0, land));
  }
  const natural = cachedLattice((x, z) => layer(x, z, weathered.height(x, z)), radius + 4);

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
    flip > 0 ? { left: -24, right: -4, back: -20, front: -6 } : { left: 4, right: 24, back: -20, front: -6 },
    designs.cottage,
    (x, z) => (pondEdge(x, z) < 1.5 ? Infinity : Math.hypot(x + 12 * flip, z + 10) * 0.3),
    clear,
  )!;
  const { x: cabinX, z: cabinZ } = cottage;
  // Pads levelled for the green and the snowman.
  const pads = new Map<string, number>();
  const houses = [cottage];
  function elevation(x: number, z: number) {
    return (
      houses.find(house => house.footprint(x, z))?.floor ?? pads.get(cellKey(toPlot(x), toPlot(z))) ?? natural(x, z)
    );
  }
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX - 12 && Math.abs(z) <= radiusZ - 12;
  }

  let shoreX = toPlot(pond.x),
    shoreZ = toPlot(pond.z);
  if (plan === "lake") {
    // The path meets a lake at the near point of its shore.
    shoreX = cottage.door.x + 12 * flip;
    while (frozen(shoreX, shoreZ)) shoreZ -= plot;
  } else while (frozen(shoreX, shoreZ)) shoreX -= flip * plot;
  // The hamlet's centre is a round green ringed by a cobbled path, with the
  // Christmas tree in the middle, a few steps out from the cottage door
  // toward the pond. It takes the dry ground there that needs the least
  // moved, and is levelled.
  const ring = 6;
  // How far the ground toward the camera rises above the sightline to a
  // spot, `reach` cells either side. The vista looks down about 24 degrees.
  function hidden(x: number, z: number, h: number, reach: number, field = natural) {
    let excess = 0;
    for (let k = 2; k <= 24; k += plot)
      for (let dx = -reach; dx <= reach; dx += plot)
        excess = Math.max(excess, field(x + dx, z + reach + k) - h - 0.44 * k);
    return excess;
  }
  const target = { x: toPlot((cottage.door.x + shoreX) / 2), z: cottage.door.z + ring + 4 };
  const green = findSite(target.x - 16, target.x + 16, target.z - 4, target.z + 12, 2, (x, z) => {
    let moved = 0;
    const h = natural(x, z);
    for (let dz = -ring - 2; dz <= ring + 2; dz += plot)
      for (let dx = -ring - 2; dx <= ring + 2; dx += plot) {
        const d = Math.hypot(dx, dz);
        if (d > ring + 2) continue;
        const px = x + dx,
          pz = z + dz;
        if (!inBounds(px, pz) || cottage.footprint(px, pz) || (cottage.door.x === px && cottage.door.z === pz))
          return Infinity;
        if (frozen(px, pz) || (d <= ring + 1 && pondEdge(px, pz) < 0.5)) return Infinity;
        moved += Math.abs(natural(px, pz) - h);
      }
    return moved + Math.hypot(x - target.x, z - target.z) + hidden(x, z, h, ring) * 6;
  });
  if (!green) throw new Error("No site for the green");
  const centre: Cell = green;
  const centreHeight = natural(centre.x, centre.z);
  function onCircle(x: number, z: number) {
    return Math.hypot(x - centre.x, z - centre.z) <= ring + 1;
  }
  for (let dz = -ring; dz <= ring; dz += plot)
    for (let dx = -ring; dx <= ring; dx += plot)
      if (onCircle(centre.x + dx, centre.z + dz)) pads.set(cellKey(centre.x + dx, centre.z + dz), centreHeight);
  // Low drifts between the green and the camera are cut down in whole
  // layers below the sightline, so they hide none of it.
  for (let k = 2; k <= 28; k += plot)
    for (let dx = -ring - 4 - k / 3; dx <= ring + 4 + k / 3; dx += plot) {
      const x = toPlot(centre.x + dx),
        z = centre.z + ring + k;
      const sightline = centreHeight + Math.floor(0.44 * k);
      const drift = natural(x, z) - sightline;
      if (drift > 0 && drift <= 1 && !frozen(x, z)) pads.set(cellKey(x, z), sightline);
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
        if (fz ? Math.abs(z - cabinZ) > 6 || Math.abs(dx) < 10 : fx * dx > -Math.abs(dz) || Math.abs(dz) > 10)
          return Infinity;
        if (!inBounds(x, z) || houses.some(house => Math.hypot(x - house.x, z - house.z) < 14)) return Infinity;
        if (Math.hypot(dx, dz) < ring + 8) return Infinity;
        // The house stands clear of the ice, its footprint spanning at most
        // two terrain layers.
        const [halfX, halfZ] = fx ? [2, 4] : [4, 2];
        const range = footprintRange(
          elevation,
          x,
          z,
          [-halfX, halfX],
          [-halfZ, halfZ],
          (px, pz) => pondEdge(px, pz) < 1 || onCircle(px, pz),
        );
        if (!range || range.high - range.low > 2) return Infinity;
        return (
          terraceCost(elevation, x, z, 2, forward) +
          Math.abs(Math.hypot(dx, dz) - 14) * 0.6 +
          Math.abs(elevation(x, z) - cottage.floor) * 2 +
          (!first === !fz ? 0 : 10) +
          (first && Math.sign(x - cabinX) === Math.sign(first.x - cabinX) ? 16 : 0)
        );
      }
      const site = findSite(
        centre.x - 28,
        centre.x + 28,
        centre.z - 24,
        Math.max(centre.z + 4, toPlot(pond.z)),
        2,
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
      2,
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
  const laneEnd: [number, number] = [-flip * Math.min(radiusX - 2, 80), toPlot(cabinZ + 8 + 12 * relief(38, 14))];
  const shore: [number, number] = [shoreX, shoreZ];
  // Whether a cell lies by the way from the green to the shore or the lane.
  function onWay(x: number, z: number) {
    return [laneEnd, shore].some(([toX, toZ]) => {
      const [dx, dz] = [toX - centre.x, toZ - centre.z];
      const t = THREE.MathUtils.clamp(((x - centre.x) * dx + (z - centre.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      return Math.hypot(x - centre.x - t * dx, z - centre.z - t * dz) < 3;
    });
  }
  // Level a plot facing the camera, reaching `halfX` cells either side of its
  // centre, `back` behind and `front` before it, with its door beyond.
  function lot(halfX: number, back: number, front: number, target: { x: number; z: number }) {
    function siteNear(near: Cell, maxRise: number) {
      return findSite(near.x - 28, near.x + 28, near.z - 20, near.z + 14, 2, (x, z) => {
        const range = footprintRange(
          elevation,
          x,
          z,
          [-halfX, halfX],
          [-back, front + 2],
          (px, pz) =>
            pondEdge(px, pz) < 1 ||
            onCircle(px, pz) ||
            onWay(px, pz) ||
            [...houses, ...plots].some(p => Math.hypot(px - p.x, pz - p.z) < 8),
        );
        if (!range || range.high - range.low > maxRise || !inBounds(x, z)) return Infinity;
        const neighbours = [...houses, ...plots];
        if (neighbours.some(p => Math.hypot(x - p.x, z - p.z) < 15)) return Infinity;
        return (
          (range.high - range.low) * 5 +
          Math.hypot(x - near.x, z - near.z) +
          Math.abs(range.low - centreHeight - 2) * 1.5 +
          // Neither stands in front of the other, nor of the Christmas tree.
          [...neighbours, centre].filter(p => Math.abs(p.x - x) < 10).length * 16 +
          3 * hidden(x, z, range.low, 4, elevation)
        );
      });
    }
    // On rough ground look to the other side of the green, then cut deeper.
    const mirrored = { x: 2 * centre.x - target.x, z: target.z };
    const site = siteNear(target, 5) ?? siteNear(mirrored, 5) ?? siteNear(target, 8) ?? siteNear(mirrored, 8);
    if (!site) return;
    // Cut the site down to its lowest ground, so it never stands on a ledge.
    const { low } = footprintRange(elevation, site.x, site.z, [-halfX, halfX], [-back, front + 2])!;
    for (let dz = -back; dz <= front + 2; dz += plot)
      for (let dx = -halfX; dx <= halfX; dx += plot) pads.set(cellKey(site.x + dx, site.z + dz), low);
    const added: Plot = {
      ...site,
      height: low,
      door: { x: site.x, z: site.z + front + 2 },
      covers: (x, z, margin = 0) =>
        Math.abs(x - site.x) <= halfX + margin && z >= site.z - back - margin && z <= site.z + front + margin,
    };
    plots.push(added);
    clear.circle(site, 10);
    // Its front stays open to the camera.
    clear.view((x, z) => Math.abs(x - site.x) <= 8 && z > site.z && z - site.z <= 24);
    return added;
  }
  function beside(across: number, along: number) {
    return { x: centre.x + side * across, z: centre.z + along };
  }
  if (feature === "village") {
    // Two more houses, one to each side, so every design stands in the village.
    for (const [offset, target] of [
      [3, beside(26, -10)],
      [4, beside(-26, -10)],
    ] as const) {
      const site = lot(4, 2, 2, target);
      if (!site) continue;
      const { x, z } = site;
      const design = (designs.cottage + offset) % designNames.cottage.length;
      const house = placeCottage(box, elevation, { left: x, right: x, back: z, front: z }, design, () => 0, clear);
      if (!house) continue;
      plots.pop();
      houses.push(house);
    }
  }
  const barn = feature === "farm" ? lot(4, 2, 2, beside(24, -14)) : undefined;
  if (barn) buildOutbuilding(at(box, barn.x, barn.height, barn.z), "store");
  if (feature === "woodyard") {
    // Rows of split logs line a yard in front of the shelter, with a cart to
    // carry them.
    const yard = lot(8, 2, 10, beside(26, -8));
    if (yard) {
      const { x, z, height } = yard;
      buildOutbuilding(at(box, x, height, z), "shelter");
      for (const dx of [-6, 6]) for (const dz of [2, 6, 10]) firewood(box, x + dx, height, z + dz);
      cart(at(box, x, height, z + 8, 1));
    }
  }
  function built(x: number, z: number, margin = 0) {
    return plots.some(p => p.covers(x, z, margin));
  }

  const doors = houses.map(house => house.door);
  doors.push(...plots.map(p => p.door));
  const level = nearestPlot(elevation);

  // The ring runs round the green in two halves, and paths radiate from it
  // to each door, down to the ice and out along a lane. All are swept down
  // to the rock, so they read from afar.
  function inside(x: number, z: number) {
    return Math.hypot(x - centre.x, z - centre.z) < ring - 1.2;
  }
  const trail = terrainTrail(
    elevation,
    (x, z) => !frozen(x, z) && !inside(x, z) && !built(x, z) && !houses.some(house => house.footprint(x, z)),
  );
  const rim: [number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const angle = (i / 16) * 2 * Math.PI;
    const cell: [number, number] = [
      centre.x + toPlot(ring * Math.cos(angle)),
      centre.z + toPlot(ring * Math.sin(angle)),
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
      const z = toPlot(pond.z) - 14 + i * plot;
      let west = toPlot(riverX(z)),
        east = west;
      while (frozen(west, z)) west -= plot;
      while (frozen(east, z)) east += plot;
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
      clear.add((x, cz) => Math.abs(cz - z) < 6 && x >= west - 4 && x <= east + 4);
      const far = flip > 0 ? east : west;
      trail.tryRoute([
        [far, z],
        [flip * Math.min(radiusX - 2, 80), z - 12],
      ]);
    }
  }
  clear.add(trail.near);
  function dry(x: number, z: number) {
    return Math.abs(x) <= radiusX - 2 && Math.abs(z) <= radiusZ - 2 && !frozen(x, z) && pondEdge(x, z) > 0.5;
  }
  function inDell(x: number, z: number) {
    return dry(x, z) && !trail.near(toPlot(x), toPlot(z));
  }
  function free(x: number, z: number) {
    return (
      inDell(x, z) &&
      !onCircle(x, z) &&
      !built(x, z, 2) &&
      houses.every(house => Math.hypot(x - house.x, z - house.z) > 6)
    );
  }

  christmasTree(at(box, centre.x, centreHeight, centre.z), at(glow.box, centre.x, centreHeight, centre.z));
  clear.circle(centre, ring + 2);

  const stack = gableFirewood(box, elevation, cottage, inDell);
  if (stack) clear.circle(stack, 4);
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
      pondEdge(x, z) < 1 ||
      h > centreHeight + 3 ||
      (Math.abs(x - centre.x) < ring + 4 && z > centre.z) ||
      houses.some(house => Math.hypot(x - house.x, z - house.z) < 8),
    4,
    { maxRise: 4, rise: 3, target: 1, anchor: 0.2 },
  );
  if (feature === "farm")
    for (const stock of [livestock.horses(3), livestock.cattle(4)]) {
      const search = { left: centre.x - 48, right: centre.x + 48, back: centre.z - 16, front: centre.z + 30 };
      const field =
        fields.field(search, 6, beside(22, 10), stock) ??
        fields.field(search, 4, beside(22, 10), { ...stock, count: 2 });
      if (!field) continue;
      const { half } = field;
      const floor = fields.height(field.x, field.z)!;
      for (let dz = -half; dz <= half; dz += plot)
        for (let dx = -half; dx <= half; dx += plot) pads.set(cellKey(field.x + dx, field.z + dz), floor);
      clear.view((x, z) => Math.abs(x - field.x) <= 10 && z >= field.z - 10 && z <= field.z + 24);
    }
  // The snowman may stand at the edge of a path.
  function open(x: number, z: number) {
    return (
      dry(x, z) &&
      !trail.has(toPlot(x), toPlot(z)) &&
      !onCircle(x, z) &&
      !built(x, z, 2) &&
      !fields.inField(x, z, 2) &&
      houses.every(house => !house.footprint(x, z) && Math.hypot(x - house.door.x, z - house.door.z) >= 3) &&
      (!stack || Math.hypot(x - stack.x, z - stack.z) > 3)
    );
  }
  const yard = villageYard(box, level, open, glow.box);
  clear.add((x, z) => yard.near(x, z, 3));

  const stalls: Cell[] = [];
  if (feature === "market") {
    // Stalls round the green, with a cart drawn up beside them, leaving the
    // side toward the camera open.
    const start = Math.atan2(toward.z, toward.x) + Math.PI / 5 + (extra() - 0.5) * 0.4;
    for (let i = 0; i < 5; i++) {
      const angle = start + (i / 5) * Math.PI * 2;
      const [x, z] = [centre.x + (ring + 6) * Math.cos(angle), centre.z + (ring + 6) * Math.sin(angle)];
      // Each takes a levelled pad at the nearest nearly level ground.
      const site = findSite(toPlot(x) - 6, toPlot(x) + 6, toPlot(z) - 6, toPlot(z) + 6, 2, (px, pz) => {
        const range = footprintRange(
          elevation,
          px,
          pz,
          [-2, 2],
          [-2, 2],
          (cx, cz) => !open(cx, cz) || yard.near(cx, cz, 2),
        );
        return range && range.high - range.low <= 2 ? range.high - range.low + Math.hypot(px - x, pz - z) : Infinity;
      });
      if (!site) continue;
      const h = elevation(site.x, site.z);
      for (let dz = -2; dz <= 2; dz += plot)
        for (let dx = -2; dx <= 2; dx += plot) pads.set(cellKey(site.x + dx, site.z + dz), h);
      const placed = yard.place(i === 4 ? cart : stall, site.x, site.z, 2, Math.abs(Math.cos(angle)) > 0.8 ? 1 : 0);
      if (placed) stalls.push(placed);
    }
  }

  // The snowman stands in a front garden beside a door, facing the camera,
  // on the level cells nearest a spot two cells to one side of the step.
  let snowmanSite: { x: number; z: number; cost: number } | undefined;
  // Look further from the doors only where the ground beside them is taken.
  for (const reach of [4, 12, 24]) {
    if (snowmanSite) break;
    for (const house of houses) {
      const [fx, fz] = house.forward;
      for (const side of [-1, 1]) {
        const tx = house.door.x + fx * plot + side * 4 * fz,
          tz = house.door.z + fz * plot - side * 4 * fx;
        const site = findSite(tx - reach, tx + reach, tz - reach, tz + reach, 2, (x, z) => {
          let moved = 0;
          for (let dz = -2; dz <= 2; dz += plot)
            for (let dx = -2; dx <= 2; dx += plot) {
              if (!open(x + dx, z + dz) || yard.near(x + dx, z + dz, 1.2)) return Infinity;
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
  for (let dz = -2; dz <= 2; dz += plot)
    for (let dx = -2; dx <= 2; dx += plot) pads.set(cellKey(snowmanSite.x + dx, snowmanSite.z + dz), snowmanHeight);
  if (!yard.place(snowman, snowmanSite.x, snowmanSite.z, 1.2, 3)) throw new Error("No site for the snowman");

  // Father Christmas's sleigh flies over the dell. It is its own mesh, so
  // the camera frames the land alone.
  const sky = voxelBatch();
  const nose = glowBatch();
  // The sleigh may cross anywhere above the hamlet.
  const sleighShift = toPlot((extra() - 0.5) * 48);
  const view = { pitch: dell.pitch };
  const sleighAt = new THREE.Vector3();
  {
    // It crosses the sky just above the skyline as the vista camera sees
    // it, a little behind the hamlet. The camera stands back from the green
    // and looks down on it, as the scene's framing sets.
    const pitch = THREE.MathUtils.degToRad(view.pitch);
    const reach = vistaReach(yuletideFraming.modelHeight);
    const camera = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(reach);
    camera.add(new THREE.Vector3(centre.x, centreHeight, centre.z));
    const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)];
    // The tangent of a point's angle above the line of sight.
    function above(y: number, z: number) {
      const dy = y - camera.y,
        dz = z - camera.z;
      return (dy * cos - dz * sin) / (-dy * sin - dz * cos);
    }
    const [x, z] = [centre.x - 8 + sleighShift, centre.z - 28];
    // Firs stand a few voxels above the ground along the skyline.
    let skyline = -Infinity;
    for (let cz = -radiusZ; cz < z; cz += plot)
      for (let cx = x - 24; cx <= x + 16; cx += plot) skyline = Math.max(skyline, above(natural(cx, cz) + 8, cz));
    // Where the land rises to the top of the frame, keep the sleigh low
    // enough to stay in it, crossing in front of the far hills.
    const t = Math.min(skyline + 0.035, 0.27);
    const y = model
      ? centreHeight + 24
      : Math.round(2 * (camera.y + ((z - camera.z) * (sin - t * cos)) / (cos + t * sin))) / 2;
    const over = model ? centre.z - 12 : z;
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
  const [west, east] = [Math.min(...gathered.map(p => p.x)) - 4, Math.max(...gathered.map(p => p.x)) + 4];
  const [north, south] = [Math.min(...gathered.map(p => p.z)) - 2, Math.max(...gathered.map(p => p.z)) + 4];
  clear.view((x, z) => x >= west && x <= east && z >= north && z <= south);
  // Keep trees below the sightlines from the camera to the green, the
  // buildings and the snowman, and low enough for a closer, lower camera.
  const cameraReach = vistaReach(yuletideFraming.modelHeight) * Math.cos(Math.atan(slope));
  const treeTop = 8;
  for (const { site, half } of [
    { site: centre, half: ring + 4 },
    { site: snowmanSite, half: 4 },
    ...[...houses, ...plots].map(site => ({ site, half: 7 })),
  ]) {
    const base = elevation(site.x, site.z);
    const [viewX, viewZ] = [centre.x + toward.x * cameraReach - site.x, centre.z + toward.z * cameraReach - site.z];
    const far = Math.hypot(viewX, viewZ);
    clear.view((x, z) => {
      const [dx, dz] = [x - site.x, z - site.z];
      const along = (dx * viewX + dz * viewZ) / far;
      if (along <= 0 || Math.abs(dx * viewZ - dz * viewX) / far > half) return false;
      return elevation(x, z) + treeTop > base + along * Math.min(slope, 0.3);
    });
  }
  if (plan === "clearing") clear.view((x, z) => Math.hypot(x - centre.x, z - centre.z) < 26);
  // Snowy spruces cover about two fifths of the hills round the dell,
  // thinning toward the hamlet, with an open snowfield running down past
  // the pond toward the camera.
  const cover = coverShare(
    (x, z) =>
      relief(x + 82, z - 134) +
      0.35 * THREE.MathUtils.smoothstep(Math.hypot(x - centre.x, z - centre.z), 20, 60) -
      0.5 * Math.exp(-((x - pond.x) ** 2 / 800 + (z - pond.z - 16) ** 2 / 480)),
    radius,
    (x, z) => pondEdge(x, z) >= 0.5,
    dell.woods,
  );

  // The ice winds between blocks, except beside plots in use.
  function held(x: number, z: number) {
    return pads.has(cellKey(x, z)) || houses.some(house => house.footprint(x, z)) || clear.occupied(x, z);
  }
  const ground = blockHeights(
    (x, z) => trail.height(x, z) ?? elevation(x, z),
    (x, z) => !frozen(x, z) && held(x, z),
    (x, z) => layer(x, z, weathered.between(x, z)),
    radius + 4,
  );
  function drawBlock(x: number, z: number, trodden: boolean, chance: number) {
    const h = ground(x, z);
    if (h < 2) {
      // Snow drifts across the ice in patches, thicker near the bank.
      const drift = chance < 0.05 + 0.5 * Math.max(0, 1 + 4 * pondEdge(x, z));
      land.solid(x, z, 0.5, palette.mud);
      ice(x, 1, z, 1, 1, 1, drift ? palette.white : palette.water.frozen);
      return;
    }
    const slope = Math.max(...[-2, 2].flatMap(d => [ground(x + d, z), ground(x, z + d)]).map(n => h - n));
    const color = trodden || slope > 5 || weathered.rocky(x, z, ground) ? palette.stone : palette.white;
    // Snow lies a voxel deep over soil and the rock beneath, which a
    // rectangular model shows on its cut faces. Where the ground drops a
    // whole plot or more, the snow caps bare rock.
    const steep = !trodden && slope >= 2;
    land.block(x, z, h, color, { bedrock: steep ? h - 1 : h - 5 + 4 * relief(x + 152, z - 86), solid: !steep });
  }
  const ice = landLayer(batch);
  eachCell(extent, random, (x, z, chance, sapling) => {
    const drift = cellNoise(x / plot, z / plot, 1, phase);
    eachBlock(x, z, (bx, bz) => drawBlock(bx, bz, trail.has(x, z), drift));
    if (frozen(x, z)) return;
    const h = trail.height(x, z) ?? elevation(x, z);
    if (Math.abs(x) >= radiusX - 2 || Math.abs(z) >= radiusZ - 2 || clear.covers(x, z)) return;
    // Keep the banks open so the ice shows from the cottage.
    if (pondEdge(x, z) < 0.5) return;
    // Clusters of spruces stand laden with snow, more of them up the hills.
    const laden = relief(3 * x - 14, 3 * z + 122) + h / 80 > 0.3;
    // No tree grows high on the mountain.
    if (dell.peak && h > 30 + 6 * relief(x, z)) return;
    if (chance < standDensity(cover(x, z)))
      plantTree(x, rootHeight(ground, x, z), z, "pine", sapling < 0.25, spruce, laden);
  });

  function subject(x: number, y: number, z: number, halfX: number, height: number, halfZ: number) {
    return new THREE.Box3(
      new THREE.Vector3(x - halfX, y, z - halfZ),
      new THREE.Vector3(x + halfX, y + height, z + halfZ),
    );
  }
  const subjects = [
    subject(centre.x, centreHeight, centre.z, 2, 6.5, 2),
    ...houses.map(({ x, z, floor, forward }) =>
      forward[0] ? subject(x, floor, z, 3, 6.5, 4) : subject(x, floor, z, 4, 6.5, 3),
    ),
    ...plots.map(({ x, z, height }) => subject(x, height, z, 4, 5, 3)),
    ...stalls.map(({ x, z }) => subject(x, elevation(x, z), z, 2, 3, 2)),
    subject(snowmanSite.x, snowmanHeight, snowmanSite.z, 1, 2.5, 1),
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
    depth: riverDepthMap(() => 0, 2 * radius + 2),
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
