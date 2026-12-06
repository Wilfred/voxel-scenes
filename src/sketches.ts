import { masonryCourses, pitchedRoof } from "./building";
import { palette as p } from "./palette";
import { constructionVoxel as v } from "./scale";
import { lattice, type Box } from "./voxels";

// Sketch models for review: buildings, crossings, water features,
// vegetation, wildlife and props that new scenes could use. Buildings and
// trees use the half-metre construction voxel; animals and hand-sized props
// use finer lattices like the village animals.

type Model = (box: Box) => void;

// A whitewashed tower mill about ten metres to the cap, its four sails at
// rest in a cross on the +z face.
export const windmill: Model = box => {
  const course = masonryCourses(box);
  course(-5, -4, -5, 10, 4, 10, p.ground.stone);
  // The tower tapers in two steps, its corners cut back by a course.
  const tiers = [
    [0, 7, 4],
    [7, 13, 3.5],
    [13, 18, 3],
  ];
  for (const [bottom, top, half] of tiers) {
    course(-half, bottom, -half + 1, 2 * half, top - bottom, 2 * half - 2, p.cottage.plaster);
    course(-half + 1, bottom, -half, 2 * half - 2, top - bottom, 2 * half, p.cottage.plaster);
  }
  course(-1, 0, 3.5, 2, 4, 0.5, p.wood);
  course(-1, 4, 3.5, 2, 0.5, 0.5, p.ground.stone);
  course(-0.5, 9, 3, 1, 2, 0.5, p.cottage.glass);
  // A boat-shaped cap of tile.
  course(-3.5, 18, -3, 7, 1, 6, p.cottage.tile);
  course(-2.5, 19, -3.5, 5, 1, 7, p.cottage.tile);
  course(-1.5, 20, -3, 3, 1, 6, p.cottage.tile);
  // The windshaft carries the hub out in front of the cap.
  const hub = 19;
  course(-0.5, hub - 0.5, 3, 1, 1, 2, p.wood);
  const sail = (dx: number, dy: number) => {
    for (let i = 1; i <= 11; i++) {
      const [x, y] = [dx * i, dy * i];
      course(x - 0.5, hub - 0.5 + y, 4.5, 1, 1, 0.5, p.wood);
      if (i < 3) continue;
      // Canvas on the trailing side of each stock, crossed by a bar every
      // other course.
      const [sx, sy] = [-dy, dx];
      for (const k of [1, 2])
        course(
          x + sx * k - 0.5,
          hub - 0.5 + y + sy * k,
          4.5,
          1,
          1,
          0.5,
          i % 2 === 0 || k === 2 ? p.wood : p.cloth.canvas,
        );
    }
  };
  sail(0, 1);
  sail(1, 0);
  sail(0, -1);
  sail(-1, 0);
};

// A small stone chapel with its door in the +x gable and a bell-cote above
// it, and tall lancet windows down the +z side.
export const chapel: Model = box => {
  const course = masonryCourses(box);
  const stone = p.ground.stone;
  course(-9, -4, -5, 18, 4, 10, stone);
  course(-8, 0, -3.5, 14.5, 7, 7, stone);
  // The south wall, with a lancet in each bay.
  for (let x = -8; x < 6.5; x++) {
    const lancet = x === -6 || x === -2 || x === 2;
    course(x, 0, 3.5, 1, 7, 0.5, lancet ? p.cottage.glass : stone);
    if (lancet) {
      course(x, 0, 3.5, 1, 2, 0.5, stone);
      course(x, 5, 3.5, 1, 2, 0.5, stone);
    }
  }
  course(-8, 0, -4, 14.5, 7, 0.5, stone);
  // The west gable frames a recessed door under a stone lintel.
  course(6.5, 0, -4, 1, 7, 3, stone);
  course(6.5, 0, 1, 1, 7, 3, stone);
  course(6.5, 4, -1, 1, 3, 2, stone);
  course(6, 0, -1, 0.5, 4, 2, p.wood);
  course(6.5, 0, -1, 1.5, 0.5, 2, stone);
  pitchedRoof(course, "gable", 8.5, 5, 7, 5, stone);
  // Two piers carry a bell under a little tiled cap.
  for (const z of [-1.5, 0.5]) course(6.5, 12, z, 1, 3, 1, stone);
  course(6.75, 12.5, -0.5, 0.5, 1.5, 1, p.wader.dark);
  course(6, 15, -2, 2, 1, 4, p.cottage.tile);
  course(6.5, 16, -1, 1, 0.5, 2, p.cottage.tile);
};

// A single stone arch: `span` courses between the abutments and the deck
// `rise` courses above the water at y = 0, with low parapets.
export function stoneArch(box: Box, span = 12, rise = 8, width = 6) {
  const course = masonryCourses(box);
  const half = span / 2;
  const reach = half + 5;
  for (let x = -reach; x < reach; x++) {
    const centre = x + 0.5;
    const opening = Math.abs(centre) < half ? Math.round(1 + (rise - 3) * Math.sqrt(1 - (centre / half) ** 2)) : -4;
    course(x, opening, -width / 2, 1, rise - opening, width, p.ground.stone);
    // The voussoirs show as a darker ring round the opening.
    if (opening > -4) course(x, opening, -width / 2 - 0.25, 1, 1, width + 0.5, p.wader.grey);
    for (const z of [-width / 2, width / 2 - 1]) course(x, rise, z, 1, 2, 1, p.ground.stone);
  }
  course(-reach, rise - 0.25, -width / 2 + 1, 2 * reach, 0.25, width - 2, p.ground.path);
}

// Flat-topped stones across a shallow ford, a stride apart, each about a
// metre across and standing a quarter metre clear of the water.
export function steppingStones(box: Box, stones: [number, number][]) {
  for (const [x, z] of stones) {
    box(x, -0.25, z, 0.5, 0.75, 0.5, p.ground.stone);
    box(x + 0.125, 0.0625, z - 0.0625, 0.375, 0.125, 0.375, p.wader.grey);
  }
}

const ford: [number, number][] = [
  [-2, 0],
  [-1.25, 0.25],
  [-0.5, 0],
  [0.25, -0.25],
  [1, 0],
  [1.75, 0.25],
];
export const fordStones: Model = box => {
  box(0, -0.5, 0, 5, 0.25, 2, p.ground.riverbed);
  steppingStones(box, ford);
};

// A raft of lily pads on still water at y = 0, a few flowering, with a clump
// of yellow flag iris at the margin.
export function lilyPads(box: Box, x: number, z: number, seed = 0) {
  const pads = [
    [0, 0],
    [0.5, 0.25],
    [-0.5, 0.375],
    [0.25, -0.5],
    [-0.25, -0.25],
    [0.75, -0.25],
    [-0.75, -0.125],
  ];
  pads.forEach(([dx, dz], i) => {
    box(x + dx, 0.03, z + dz, 0.375, 0.0625, 0.375, p.bloom.lilyPad);
    if ((i + seed) % 3 === 0) box(x + dx, 0.09, z + dz, 0.125, 0.125, 0.125, p.bloom.lily);
  });
}
export function irisClump(box: Box, x: number, h: number, z: number) {
  const cell = lattice(box, 1 / 16);
  const ox = x * 16,
    oy = h * 16,
    oz = z * 16;
  for (const [dx, dz, tall] of [
    [0, 0, 9],
    [2, 1, 7],
    [-2, 1, 8],
    [1, -2, 6],
    [-1, -1, 10],
  ]) {
    cell(ox + dx, oy, oz + dz, ox + dx + 1, oy + tall, oz + dz + 1, p.green.leafTip);
    if (tall >= 8)
      cell(ox + dx - 0.5, oy + tall, oz + dz - 0.5, ox + dx + 1.5, oy + tall + 1.5, oz + dz + 1.5, p.bloom.iris);
  }
}
export const pondMargin: Model = box => {
  box(0, -0.125, 0, 4, 0.25, 3, p.water.river);
  lilyPads(box, 0.5, 0.25);
  irisClump(box, -1.5, 0, -1);
};

// A beaver lodge: a low dome of heaped sticks rising from the water, about
// four metres across, with a few branches poking out of the pile.
export const beaverLodge: Model = box => {
  const tiers = [
    [9, 0],
    [9, 1],
    [7, 2],
    [5, 3],
    [3, 4],
  ];
  for (const [width, y] of tiers) {
    box(0, (y - 1) * v + v / 2, 0, width * v, v, (width - 2) * v, p.wood);
    box(0, (y - 1) * v + v / 2, 0, (width - 2) * v, v, width * v, p.wood);
  }
  for (const [x, y, z, w, d] of [
    [1.25, 0.6, 0.25, 0.75, 0.125],
    [-0.5, 0.85, 0.75, 0.125, 0.75],
    [-1.1, 0.35, -0.6, 0.6, 0.125],
    [0.4, 1.1, -0.4, 0.5, 0.125],
  ])
    box(x, y, z, w, 0.125, d, p.sawnWood);
  box(1.6, -0.125, 0.75, 0.5, 0.25, 0.125, p.sawnWood);
};

// A weeping willow: a short trunk, a broad domed crown, and curtains of
// trailing shoots hanging almost to the ground round its edge.
export const willow: Model = box => {
  box(0, 3 * v, 0, v, 6 * v, v, p.wood);
  box(0.375, 5.5 * v, 0, 2 * v, v, v, p.wood);
  const tiers = [
    [11, 6],
    [13, 7],
    [13, 8],
    [11, 9],
    [9, 10],
    [5, 11],
  ];
  for (const [width, y] of tiers) {
    const color = y >= 10 ? p.green.willowTip : p.green.willow;
    box(0, (y + 0.5) * v, 0, width * v, v, (width - 4) * v, color);
    box(0, (y + 0.5) * v, 0, (width - 2) * v, v, (width - 2) * v, color);
    box(0, (y + 0.5) * v, 0, (width - 4) * v, v, width * v, color);
  }
  // Hanging strands on every other voxel round the rim, of varied length.
  const rim = 6;
  for (let i = -rim; i <= rim; i++)
    for (const [x, z] of [
      [i, rim],
      [i, -rim],
      [rim, i],
      [-rim, i],
    ]) {
      if ((i + rim) % 2 || Math.abs(x) + Math.abs(z) > 10) continue;
      const length = 3 + ((i * 7 + x * 3 + z) & 3);
      box(x * v, (6 - length / 2) * v, z * v, v, length * v, v, p.green.willow);
    }
};

// A fallen tree lying along +x with its torn-up root plate, and the stump of
// a felled one beside it.
export const fallenTree: Model = box => {
  box(0.25, 0.25, 0, 4.5, 0.5, 0.5, p.wood);
  box(-2.125, 0.6, 0, 0.25, 1.5, 1.5, p.ground.soil);
  box(-2.0, 0.6, 0, 0.25, 1, 1.75, p.ground.soil);
  box(-1.875, 0.6, 0, 0.25, 0.5, 1, p.wood);
  for (const [x, z, w] of [
    [1, 0.5, 0.75],
    [2, -0.5, 0.5],
    [0, -0.5, 0.5],
  ])
    box(x, 0.375, z, 0.25, 0.25, w, p.autumn.deadwood);
  box(2.625, 0.25, 0, 0.25, 0.5, 0.5, p.sawnWood);
  box(1, 0.25, 1.5, 0.75, 0.5, 0.75, p.wood);
  box(1, 0.5625, 1.5, 0.5, 0.125, 0.5, p.sawnWood);
};

// A grey heron standing in the shallows, facing +x, half as large again as
// life so its dagger bill and dark crest read, on eighth-metre cells.
export const heron: Model = box => {
  const cell = lattice(box, 1 / 16);
  for (const z of [-1, 0.5]) cell(-0.5, 0, z, 0.5, 6, z + 0.5, p.wader.dark);
  cell(-4, 6, -1.5, 3, 9, 1.5, p.wader.grey);
  cell(-5, 7, -1, -4, 8.5, 1, p.wader.dark);
  cell(-3, 8.5, -1.5, 2, 9.5, 1.5, p.wader.dark);
  cell(2, 9, -0.75, 3.5, 12, 0.75, p.wader.white);
  cell(3, 12, -0.75, 4.5, 14, 0.75, p.wader.white);
  cell(3, 14, -1, 6, 16, 1, p.wader.white);
  cell(2, 15, -0.5, 4, 16, 0.5, p.wader.dark);
  cell(6, 14.5, -0.5, 10, 15.5, 0.5, p.wader.yellow);
};

// A mute swan afloat, facing +x, its neck held in an upright curve and its
// wings raised a little over its back.
export const swan: Model = box => {
  const cell = lattice(box, 1 / 16);
  cell(-6, -1, -2.5, 4, 3, 2.5, p.wader.white);
  cell(-7, 2, -2, -3, 4, 2, p.wader.white);
  cell(-8, 3, -1, -6, 5, 1, p.wader.white);
  cell(3, 3, -1, 5, 9, 1, p.wader.white);
  cell(4, 9, -1, 7, 11, 1, p.wader.white);
  cell(7, 9, -0.5, 9, 10, 0.5, p.wader.bill);
  cell(6.5, 10, -0.5, 7.5, 11, 0.5, p.wader.dark);
};

// A washing line between two posts with sheets drying in the wind, which
// carries them toward -x.
export const washingLine: Model = box => {
  for (const x of [-1.125, 1.125]) box(x, 0.4375, 0, 0.125, 0.875, 0.125, p.wood);
  box(0, 0.84375, 0, 2.25, 0.03125, 0.03125, p.cloth.canvas);
  for (const [x, w, h, color] of [
    [-0.625, 0.5, 0.5, p.cloth.linen],
    [0, 0.5, 0.375, p.cloth.dyed],
    [0.625, 0.5, 0.5, p.cloth.linen],
  ])
    box(x - 0.0625, 0.8125 - h / 2, 0.03125, w, h, 0.0625, color);
};

// A scarecrow in an old coat and hat, its arms out on a crossbar, about two
// metres tall.
export const scarecrow: Model = box => {
  const cell = lattice(box, 1 / 16);
  cell(-0.5, 0, -0.5, 0.5, 9, 0.5, p.wood);
  cell(-1.5, 8, -6, 1.5, 9.5, 6, p.cloth.coat);
  cell(-1.5, 4, -2, 1.5, 10, 2, p.cloth.coat);
  for (const z of [-6.5, 5.5]) cell(-0.5, 8, z, 0.5, 9, z + 1, p.harvest.straw);
  cell(-0.5, 3, -1.5, 0.5, 4, 1.5, p.harvest.straw);
  cell(-1.5, 10, -1.5, 1.5, 13, 1.5, p.harvest.straw);
  cell(-2.5, 13, -2.5, 2.5, 13.5, 2.5, p.animal.hide);
  cell(-1.5, 13.5, -1.5, 1.5, 15, 1.5, p.animal.hide);
};

// A pumpkin a little larger than life on sixteenth-metre cells. A lantern
// has a carved face lit from within, drawn to `glow`.
export function pumpkin(box: Box, x: number, h: number, z: number, glow?: Box, size = 1) {
  const cell = lattice(box, 1 / 32);
  const ox = x * 32,
    oy = h * 32,
    oz = z * 32;
  const r = 5 * size;
  cell(ox - r, oy, oz - r + 1, ox + r, oy + 7 * size, oz + r - 1, p.harvest.pumpkin);
  cell(ox - r + 1, oy, oz - r, ox + r - 1, oy + 7 * size, oz + r, p.harvest.pumpkin);
  cell(ox - 0.5, oy + 7 * size, oz - 0.5, ox + 0.5, oy + 9 * size, oz + 0.5, p.green.leaf);
  if (!glow) return;
  const lit = lattice(glow, 1 / 32);
  lit(ox - 3, oy + 4, oz + r, ox - 1, oy + 5.5, oz + r + 0.25, p.christmas.lights[0]);
  lit(ox + 1, oy + 4, oz + r, ox + 3, oy + 5.5, oz + r + 0.25, p.christmas.lights[0]);
  lit(ox - 3, oy + 1.5, oz + r, ox + 3, oy + 2.5, oz + r + 0.25, p.christmas.lights[3]);
}
export const pumpkins: Model = box => {
  pumpkin(box, 0, 0, 0.1, box, 1.2);
  pumpkin(box, -0.45, 0, -0.2);
  pumpkin(box, 0.4, 0, -0.25, undefined, 0.8);
};

// A round haystack under a weathered thatch cap, and a row of stooks of
// sheaves left to dry in the field beside it.
export function haystack(box: Box) {
  const tiers = [
    [7, 0, p.harvest.straw],
    [7, 1, p.harvest.straw],
    [7, 2, p.harvest.straw],
    [7, 3, p.harvest.straw],
    [5, 4, p.harvest.thatch],
    [3, 5, p.harvest.thatch],
    [1, 6, p.harvest.thatch],
  ] as const;
  for (const [width, y, color] of tiers) {
    box(0, (y + 0.5) * v, 0, width * v, v, Math.max(1, width - 2) * v, color);
    box(0, (y + 0.5) * v, 0, Math.max(1, width - 2) * v, v, width * v, color);
  }
}
export function stook(box: Box, x: number, h: number, z: number) {
  const cell = lattice(box, 1 / 16);
  const ox = x * 16,
    oy = h * 16,
    oz = z * 16;
  cell(ox - 2, oy, oz - 1.5, ox + 2, oy + 5, oz + 1.5, p.harvest.straw);
  cell(ox - 1, oy + 5, oz - 1, ox + 1, oy + 7, oz + 1, p.harvest.thatch);
}
export const harvestField: Model = box => {
  haystack(box);
  for (const [x, z] of [
    [1.75, -1],
    [1.75, 0.25],
    [1.75, 1.5],
    [3, -0.375],
    [3, 0.875],
  ])
    stook(box, x, 0, z);
};

export const sketchBuildings = [
  { name: "Tower windmill", draw: windmill },
  { name: "Chapel with bell-cote", draw: chapel },
  { name: "Stone arch bridge", draw: (box: Box) => stoneArch(box) },
  { name: "Stepping stones", draw: fordStones },
];
export const sketchNature = [
  { name: "Lily pads and flag iris", draw: pondMargin },
  { name: "Beaver lodge", draw: beaverLodge },
  { name: "Weeping willow", draw: willow },
  { name: "Fallen tree and stump", draw: fallenTree },
];
export const sketchLife = [
  { name: "Grey heron", draw: heron },
  { name: "Mute swan", draw: swan },
  { name: "Washing line", draw: washingLine },
  { name: "Scarecrow", draw: scarecrow },
  { name: "Pumpkin lanterns", draw: pumpkins },
  { name: "Haystack and stooks", draw: harvestField },
];
