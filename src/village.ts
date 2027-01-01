import * as THREE from "three";
import { quarterVoxel } from "./scale";
import { elevation, quarterBlocks, pitchedRoof } from "./building";
import { assetColours as a, palette as p } from "./palette";
import type { Cell } from "./cells";
import { weightedSite, findSite, type Field } from "./sites";
import { blocksExtent } from "./surface";
import { at, lattice, turned, voxelBatch, type Box } from "./voxels";

type Model = (box: Box, glow?: Box) => void;

// Farm and woodland animals face +x. Smaller animals are drawn larger than
// life, keeping their order of size, so the shapes that identify them read
// from the wallpaper camera. The sheep's fleece reaches a metre high.
export function sheep(box: Box): void {
  const cell = lattice(box, 1 / 16);
  for (const x of [-4, 1]) for (const z of [-2, 1]) cell(x, 0, z, x + 2, 2, z + 1, a.animal.dark);
  // Step the fleece in at the belly and along the back.
  cell(-4, 2, -2, 3, 3, 2, a.animal.fleece);
  cell(-5, 3, -3, 4, 7, 3, a.animal.fleece);
  cell(-4, 7, -2, 3, 8, 2, a.animal.fleece);
  cell(4, 2, -2, 8, 6, 2, a.animal.dark);
  for (const z of [-3, 2]) cell(4, 5, z, 5, 6, z + 1, a.animal.dark);
}
// A belted cow at life size on sixteenth-voxel cells: a dark body with a white
// band round its middle, which reads across a field.
export function cow(box: Box): void {
  const cell = lattice(box, 1 / 16);
  for (const x of [-7, 5]) for (const z of [-2, 2]) cell(x - 1, 0, z - 1, x + 1, 5, z + 1, a.animal.hide);
  cell(-9, 5, -3, -3, 11, 3, a.animal.hide);
  cell(-3, 5, -3, 1, 11, 3, a.animal.fleece);
  cell(1, 5, -3, 7, 11, 3, a.animal.hide);
  cell(7, 7, -2, 10, 11, 2, a.animal.hide);
  cell(10, 8, -2, 11, 11, 2, a.animal.hide);
  cell(10, 6, -2, 12, 8, 2, p.stone);
  for (const z of [-1, 1]) cell(8, 10, z * 3 - 1, 9, 11, z * 3 + 1, a.animal.hide);
  cell(-10, 6, -0.5, -9, 10, 0.5, a.animal.hide);
}
// A bay horse a little larger than life on eighth-voxel cells: legs as long
// as the chest is deep, a level back, and a neck that climbs under a dark mane
// to a head angled down to a dark nose. It has dark hooves and a hanging tail.
export function horse(box: Box): void {
  const cell = lattice(box, 1 / 8);
  for (const x of [-3, 2])
    for (const z of [-1.5, 0.5]) {
      cell(x, 0, z, x + 1, 1, z + 1, a.animal.hide);
      cell(x, 1, z, x + 1, 4, z + 1, a.animal.bay);
    }
  cell(-3, 4, -1.5, 3, 7, 1.5, a.animal.bay);
  // The neck climbs in even steps, its crest carrying the mane.
  cell(2, 7, -0.5, 4, 8, 0.5, a.animal.bay);
  cell(3, 8, -0.5, 5, 10, 0.5, a.animal.bay);
  cell(1, 7, -0.5, 2, 8, 0.5, a.animal.hide);
  cell(2, 8, -0.5, 3, 10, 0.5, a.animal.hide);
  cell(3, 10, -0.5, 4, 11, 0.5, a.animal.hide);
  // The head steps down and forward from the poll, below a single ear.
  cell(4, 11, -0.5, 5, 12, 0.5, a.animal.bay);
  cell(4, 10, -0.5, 6, 11, 0.5, a.animal.bay);
  cell(5, 9, -0.5, 7, 10, 0.5, a.animal.bay);
  cell(6, 8, -0.5, 7, 9, 0.5, a.animal.bay);
  cell(7, 8, -0.5, 8, 9, 0.5, a.animal.hide);
  cell(-4, 3, -0.5, -3, 6, 0.5, a.animal.hide);
}
// A red deer stag a little larger than life, keeping its order of size above
// the sheep. Its body is built on eighth-voxel cells, so its
// blocks stay chunky at the wallpaper camera. Its legs are half a block
// wide, at the outer edges of the body, so each pair stands apart as the
// sheep's and cow's do.
function stag(box: Box, winter: boolean, bounding = false): void {
  const cell = lattice(box, 1 / 8);
  for (const z of [-1, 0.5]) {
    if (bounding) {
      // Hind legs trail behind, forelegs reach out beyond the chest.
      cell(-4, 2, z, -2, 3, z + 0.5, p.wood);
      cell(-6, 1, z, -3, 2, z + 0.5, p.wood);
      cell(1, 2, z, 4, 3, z + 0.5, p.wood);
      cell(3, 1, z, 5, 2, z + 0.5, p.wood);
    } else {
      for (const x of [-3, 1]) cell(x, 0, z, x + 1, 3, z + 0.5, a.animal.dark);
    }
  }
  cell(-4, 3, -1, 2, 5, 1, winter ? a.animal.dark : a.animal.fur);
  cell(1, 5, -1, 2, 7, 1, winter ? p.beige : a.animal.fur);
  cell(1, 7, -1, 3, 8, 1, a.animal.fur);
  // Keep the antlers a sixteenth of a voxel thick, with a single open fork.
  const antler = lattice(box, 1 / 16);
  for (const side of [-1, 1]) {
    const z = side > 0 ? 1 : -2;
    antler(2, 16, z, 3, 20, z + 1, a.animal.dark);
    const outer = z + side;
    antler(-1, 19, outer, 3, 20, outer + 1, a.animal.dark);
    antler(-1, 20, outer, 0, 23, outer + 1, a.animal.dark);
    antler(2, 20, outer, 3, 22, outer + 1, a.animal.dark);
  }
}
export function deer(box: Box): void {
  stag(box, false);
}
// A dark winter coat with a pale neck and a red nose that glows at dusk.
function reindeer(box: Box, glow = box): void {
  stag(box, true);
  lattice(glow, 1 / 16)(6, 14, -1, 8, 16, 1, a.mark.red);
}

// Where each reindeer of the sleigh's team flies, in eighths of a voxel ahead
// of the sleigh. The team climbs away from it, each a step above the one behind.
const team = [4, 18, 32, 46].map((x, i) => ({ x, lift: i + 1 }));

// A sleigh facing +x with daylight under the runners, a sack of gifts behind
// the seat, and the harness that reaches along its team.
export function sleigh(box: Box): void {
  const cell = lattice(box, 1 / 8);
  for (const z of [-3, 2]) {
    // A pair of upturned runners with daylight under the seat.
    cell(-18, 0, z, -5, 1, z + 1, p.yellow);
    cell(-6, 1, z, -4, 2, z + 1, p.yellow);
    cell(-5, 2, z, -4, 3, z + 1, p.yellow);
    for (const x of [-16, -10]) cell(x, 1, z, x + 1, 3, z + 1, p.wood);
    cell(-17, 4, z, -7, 5, z + 1, p.red);
    cell(-17, 5, z, -14, 6, z + 1, p.red);
  }
  cell(-18, 3, -3, -6, 4, 3, p.red);
  cell(-18, 4, -3, -17, 8, 3, p.red);
  cell(-19, 8, -3, -17, 9, 3, p.yellow);
  cell(-7, 4, -3, -6, 6, 3, p.red);
  cell(-7, 6, -3, -5, 7, 3, p.yellow);
  cell(-17, 4, -2, -12, 8, 2, p.tan);
  cell(-16, 8, -1, -13, 9, 1, p.tan);
  cell(-12, 4, -2, -11, 6, 2, p.wood);
  cell(-11, 4, -2, -9, 5, 2, p.wood);
  // A collar on each reindeer, and one trace from its hind end to the chest of
  // the reindeer behind, so the team stays clear to see.
  let hitch = -6;
  for (const { x, lift } of team) {
    for (const z of [-2, 1]) cell(x, 3 + lift, z, x + 1, 5 + lift, z + 1, p.red);
    cell(hitch, 3 + lift, -0.5, x - 4, 4 + lift, 0.5, p.wood);
    hitch = x + 2;
  }
}
// The sleigh behind four reindeer in single file, legs outstretched, with
// Santa holding the reins. Only the leader's nose goes to the glow mesh.
export function flyingSleigh(box: Box, glow = box): void {
  const step = 1 / 8;
  sleigh(box);
  santa(at(box, -10 * step, 5 * step, 0));
  for (const { x, lift } of team) stag(at(box, x * step, lift * step, 0), true, true);
  const leader = team[team.length - 1];
  const nose = leader.x + 3,
    height = 7 + leader.lift;
  lattice(glow, step)(nose, height, -0.5, nose + 1, height + 1, 0.5, p.red);
}
// Santa seated on eighth-voxel cells, facing +x with his seat at the origin: a
// red coat trimmed in white, a full white beard, and a red cap that flops
// back to a white bobble. His mittens hold the reins over the dashboard.
function santa(box: Box): void {
  const cell = lattice(box, 1 / 8);
  const { white } = p;
  const { dark } = a.mark;
  cell(-1, 0, -2, 2, 4, 2, p.red);
  cell(-1, 1, -2, 2, 1.5, 2, dark);
  for (const z of [-2, 1.5]) {
    cell(1, 2.5, z, 3.5, 3.5, z + 0.5, p.red);
    cell(3.5, 2.5, z, 4, 3.5, z + 0.5, dark);
  }
  cell(-1, 4, -1.5, 2, 4.5, 1.5, white);
  cell(-1, 4.5, -1, 1.5, 6.5, 1, p.sand);
  cell(1.5, 3.5, -1, 2.5, 5.5, 1, white);
  cell(-1.5, 6.5, -1.5, 2, 7, 1.5, white);
  cell(-1, 7, -1, 1.5, 8, 1, p.red);
  cell(-2, 7, -0.5, -1, 7.5, 0.5, p.red);
  cell(-3, 6.5, -0.5, -2, 7.5, 0.5, white);
}

// A handcart on eighth-voxel cells, a little over three metres long with its
// handles toward +z. Its bed rides level on two spoked wheels as tall as the
// bed is wide. It carries three sacks of grain.
export function cart(box: Box): void {
  const cell = lattice(box, 1 / 8);
  cell(-2.5, 2, -4, 2.5, 3, 4, p.tan);
  cell(-1.5, 3, -4, 1.5, 4, -3, p.tan);
  for (const x of [-2.5, 1.5]) {
    cell(x, 3, -4, x + 1, 4, 4, p.tan);
    cell(x, 2, 4, x + 1, 3, 9, p.wood);
  }
  cell(-1.5, 3, -3, 0.5, 5, -1, a.cloth.canvas);
  cell(0.5, 3, -2, 1.5, 4, 0, a.cloth.canvas);
  cell(-0.5, 3, 0, 1.5, 5, 3, a.cloth.canvas);
  for (const x of [-3.5, 2.5]) {
    // The rim, round a hub and four spokes.
    for (const y of [0, 4]) cell(x, y, -1.5, x + 1, y + 1, 1.5, p.wood);
    for (const z of [-2.5, 1.5]) cell(x, 1, z, x + 1, 4, z + 1, p.wood);
    cell(x, 1, -0.5, x + 1, 4, 0.5, p.wood);
    for (const z of [-1.5, 0.5]) cell(x, 2, z, x + 1, 3, z + 1, p.wood);
  }
}
// A market stall on eighth-voxel cells. It stands half a cell off centre so
// that five even stripes of the awning rest on the posts, flush with their
// outer faces.
export function stall(box: Box): void {
  const cell = lattice(box, 1 / 8);
  for (const x of [-7, 7]) for (const z of [-4, 3]) cell(x, 0, z, x + 1, 11, z + 1, p.wood);
  cell(-7, 3, -4, 8, 4, 4, p.wood);
  // Two broad blocks of produce under the awning.
  cell(-4, 4, -1, 0, 6, 3, p.red);
  cell(1, 4, -1, 5, 6, 3, p.yellow);
  for (let i = 0; i < 5; i++) cell(3 * i - 7, 11, -5, 3 * i - 4, 12, 5, i % 2 ? a.cloth.canvas : a.cloth.dyed);
}

// An orchard tree on the quarter-voxel grid: a trunk one block across under
// a crown of two crossed tiers with their corners rounded, and fruit or
// blossom set half into the crown's faces.
export function appleTree(box: Box, blossom = false): void {
  const v = quarterVoxel;
  box(0, 2.5 * v, 0, v, 5 * v, v, p.wood);
  box(0, 7 * v, 0, 9 * v, 4 * v, 7 * v, p.green);
  box(0, 8 * v, 0, 7 * v, 6 * v, 9 * v, p.green);
  box(0, 11.5 * v, 0, 5 * v, v, 5 * v, p.green);
  for (const [x, y, z] of [
    [4, 6.5, 3.5],
    [-3, 5.5, 4.5],
    [1, 9.5, 4.5],
    [4.5, 6.5, -2],
  ])
    box(x * v, y * v, z * v, v, v, v, blossom ? a.harvest.blossom : p.red);
}
export function mill(box: Box): void {
  const block = quarterBlocks(box);
  block(-8, -4, -5, 16, 4, 10, p.stone, "masonry");
  block(-8, 0, -5, 16, 8, 9, p.beige, "plaster");
  // A wide door and a window over a stone footing, and a sack door under
  // the eaves above the door, with the hoist beam that lifts sacks to it.
  const front = [
    { pattern: "...DDD...WWWWW..", y: 2 },
    { pattern: "...LLL..........", y: 6, height: 2 },
  ];
  elevation(block, -8, 5, 8, front, {
    wall: p.beige,
    base: { height: 2, color: p.stone },
    door: { height: 5, color: p.wood },
  });
  block(-4, 7.5, 5, 1, 0.5, 1, p.wood);
  pitchedRoof(block, "gable", 9, 6, 8, 6, p.beige, p.terracotta, { loftWindow: true });
}

// The axle of the mill's water wheel, on the stream side of the mill, low
// enough that the lowest paddles dip half a voxel into a race whose surface
// lies half a voxel below the mill floor. The wheel is drawn apart by
// millWheel, so it can turn.
export const millAxle = new THREE.Vector3(8 * quarterVoxel, 0.5 * quarterVoxel, 0.5 * quarterVoxel);

// Two timber rims joined by paddles, about the axle at the origin along x.
export function millWheel(box: Box): void {
  const block = quarterBlocks(box);
  for (let y = -4; y <= 4; y++)
    for (let z = -4; z <= 4; z++) {
      const r = Math.hypot(y, z);
      if (r > 4.6 || (r < 3.4 && y !== 0 && z !== 0)) continue;
      for (const x of [0, 3]) block(x, y - 0.5, z - 0.5, 1, 1, 1, p.wood);
      if (r >= 3.4 && (y + z) % 2 === 0) block(1, y - 0.5, z - 0.5, 2, 1, 1, p.wood);
    }
}

// The mill with its wheel at rest.
export function millAtRest(box: Box): void {
  mill(box);
  millWheel(at(box, millAxle.x, millAxle.y, millAxle.z));
}

export const animals = [
  { name: "Red deer", draw: deer },
  { name: "Reindeer", draw: reindeer },
  { name: "Grazing sheep", draw: sheep },
  { name: "Belted cow", draw: cow },
  { name: "Bay horse", draw: horse },
];

// The room an animal likes between itself and its neighbours, in voxels.
const elbowRoom = 0.5;

type VillageYard = {
  place: (draw: Model, tx: number, tz: number, radius: number, turn?: boolean | number) => Cell | false;
  graze: (
    draw: Model,
    tx: number,
    tz: number,
    radius: number,
    heading: number,
    options: { random: () => number; habitat?: Field; spread?: number },
  ) => Cell | false;
  near: (x: number, z: number, margin?: number) => boolean;
};

// Reserve a dry, level footprint near the activity the prop belongs to.
export function villageYard(
  box: Box,
  elevation: Field,
  free: (x: number, z: number) => boolean,
  glow = box,
): VillageYard {
  const occupied: { x: number; z: number; radius: number }[] = [];
  // Points along the back of each animal, from tail to nose.
  const spines: Cell[][] = [];
  function near(x: number, z: number, margin = 0) {
    return occupied.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + margin);
  }
  function eligible(draw: Model, x: number, z: number, radius: number) {
    if (near(x, z, radius)) return false;
    const h = elevation(x, z);
    // A sheep fits within one terrain cell. Leave room between fleeces
    // without requiring the eight neighbouring cells to be level too.
    if (draw === sheep) return h > 0 && free(x, z);
    for (const dx of [-radius, 0, radius])
      for (const dz of [-radius, 0, radius])
        if (h <= 0 || !free(x + dx, z + dz) || elevation(x + dx, z + dz) !== h) return false;
    return true;
  }
  function place(draw: Model, tx: number, tz: number, radius: number, turn: boolean | number = false) {
    const x = Math.round(tx),
      z = Math.round(tz);
    const site = findSite(x - 3, x + 3, z - 3, z + 3, 1, (cx, cz) =>
      eligible(draw, cx, cz, radius) ? Math.hypot(cx - tx, cz - tz) : Infinity,
    );
    if (!site) return false;
    const h = elevation(site.x, site.z);
    draw(at(box, site.x, h, site.z, turn), at(glow, site.x, h, site.z, turn));
    occupied.push({ ...site, radius });
    return site;
  }
  // Stand an animal within `spread` cells of a point, turned as near to
  // `heading` as leaves it clear of its neighbours, of fences and of steps in
  // the ground.
  function graze(
    draw: Model,
    tx: number,
    tz: number,
    radius: number,
    heading: number,
    { random, habitat, spread = 5 }: { random: () => number; habitat?: Field; spread?: number },
  ) {
    const x = Math.round(tx),
      z = Math.round(tz);
    const found = weightedSite(
      x - spread,
      x + spread,
      z - spread,
      z + spread,
      1,
      (cx, cz) =>
        eligible(draw, cx, cz, radius) ? (habitat?.(cx, cz) ?? 1) / (1 + ((cx - tx) ** 2 + (cz - tz) ** 2) / 6) : 0,
      random,
    );
    if (!found) return false;
    const site: Cell = found;
    const h = elevation(site.x, site.z);
    const model = voxelBatch();
    draw(model.box);
    const { min, max } = blocksExtent(model.blocks);
    function stance(angle: number) {
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      function point(a: number, c: number) {
        return { x: site.x + a * cos + c * sin, z: site.z + c * cos - a * sin };
      }
      const spine = [0, 0.25, 0.5, 0.75, 1].map(t => point(THREE.MathUtils.lerp(min.x, max.x, t), 0));
      const corners = [min.x, max.x].flatMap(a => [min.z, max.z].map(c => point(a, c)));
      const fits = corners.every(p => free(p.x, p.z) && elevation(p.x, p.z) === h);
      const gap = Math.min(...spines.flat().flatMap(p => spine.map(q => Math.hypot(p.x - q.x, p.z - q.z))));
      const room = Math.min(gap, max.z - min.z + elbowRoom);
      return { angle, spine, score: fits ? room : room - 10 };
    }
    // Try ever wider turns either way, and keep the first of the clearest.
    const turns = Array.from({ length: 24 }, (_, i) => ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 12);
    const best = turns.map(turn => stance(heading + turn)).reduce((a, b) => (b.score > a.score ? b : a));
    draw(turned(box, site.x, h, site.z, best.angle), turned(glow, site.x, h, site.z, best.angle));
    occupied.push({ ...site, radius });
    spines.push(best.spine);
    return site;
  }
  return { place, graze, near };
}
