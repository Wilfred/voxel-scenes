import * as THREE from "three";
import { voxel } from "./scale";
import { elevation, voxelBlocks, pitchedRoof } from "./building";
import { assetColours as a, palette as p } from "./palette";
import { weightedSite, findSite, type Field } from "./sites";
import { at, lattice, type Box } from "./voxels";

type Model = (box: Box, glow?: Box) => void;

// Farm and woodland animals face +x. Smaller animals are drawn larger than
// life, keeping their order of size, so the shapes that identify them read
// from the wallpaper camera. Animals share quarter-voxel cells; the sheep is two
// fifths larger than life on them.
export const sheep: Model = box => {
  const cell = lattice(box, voxel / 4);
  for (const x of [-6, 3]) for (const z of [-2, 1]) cell(x, 0, z, x + 2, 3, z + 1, a.animal.dark);
  cell(-7, 3, -3, 6, 10, 3, a.animal.fleece);
  cell(6, 4, -2, 10, 8, 2, a.animal.dark);
  for (const z of [-3, 2]) cell(6, 7, z, 7, 8, z + 1, a.animal.dark);
};
// A belted cow at life size on quarter-voxel cells: a dark body with a white
// band round its middle, which reads across a field.
export const cow: Model = box => {
  const cell = lattice(box, voxel / 4);
  for (const x of [-7, 5]) for (const z of [-2, 2]) cell(x - 1, 0, z - 1, x + 1, 5, z + 1, a.animal.hide);
  cell(-9, 5, -3, -3, 11, 3, a.animal.hide);
  cell(-3, 5, -3, 1, 11, 3, a.animal.fleece);
  cell(1, 5, -3, 7, 11, 3, a.animal.hide);
  cell(7, 7, -1.5, 11, 11, 1.5, a.animal.hide);
  cell(11, 7, -1.5, 12, 9, 1.5, a.animal.muzzle);
  for (const z of [-1, 1]) cell(8, 11, z * 2 - 0.5, 9, 12, z * 2 + 0.5, a.animal.hide);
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
  cell(-7, 7, -2, 6, 13, 2, a.animal.bay);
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
  cell(-8, 7, -0.5, -7, 12, 0.5, a.animal.hide);
};
// A red deer stag a little larger than life, keeping its order of size above
// the sheep. Its body is built on half-voxel cells, so its
// blocks stay chunky at the wallpaper camera. Its legs are half a block
// wide, at the outer edges of the body, so each pair stands apart as the
// sheep's and cow's do. It has plain fur with no more than a stub of a tail,
// and branching antlers on quarter-voxel cells, like the cow's head.
export const deer: Model = box => stag(box, a.animal.fur);
function stag(box: Box, neck: number) {
  const cell = lattice(box, voxel / 2);
  for (const x of [-3, 1]) for (const z of [-1, 0.5]) cell(x, 0, z, x + 1, 3, z + 0.5, a.animal.dark);
  cell(-4, 3, -1, 2, 5, 1, a.animal.fur);
  cell(1, 5, -1, 2, 7, 1, neck);
  cell(1, 7, -1, 3, 8, 1, a.animal.fur);
  // Each beam rises from the crown of the head and sweeps back and out, with
  // a brow tine and a middle tine reaching forward and a forked crown.
  const fine = lattice(box, voxel / 4);
  for (const side of [-1, 1]) {
    const tine = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) =>
      side > 0 ? fine(x0, y0, z0, x1, y1, z1, a.animal.dark) : fine(x0, y0, -z1, x1, y1, -z0, a.animal.dark);
    tine(2, 16, 3, 18, 1, 2);
    tine(1, 18, 2, 21, 2, 3);
    tine(0, 21, 1, 23, 3, 4);
    tine(3, 17, 5, 18, 1, 2);
    tine(2, 20, 4, 21, 2, 3);
    tine(1, 23, 2, 25, 3, 4);
    tine(-1, 23, 0, 25, 3, 4);
  }
}
// A reindeer for Christmas: the stag with a pale ruff down its neck and a
// red nose that shines unlit, drawn to `glow`, so it reads at dusk.
export const reindeer: Model = (box, glow = box) => {
  stag(box, a.animal.fleece);
  lattice(glow, voxel / 4)(6, 14, -1, 8, 16, 1, a.mark.red);
};
// A slatted creel about 75 centimetres long with a rope handle, on the
// animals' quarter-voxel cells.
export const creel: Model = box => {
  const cell = lattice(box, voxel / 4);
  cell(-3, 0, -2, 3, 1, 2, p.wood);
  for (const x of [-3, 2]) cell(x, 1, -2, x + 1, 3, 2, p.wood);
  for (const z of [-2, 1]) cell(-2, 1, z, 2, 3, z + 1, p.wood);
  cell(-1, 3, -2, 1, 4, 2, a.cloth.canvas);
};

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
    [-5, 0, -8, 5, 1, 8, p.sawnWood],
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
  cell(-7, 4, -4, 8, 5, 4, p.wood);
  for (let i = 0; i < 5; i++) cell(3 * i - 7, 11, -5, 3 * i - 4, 12, 5, i % 2 ? a.cloth.canvas : a.cloth.dyed);
};

// An orchard tree on the voxel grid: a trunk one voxel across under
// a crown of two crossed tiers with their corners rounded, and fruit or
// blossom set half into the crown's faces.
export function appleTree(box: Box, blossom = false) {
  const v = voxel;
  box(0, 2.5 * v, 0, v, 5 * v, v, p.wood);
  box(0, 7 * v, 0, 9 * v, 4 * v, 7 * v, p.green.leaf);
  box(0, 8 * v, 0, 7 * v, 6 * v, 9 * v, p.green.leaf);
  box(0, 11.5 * v, 0, 5 * v, v, 5 * v, p.green.leaf);
  for (const [x, y, z] of [
    [4, 6.5, 3.5],
    [-3, 5.5, 4.5],
    [1, 9.5, 4.5],
    [4.5, 6.5, -2],
  ])
    box(x * v, y * v, z * v, v, v, v, blossom ? a.harvest.blossom : p.fruit.red);
}
export const mill: Model = box => {
  const block = voxelBlocks(box);
  block(-8, -4, -5, 16, 4, 10, p.ground.stone);
  block(-8, 0, -5, 16, 8, 9, p.cottage.plaster);
  // A wide door and a window over a stone footing, and a sack door under
  // the eaves above the door, with the hoist beam that lifts sacks to it.
  const front = [
    { pattern: "...DDD...WWWWW..", y: 2 },
    { pattern: "...LLL..........", y: 6, height: 2 },
  ];
  elevation(block, -8, 5, 8, front, {
    wall: p.cottage.plaster,
    base: { height: 2, color: p.ground.stone },
    door: { height: 5, color: p.wood },
  });
  block(-4, 7.5, 5, 1, 0.5, 1, p.wood);
  pitchedRoof(block, "gable", 9, 6, 8, 6, p.cottage.plaster);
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
