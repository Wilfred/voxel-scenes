import * as THREE from "three";
import { voxel } from "./scale";
import { elevation, voxelBlocks, pitchedRoof } from "./building";
import { assetColours as a, palette as p } from "./palette";
import { weightedSite, findSite, type Field } from "./sites";
import { at, lattice, type Box } from "./voxels";

type Model = (box: Box, glow?: Box) => void;

// Farm and woodland animals face +x. Smaller animals are drawn larger than
// life, keeping their order of size, so the shapes that identify them read
// from the wallpaper camera. The sheep's fleece reaches a metre high.
export const sheep: Model = box => {
  const cell = lattice(box, voxel / 4);
  for (const x of [-4, 1]) for (const z of [-2, 1]) cell(x, 0, z, x + 2, 2, z + 1, a.animal.dark);
  // Step the fleece in at the belly and along the back.
  cell(-4, 2, -2, 3, 3, 2, a.animal.fleece);
  cell(-5, 3, -3, 4, 7, 3, a.animal.fleece);
  cell(-4, 7, -2, 3, 8, 2, a.animal.fleece);
  cell(4, 2, -2, 8, 6, 2, a.animal.dark);
  for (const z of [-3, 2]) cell(4, 5, z, 5, 6, z + 1, a.animal.dark);
};
// A belted cow at life size on quarter-voxel cells: a dark body with a white
// band round its middle, which reads across a field.
export const cow: Model = box => {
  const cell = lattice(box, voxel / 4);
  for (const x of [-7, 5]) for (const z of [-2, 2]) cell(x - 1, 0, z - 1, x + 1, 5, z + 1, a.animal.hide);
  cell(-9, 5, -3, -3, 11, 3, a.animal.hide);
  cell(-3, 5, -3, 1, 11, 3, a.animal.fleece);
  cell(1, 5, -3, 7, 11, 3, a.animal.hide);
  cell(7, 7, -2, 10, 11, 2, a.animal.hide);
  cell(10, 8, -2, 11, 11, 2, a.animal.hide);
  cell(10, 6, -2, 12, 8, 2, p.stone);
  for (const z of [-1, 1]) cell(8, 10, z * 3 - 1, 9, 11, z * 3 + 1, a.animal.hide);
  cell(-10, 6, -0.5, -9, 10, 0.5, a.animal.hide);
};
// A bay horse a little larger than life on quarter-voxel cells, like the cow,
// in the proportions of a well-made horse: square, as tall at the withers as
// it is long from shoulder to buttock, with legs as long as the chest is deep
// and a level back. The neck runs up and forward at about 45 degrees under a
// dark mane, half as long again as the head, which angles down to a dark
// muzzle. It has dark lower legs, upright ears and a hanging tail.
export const horse: Model = box => {
  const cell = lattice(box, voxel / 4);
  // Each leg tapers from a bay forearm or thigh to a slim lower leg with a
  // dark hoof.
  for (const x of [-6, 4])
    for (const z of [-2, 1]) {
      cell(x, 0, z, x + 1, 2, z + 1, a.animal.hide);
      cell(x, 2, z, x + 1, 5, z + 1, a.animal.bay);
      cell(x, 5, z, x + 2, 7, z + 1, a.animal.bay);
    }
  // A rounded haunch above the hind legs and a tucked flank.
  cell(-6, 7, -2, -3, 13, 2, a.animal.bay);
  cell(-7, 8, -2, -6, 12, 2, a.animal.bay);
  cell(-3, 8, -2, 1, 13, 2, a.animal.bay);
  cell(1, 7, -2, 6, 13, 2, a.animal.bay);
  // The neck climbs in even steps, its crest carrying the mane.
  cell(3, 13, -1, 8, 15, 1, a.animal.bay);
  cell(5, 15, -1, 9, 17, 1, a.animal.bay);
  cell(6, 17, -1, 9, 19, 1, a.animal.bay);
  cell(2, 13, -0.5, 3, 15, 0.5, a.animal.hide);
  cell(4, 15, -0.5, 5, 17, 0.5, a.animal.hide);
  cell(5, 17, -0.5, 6, 19, 0.5, a.animal.hide);
  cell(6, 19, -0.5, 7, 21, 0.5, a.animal.hide);
  // The head runs down and forward at 45 degrees from the poll to a dark
  // nose, clear of the neck beneath the jaw.
  cell(7, 19, -1, 10, 21, 1, a.animal.bay);
  cell(9, 17, -1, 12, 19, 1, a.animal.bay);
  cell(11, 15, -1, 13, 17, 1, a.animal.bay);
  cell(13, 15, -1, 14, 17, 1, a.animal.hide);
  cell(7, 21, -1, 8, 23, 1, a.animal.bay);
  cell(-8, 8, -1, -7, 12, 1, a.animal.hide);
  cell(-8, 4, -1, -6, 8, 1, a.animal.hide);
};
// A red deer stag a little larger than life, keeping its order of size above
// the sheep. Its body is built on half-voxel cells, so its
// blocks stay chunky at the wallpaper camera. Its legs are half a block
// wide, at the outer edges of the body, so each pair stands apart as the
// sheep's and cow's do.
function stag(box: Box, winter: boolean, bounding = false) {
  const cell = lattice(box, voxel / 2);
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
  // Keep the antlers one quarter-voxel thick, with a single open fork.
  const antler = lattice(box, voxel / 4);
  for (const side of [-1, 1]) {
    const z = side > 0 ? 1 : -2;
    antler(2, 16, z, 3, 20, z + 1, a.animal.dark);
    const outer = z + side;
    antler(-1, 19, outer, 3, 20, outer + 1, a.animal.dark);
    antler(-1, 20, outer, 0, 23, outer + 1, a.animal.dark);
    antler(2, 20, outer, 3, 22, outer + 1, a.animal.dark);
  }
}
export const deer: Model = box => stag(box, false);
// A dark winter coat with a pale neck and a red nose that glows at dusk.
export const reindeer: Model = (box, glow = box) => {
  stag(box, true);
  lattice(glow, voxel / 4)(6, 14, -1, 8, 16, 1, a.mark.red);
};

// A sleigh facing +x, with a team of reindeer in single file or in pairs,
// flying with daylight under the runners or standing on the snow. A sack of
// gifts rides behind the seat, and a hitched sleigh has Santa at the reins.
// Only the leader's nose goes to the glow mesh.
export type SleighOptions = { team?: 0 | 2 | 4; flying?: boolean; sack?: boolean; driver?: boolean };
export function sleighTeam(
  box: Box,
  glow: Box,
  { team = 2, flying = true, sack = true, driver = team > 0 }: SleighOptions = {},
) {
  const step = voxel / 2;
  const cell = lattice(box, step);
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
  if (sack) {
    cell(-17, 4, -2, -12, 8, 2, p.tan);
    cell(-16, 8, -1, -13, 9, 1, p.tan);
  }
  cell(-12, 4, -2, -11, 6, 2, p.wood);
  cell(-11, 4, -2, -9, 5, 2, p.wood);
  if (driver) santa(at(box, -10 * step, 5 * step, 0));
  if (!team) return;

  // A flying team climbs away from the sleigh, each rank a step above the
  // one behind, legs outstretched. A standing team waits on the snow.
  const files = team === 4 ? [-1.5, 1.5] : [0];
  let hitch = -6;
  let lift = 0;
  for (const x of [4, 18]) {
    if (flying) lift++;
    for (const file of files) {
      stag(at(box, x * step, lift * step, file * step), true, flying);
      for (const z of [-1.5, 1]) {
        cell(x, 3 + lift, z + file, x + 1, 5 + lift, z + file + 0.5, p.red);
        cell(hitch, 4 + lift, z + file, x, 4.5 + lift, z + file + 0.5, p.wood);
      }
    }
    hitch = x + 1;
  }
  const lead = files[files.length - 1];
  lattice(glow, step)(21, 7 + lift, lead - 0.5, 22, 8 + lift, lead + 0.5, p.red);
}
// Santa seated on half-voxel cells, facing +x with his seat at the origin: a
// red coat trimmed in white, a full white beard, and a red cap that flops
// back to a white bobble. His mittens hold the reins over the dashboard.
function santa(box: Box) {
  const cell = lattice(box, voxel / 2);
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
export const flyingSleigh: Model = (box, glow = box) => sleighTeam(box, glow);

// A three-metre handcart on quarter-voxel cells, its bed a metre and a
// quarter wide, on wheels as tall as its bed is wide, set out on stub axles.
// It carries three sacks of grain.
// It stands tipped forward with its handles on the ground. The tipped bed is
// drawn as the cells whose centres fall inside it.
export const cart: Model = box => {
  const cell = lattice(box, voxel / 4);
  // The bed, its sides and front board, and the handles, in cells, level
  // with the axle at the origin and the handles toward +z.
  const parts: [number, number, number, number, number, number, number?][] = [
    [-5, 0, -8, 5, 1, 8, p.tan],
    [-5, 1, -8, -4, 3, 8],
    [4, 1, -8, 5, 3, 8],
    [-4, 1, -8, 4, 3, -7],
    [-5, 0, 8, -4, 1, 18],
    [4, 0, 8, 5, 1, 18],
    [-4, 1, -7, 0, 5, -2, a.cloth.canvas],
    [0, 1, -7, 4, 4, -3, a.cloth.canvas],
    [-3, 1, -1, 1, 4, 4, a.cloth.canvas],
  ];
  const axle = 5;
  // Tip forward until the handle ends rest on the ground.
  const tilt = Math.asin(axle / 18);
  const cos = Math.cos(tilt),
    sin = Math.sin(tilt);
  for (let y = 0; y < 14; y++)
    for (let z = -12; z < 20; z++) {
      // Turn each cell centre back into the level cart.
      const cy = y + 0.5 - axle,
        cz = z + 0.5;
      const ly = cy * cos + cz * sin,
        lz = cz * cos - cy * sin;
      for (const [x0, y0, z0, x1, y1, z1, colour = p.wood] of parts)
        if (ly >= y0 && ly < y1 && lz >= z0 && lz < z1) cell(x0, y, z, x1, y + 1, z + 1, colour);
    }
  // Spoked wheels outside the bed, turning on the axle.
  for (const [inner, outer] of [
    [-7, -6],
    [6, 7],
  ]) {
    cell(inner < 0 ? outer : inner - 1, axle - 1, -1, inner < 0 ? outer + 1 : inner, axle + 1, 1, p.wood);
    for (let y = 0; y < 2 * axle; y++)
      for (let z = -axle; z < axle; z++) {
        const r = Math.hypot(y + 0.5 - axle, z + 0.5);
        const spoke = y === axle - 1 || y === axle || z === -1 || z === 0;
        if (r < axle && (r > axle - 1 || spoke)) cell(inner, y, z, outer, y + 1, z + 1, p.wood);
      }
  }
};
// A market stall on half-voxel cells. It stands half a cell off centre so
// that five even stripes of the awning rest on the posts, flush with their
// outer faces.
export const stall: Model = box => {
  const cell = lattice(box, voxel / 2);
  for (const x of [-7, 7]) for (const z of [-4, 3]) cell(x, 0, z, x + 1, 11, z + 1, p.wood);
  cell(-7, 3, -4, 8, 4, 4, p.wood);
  // Two broad blocks of produce under the awning.
  cell(-4, 4, -1, 0, 6, 3, p.red);
  cell(1, 4, -1, 5, 6, 3, p.yellow);
  for (let i = 0; i < 5; i++) cell(3 * i - 7, 11, -5, 3 * i - 4, 12, 5, i % 2 ? a.cloth.canvas : a.cloth.dyed);
};

// An orchard tree on the voxel grid: a trunk one voxel across under
// a crown of two crossed tiers with their corners rounded, and fruit or
// blossom set half into the crown's faces.
export function appleTree(box: Box, blossom = false) {
  const v = voxel;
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
export const mill: Model = box => {
  const block = voxelBlocks(box);
  block(-8, -4, -5, 16, 4, 10, p.stone);
  block(-8, 0, -5, 16, 8, 9, p.beige);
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
};

// The axle of the mill's water wheel, on the stream side of the mill, low
// enough that the lowest paddles dip two voxels into a race whose surface
// lies half a unit below the mill floor. The wheel is drawn apart by
// millWheel, so it can turn.
export const millAxle = new THREE.Vector3(8 * voxel, 0.5 * voxel, 0.5 * voxel);

// Two timber rims joined by paddles, about the axle at the origin along x.
export const millWheel: Model = box => {
  const block = voxelBlocks(box);
  for (let y = -4; y <= 4; y++)
    for (let z = -4; z <= 4; z++) {
      const r = Math.hypot(y, z);
      if (r > 4.6 || (r < 3.4 && y !== 0 && z !== 0)) continue;
      for (const x of [0, 3]) block(x, y - 0.5, z - 0.5, 1, 1, 1, p.wood);
      if (r >= 3.4 && (y + z) % 2 === 0) block(1, y - 0.5, z - 0.5, 2, 1, 1, p.wood);
    }
};

// The mill with its wheel at rest.
export const millAtRest: Model = box => {
  mill(box);
  millWheel(at(box, millAxle.x, millAxle.y, millAxle.z));
};

export const animals = [
  { name: "Red deer", draw: deer },
  { name: "Reindeer", draw: reindeer },
  { name: "Grazing sheep", draw: sheep },
  { name: "Belted cow", draw: cow },
  { name: "Bay horse", draw: horse },
];

// Reserve a dry, level footprint near the activity the prop belongs to.
export function villageYard(box: Box, elevation: Field, free: (x: number, z: number) => boolean, glow = box) {
  const occupied: { x: number; z: number; radius: number }[] = [];
  const near = (x: number, z: number, margin = 0) =>
    occupied.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + margin);
  function place(
    draw: Model,
    tx: number,
    tz: number,
    radius: number,
    turn: boolean | number = false,
    // Wildlife ranges `spread` cells from its target, five by default.
    wildlife?: { random: () => number; habitat?: Field; spread?: number },
  ) {
    function eligible(x: number, z: number) {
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
    const x = Math.round(tx),
      z = Math.round(tz);
    const site = wildlife
      ? weightedSite(
          x - (wildlife.spread ?? 5),
          x + (wildlife.spread ?? 5),
          z - (wildlife.spread ?? 5),
          z + (wildlife.spread ?? 5),
          1,
          (cx, cz) =>
            eligible(cx, cz) ? (wildlife.habitat?.(cx, cz) ?? 1) / (1 + ((cx - tx) ** 2 + (cz - tz) ** 2) / 6) : 0,
          wildlife.random,
        )
      : findSite(x - 3, x + 3, z - 3, z + 3, 1, (cx, cz) =>
          eligible(cx, cz) ? Math.hypot(cx - tx, cz - tz) : Infinity,
        );
    if (!site) return false;
    const h = elevation(site.x, site.z);
    draw(at(box, site.x, h, site.z, turn), at(glow, site.x, h, site.z, turn));
    occupied.push({ ...site, radius });
    return site;
  }
  return { place, near };
}
