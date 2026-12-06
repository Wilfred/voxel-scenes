import * as THREE from "three";
import { masonryCourses } from "./building";
import { buildCottage, cottageDoor } from "./cottage";
import { addBird } from "./ducks";
import type { GenerateOptions } from "./landscape";
import { buildOutbuilding } from "./outbuildings";
import { grassShade, palette as p, snowShade } from "./palette";
import { cellNoise } from "./random";
import { findSite, terraceCost } from "./sites";
import {
  beaverLodge,
  chapel,
  fallenTree,
  haystack,
  heron,
  irisClump,
  lilyPads,
  pumpkin,
  scarecrow,
  steppingStones,
  stoneArch,
  stook,
  swan,
  washingLine,
  willow,
  windmill,
} from "./sketches";
import { buildSketch, type Sketch, type World } from "./sketch-world";
import { sheep, appleTree } from "./village";
import { at, lattice, turned, type Box } from "./voxels";

const half = (h: number) => Math.round(2 * h) / 2;
const smooth = THREE.MathUtils.smoothstep;

// A cottage on the flattest ground in a search rectangle, its footprint
// levelled to the doorstep. Returns the chimney, the door cell and the floor.
function cottageIn(
  world: World,
  [left, right, back, front]: [number, number, number, number],
  prefer: (x: number, z: number) => number = () => 0,
  turn = 0,
) {
  const site = findSite(left, right, back, front, 1, (x, z) => {
    for (let dz = -2; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        const h = world.natural(x + dx, z + dz);
        if (Number.isNaN(h) || h < 0.5) return Infinity;
      }
    return terraceCost(world.natural, x, z, 1) + prefer(x, z);
  })!;
  const doorX = Math.round(site.x + cottageDoor(world.designs.cottage));
  const floor = world.natural(doorX, site.z + 2);
  world.level(site.x, site.z, 2, 1, floor);
  const chimney = buildCottage(at(world.box, site.x, floor, site.z, turn), world.designs.cottage).add(
    new THREE.Vector3(site.x, floor, site.z),
  );
  world.clear.circle(site, 3.5);
  return { site, chimney, door: [doorX, site.z + 2] as [number, number], floor };
}

// The nearest cell to a point whose ground suits a test, searching outward.
function nearestCell(world: World, x: number, z: number, test: (x: number, z: number, h: number) => boolean) {
  for (let r = 0; r < 30; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = Math.round(x + dx),
          cz = Math.round(z + dz);
        const h = world.elevation(cx, cz);
        if (!Number.isNaN(h) && world.inside(cx, cz, 2) && test(cx, cz, h)) return { x: cx, z: cz, h };
      }
  return undefined;
}

// A walker in a coat with a rucksack, facing +x, on eighth-metre cells.
function walker(box: Box, coat: number) {
  const cell = lattice(box, 1 / 16);
  for (const z of [-1, 0.25]) cell(-0.5, 0, z, 0.5, 6, z + 0.75, p.animal.hide);
  cell(-1, 6, -1.25, 1, 11, 1.25, coat);
  cell(-2, 7, -1, -1, 10.5, 1, p.cloth.canvas);
  cell(-0.75, 11, -0.75, 0.75, 13, 0.75, p.walker.skin);
  cell(-0.75, 12.5, -0.75, 0.75, 13.25, 0.75, p.animal.hide);
}

// A cairn of stacked stones a little taller than a walker.
function cairn(box: Box) {
  box(0, 0.125, 0, 0.75, 0.25, 0.75, p.ground.stone);
  box(0, 0.375, 0, 0.5, 0.25, 0.5, p.wader.grey);
  box(0, 0.625, 0, 0.5, 0.25, 0.375, p.ground.stone);
  box(0, 0.875, 0, 0.25, 0.25, 0.25, p.wader.grey);
}

// A round timber hut under a conical thatch, about five metres across.
function roundHut(box: Box) {
  const v = 0.25;
  box(0, 0.5, 0, 9 * v, 4 * v, 7 * v, p.wood);
  box(0, 0.5, 0, 7 * v, 4 * v, 9 * v, p.wood);
  box(0, 0.375, 1.125, 2 * v, 3 * v, v / 2, p.animal.hide);
  for (const [w, y] of [
    [11, 4],
    [9, 5],
    [7, 6],
    [5, 7],
    [3, 8],
    [1, 9],
  ]) {
    box(0, (y + 0.5) * v, 0, w * v, v, Math.max(1, w - 2) * v, p.harvest.thatch);
    box(0, (y + 0.5) * v, 0, Math.max(1, w - 2) * v, v, w * v, p.harvest.thatch);
  }
}

// An open-ended timber boathouse with its gable to the water at +z.
function boathouse(box: Box) {
  const course = masonryCourses(box);
  course(-4, -2, -6, 8, 2, 8, p.ground.stone);
  for (const x of [-4, 3]) course(x, 0, -6, 1, 5, 10, p.wood);
  course(-4, 0, -6, 8, 5, 1, p.wood);
  for (let i = 0; i < 4; i++) course(-5 + i, 5 + i, -7, 10 - 2 * i, 1, 12, p.cottage.tile);
  course(-3, -1, 2, 6, 0.5, 4, p.wood);
}

// A narrowboat about twelve metres long, facing +z, with a cabin along most
// of its length and a tiller at the stern.
function narrowboat(box: Box) {
  box(0, 0.125, 0, 0.875, 0.5, 6, p.animal.hide);
  box(0, 0.25, 0, 0.9, 0.125, 6, p.christmas.red);
  box(0, 0.5, -0.5, 0.75, 0.5, 4, p.cloth.dyed);
  box(0, 0.78, -0.5, 0.8, 0.0625, 4.1, p.animal.hide);
  for (const z of [-2, -1, 0, 1]) box(0.38, 0.5, z, 0.0625, 0.18, 0.375, p.cottage.glass);
  box(0, 0.55, -2.875, 0.0625, 0.125, 0.5, p.wood);
}

// A white lighthouse about fourteen metres tall, its lantern lit at dusk.
function lighthouse(box: Box, glow: Box) {
  const course = masonryCourses(box);
  course(-4, -4, -4, 8, 4, 8, p.ground.stone);
  for (let y = 0; y < 24; y += 2) {
    const r = y < 8 ? 3 : y < 16 ? 2.5 : 2;
    const color = y >= 10 && y < 14 ? p.christmas.red : p.cottage.plaster;
    course(-r, y, -r + 1, 2 * r, 2, 2 * r - 2, color);
    course(-r + 1, y, -r, 2 * r - 2, 2, 2 * r, color);
  }
  course(-1, 0, 2.5, 2, 4, 0.5, p.wood);
  course(-3, 24, -3, 6, 0.5, 6, p.animal.hide);
  course(-1.5, 24.5, -1.5, 3, 3, 3, p.cottage.glass);
  masonryCourses(glow)(-1, 25, -1, 2, 2, 2, p.christmas.lights[2]);
  course(-2, 27.5, -2, 4, 1, 4, p.animal.hide);
  course(-1, 28.5, -1, 2, 1, 2, p.animal.hide);
}

// A ruined square keep with broken wall tops, windows and a fallen corner.
function ruinedKeep(box: Box, seed: number) {
  const course = masonryCourses(box);
  const size = 12;
  course(-7, -4, -7, 14, 4, 14, p.ground.stone);
  for (let i = 0; i < size; i++)
    for (const [x, z] of [
      [i - 6, -6],
      [i - 6, 5],
      [-6, i - 6],
      [5, i - 6],
    ]) {
      const broken = 12 + Math.floor(12 * cellNoise(x, z, 1, seed)) - (x > 2 && z > 2 ? 10 : 0);
      const top = Math.max(2, broken - Math.abs(i - 6));
      course(x, 0, z, 1, top, 1, (x + z + 13) % 5 ? p.ground.stone : p.wader.grey);
    }
  // Slit windows on the two faces the camera sees.
  for (const y of [6, 12]) {
    course(-1, y, 5.25, 1, 3, 1, p.wader.dark);
    course(5.25, y, -2, 1, 3, 1, p.wader.dark);
  }
  course(-1.5, 0, 5.25, 2, 4, 1, p.wader.dark);
  // Fallen blocks at the broken corner.
  for (const [x, z] of [
    [7, 4],
    [8, 6],
    [6, 8],
  ])
    course(x, 0, z, 2, 1.5, 2, p.ground.stone);
}

// A flat-roofed adobe house with timber roof beams projecting at the top
// of the walls.
function adobe(box: Box) {
  const course = masonryCourses(box);
  course(-6, -3, -4, 12, 3, 8, p.desert.sandstone);
  course(-5, 0, -3.5, 10, 6, 7, p.desert.crust);
  course(-5.5, 6, -4, 11, 1, 8, p.desert.crust);
  course(-1, 0, 3.5, 2, 4, 0.5, p.wood);
  course(2, 2, 3.5, 2, 2, 0.5, p.cottage.glass);
  for (let x = -4; x <= 4; x += 2) course(x, 5, 3.5, 0.5, 0.5, 1.5, p.wood);
  course(-5, 6, -4, 4, 2, 3, p.desert.crust);
  course(-4, 8, -3, 1, 1, 1, p.desert.sandstone);
}

// A plank bridge hung on ropes between two points, sagging in the middle.
function ropeBridge(box: Box, a: THREE.Vector3, b: THREE.Vector3) {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const heading = Math.atan2(-(b.z - a.z), b.x - a.x);
  const steps = Math.round(length / 0.25);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = THREE.MathUtils.lerp(a.y, b.y, t) - 1.2 * 4 * t * (1 - t);
    const span = turned(box, a.x + (b.x - a.x) * t, y, a.z + (b.z - a.z) * t, heading);
    span(0, 0, 0, 0.1875, 0.0625, 0.75, p.sawnWood);
    for (const side of [-0.375, 0.375]) span(0, 0.5, side, 0.25, 0.03125, 0.03125, p.cloth.canvas);
  }
  for (const end of [a, b])
    for (const side of [-0.375, 0.375]) {
      const post = turned(box, end.x, end.y, end.z, heading);
      post(0, 0.3, side, 0.125, 0.6, 0.125, p.wood);
    }
}

// A chunky cloud of translucent blocks, wider than it is tall.
function cloudBank(air: Box, x: number, y: number, z: number, size: number, salt: number) {
  for (let i = 0; i < 6; i++) {
    const dx = (cellNoise(i, salt, 1, 3) - 0.5) * size * 1.6;
    const dz = (cellNoise(i, salt, 2, 3) - 0.5) * size;
    const w = size * (0.5 + 0.5 * cellNoise(i, salt, 3, 3));
    air(Math.round(x + dx), y + (i % 3) * 0.75, Math.round(z + dz), Math.round(w), 1, Math.round(w * 0.7), p.air.cloud);
  }
}

// --- Water-led ---

let lochCentre = (x: number) => x * 0;
export const lochside: Sketch = {
  modelHalf: [34, 22],
  terrain({ relief, random }) {
    const phase = random() * 6;
    const centre = (lochCentre = (x: number) => -3 + 4 * Math.sin(x / 26 + phase));
    const width = (x: number) => 7 + 2 * Math.sin(x / 13 + 2 * phase);
    return (x, z) => {
      const d = Math.abs(z - centre(x)) - width(x);
      if (Math.hypot(x - 8, z - centre(8)) < 2.2) return 0.5;
      if (d < 0) return Math.max(-3, half(d * 0.5 - 0.5));
      const side = z < centre(x) ? 1.5 : 0.55;
      return Math.max(0.5, half(0.5 + d * 0.35 * side + 6 * side * relief(x, z) * smooth(d, 1, 12)));
    };
  },
  surface: (x, z, h, slope) =>
    h < 0.5 ? p.ground.riverbed : h <= 1 && slope < 1 ? p.ground.stone : slope > 1.5 ? p.ground.stone : undefined,
  cover: (x, z, h, { relief }) => relief(x + 41, z - 67) + 0.4 * smooth(h, 2, 10) - 0.15,
  pineCover: 0.15,
  place(world) {
    const { box, natural, wildlife } = world;
    // The near shore faces the camera; the far ridges rise steeply.
    const loch = (x: number, z: number) => natural(x, z) < 0;
    const shoreZ = (x: number) => {
      let z = 0;
      while (loch(x, z) || natural(x, z) >= 2.5) z++;
      return z;
    };
    const home = cottageIn(world, [-18, -4, 6, 18], (x, z) => Math.abs(z - shoreZ(x) - 5) * 2);
    // The crannog: a round hut on a timber platform out in the loch, reached
    // by a line of stepping stones from the near shore.
    const crannog = { x: 8, z: Math.round(lochCentre(8)) };
    const cz = crannog.z;
    roundHut(at(box, 8, 0.5, cz));
    world.clear.circle(crannog, 3);
    const stones: [number, number][] = [];
    let z = cz + 2.5;
    while (loch(8, Math.round(z)) || z < cz + 3) {
      stones.push([8 + 0.25 * Math.sin(z * 2), z]);
      z += 0.75;
    }
    steppingStones(box, stones);
    // The boathouse stands on the shore with its open end over the water.
    const landing = nearestCell(
      world,
      home.site.x + 6,
      home.site.z - 5,
      (x, z, h) => h >= 0.5 && h <= 1 && loch(x, z - 2),
    );
    if (landing) {
      world.level(landing.x, landing.z + 1, 1, 1, landing.h);
      boathouse(at(box, landing.x, landing.h, landing.z + 0.5, 2));
      world.clear.circle(landing, 3);
      world.trail.tryRoute([home.door, [landing.x, landing.z + 2]]);
    }
    world.trail.tryRoute([home.door, [-Math.min(world.radiusX - 1, 40), home.door[1] + 6]]);
    // Herons fish the shallows, swans keep to open water, and a beaver lodge
    // sits by the far bank.
    for (let i = 0; i < 2; i++) {
      const s = nearestCell(
        world,
        -20 + 40 * wildlife(),
        shoreZ(0) - 3,
        (x, z, h) => h === -0.5 && natural(x, z + 1) >= 0.5,
      );
      if (s) heron(turned(box, s.x, -0.25, s.z, wildlife() * 6));
    }
    const open = nearestCell(world, -2, shoreZ(-2) - 5, (x, z, h) => h <= -2);
    if (open)
      for (const [dx, heading] of [
        [0, 0.3],
        [1.75, 0.1],
      ])
        swan(turned(box, open.x + dx, 0, open.z + dx / 2, heading));
    const lodge = nearestCell(world, -14, -10, (x, z, h) => h === -0.5 && natural(x, z - 1) >= 0.5);
    if (lodge) beaverLodge(at(box, lodge.x, -0.4, lodge.z));
    // Morning mist lies in drifts over the far half of the loch.
    for (let zz = -world.radiusZ; zz <= world.radiusZ; zz++)
      for (let xx = -world.radiusX; xx <= world.radiusX; xx++) {
        if (!loch(xx, zz) || zz > 0 || !world.inside(xx, zz, 0)) continue;
        const drift = world.relief(xx / 1.5 + 70, zz * 2.5) + 0.3 * cellNoise(xx, zz, 1, 7);
        if (drift > 0.3) world.air(xx, 0.375, zz, 1, 0.25, 1, p.air.mist);
        if (drift > 0.5) world.air(xx, 0.75, zz, 1, 0.25, 1, p.air.mist);
      }
    return { focus: new THREE.Vector3(home.site.x, home.floor, home.site.z), chimney: home.chimney };
  },
};

export const canal: Sketch = {
  modelHalf: [26, 24],
  terrain({ relief }) {
    const pound = (z: number) => Math.max(0, Math.min(5, Math.ceil((14 - z) / 7)));
    return (x, z) => {
      const L = pound(z);
      const d = Math.abs(x - 2);
      if (z > 15 && z < 19) return -1;
      if (d <= 1 && z <= 15) return L - 1;
      const slope = 0.5 + Math.max(0, 14 - z) / 7 + 2.5 * relief(x, z) * smooth(Math.abs(x - 2), 4, 16);
      return d <= 5 && z <= 15 ? L + 0.5 : Math.max(0.5, half(slope));
    };
  },
  dry: () => true,
  surface: (x, z, h, slope) =>
    h < 0.5 && Math.abs(x - 2) > 1 ? p.ground.riverbed : slope > 1.5 ? p.ground.stone : undefined,
  cover: (x, z, h, { relief }) => (Math.abs(x - 2) < 7 ? -1 : relief(x + 41, z - 67) - 0.05),
  place(world) {
    const { box } = world;
    // Pounds step up a terrain unit at each lock, every seven cells.
    for (let z = -world.radiusZ; z <= 15; z++) {
      const L = Math.max(0, Math.min(5, Math.ceil((14 - z) / 7)));
      for (let x = 1; x <= 3; x++) if (L > 0) world.pool(x, z, L);
      world.paint(5, z, p.ground.path);
    }
    // Each lock chamber narrows to one cell between stone walls, with a pair
    // of timber gates and balance beams at each end.
    for (let k = 0; k < 5; k++) {
      const zk = 14 - 7 * k;
      const L = k;
      for (const dz of [0, -1]) {
        for (const x of [1, 3]) world.level(x, zk + dz, 0, 0, L + 1.5);
        world.level(2, zk + dz, 0, 0, L - 1);
      }
      for (const z of [zk + 0.5, zk - 1.5]) {
        box(2, L + 0.75, z, 1, 1.5, 0.125, p.wood);
        box(3.75, L + 1.75, z, 1.5, 0.125, 0.125, p.wood);
      }
    }
    const house = cottageIn(world, [7, 14, -16, -4], (x, z) => Math.abs(z + 8) + Math.abs(x - 9));
    washingLine(at(world.box, house.site.x + 4.5, house.floor, house.site.z + 1, true));
    world.clear.circle({ x: house.site.x + 4.5, z: house.site.z + 1 }, 2);
    world.trail.tryRoute([house.door, [5, house.door[1]]]);
    narrowboat(at(box, 1.6, 2, -9 + 0.5));
    narrowboat(turned(box, 4, 0, 17.5, Math.PI / 2));
    return { focus: new THREE.Vector3(2, 2, -6), chimney: house.chimney };
  },
};

// --- Upland ---

export const mountainPass: Sketch = {
  modelHalf: [34, 28],
  terrain({ relief, random }) {
    const peaks = [
      [-22 - 4 * random(), -18, 21],
      [21 + 4 * random(), -22, 23],
    ];
    return (x, z) => {
      const ridge = Math.max(...peaks.map(([px, pz, H]) => H - 0.6 * Math.hypot(x - px, (z - pz) * 1.1)));
      const valley = 1 + 1.5 * relief(x, z) + Math.max(0, -z) * 0.12;
      return Math.max(0.5, half(Math.max(valley, ridge + 2.5 * relief(x * 1.4, z * 1.4))));
    };
  },
  dry: () => true,
  surface: (x, z, h, slope, { relief }) =>
    h > 15 + 2 * relief(x + 3, z)
      ? snowShade(h / 24)
      : slope > 1.5 || (h > 9 && relief(x * 2, z * 2) > 0.1)
        ? p.ground.stone
        : grassShade(0.6 - h / 30 + 0.3 * relief(x, z)),
  cover: (x, z, h, { relief }) => (h > 6 ? -1 : relief(x + 41, z - 67) + 0.1),
  pineCover: -1,
  place(world) {
    const { box, natural } = world;
    // The saddle is the lowest point of the crest between the peaks.
    const crest = (x: number) => {
      let best = -28;
      for (let z = -28; z <= -6; z++) if (natural(x, z) > natural(x, best)) best = z;
      return best;
    };
    const col = findSite(-8, 8, 0, 0, 1, x => natural(x, crest(x)) + Math.abs(x) * 0.05)!;
    const saddle = findSite(col.x - 2, col.x + 2, crest(col.x), crest(col.x) + 3, 1, (x, z) =>
      terraceCost(natural, x, z, 1),
    )!;
    const floor = natural(saddle.x, saddle.z + 2);
    world.level(saddle.x, saddle.z, 2, 1, floor);
    buildOutbuilding(at(box, saddle.x, floor, saddle.z), "store");
    world.clear.circle(saddle, 3);
    // The trail zigzags up from the valley to the refuge.
    const bottom = Math.min(world.radiusZ - 1, 26);
    const legs: [number, number][] = [
      [6, bottom],
      [-6, Math.round((bottom + saddle.z) / 2 + 6)],
      [6, Math.round((bottom + saddle.z) / 2 - 2)],
      [saddle.x - 3, saddle.z + 6],
      [saddle.x, saddle.z + 2],
    ];
    if (!world.trail.tryRoute(legs)) world.trail.tryRoute([legs[0], legs[4]]);
    // Cairns mark each turn, and two walkers climb the last leg.
    for (const [x, z] of legs.slice(1, 4)) {
      const c = nearestCell(world, x + 1.5, z, (cx, cz) => !world.trail.has(cx, cz));
      if (c) cairn(at(box, c.x, c.h, c.z));
    }
    const route = world.trail.routes[0] ?? [];
    for (const [i, coat] of [
      [0.82, p.christmas.red],
      [0.86, p.cloth.dyed],
    ] as const) {
      const step = route[Math.floor(i * route.length)];
      const next = route[Math.min(route.length - 1, Math.floor(i * route.length) + 2)];
      if (step && next)
        walker(turned(box, step.x, step.y, step.z, Math.atan2(-(next.z - step.z), next.x - step.x)), coat);
    }
    return { focus: new THREE.Vector3(saddle.x, floor, saddle.z) };
  },
};

export const terraces: Sketch = {
  modelHalf: [30, 24],
  terrain({ relief }) {
    return (x, z) => {
      const d = Math.hypot(x / 1.3, z + 10);
      const hill = 13 * Math.exp(-((d / 20) ** 2)) + 1.5 * relief(x, z);
      if (hill < 2) return Math.max(0.5, half(0.5 + 0.8 * relief(x / 2, z / 2)));
      return Math.floor(hill / 1.5) * 1.5;
    };
  },
  surface: (x, z, h, slope) => {
    if (slope >= 1) return p.ground.stone;
    if (h >= 1.5 && h < 12) return z % 2 ? p.ground.soil : grassShade(0.7);
    // A harvested field at the foot of the hill.
    if (h < 1.5 && x > 6 && x < 20 && z > 8 && z < 18) return p.harvest.straw;
    return undefined;
  },
  cover: (x, z, h, { relief }) => (h >= 1.5 || (x > 4 && z > 6) ? -1 : relief(x + 41, z - 67) - 0.1),
  place(world) {
    const { box, natural, elevation } = world;
    // Vines grow in rows along the terraces, clear of each retaining wall.
    for (let z = -world.radiusZ + 1; z < world.radiusZ; z++)
      for (let x = -world.radiusX + 1; x < world.radiusX; x++) {
        const h = natural(x, z);
        if (h < 1.5 || h >= 12 || z % 2 === 0) continue;
        if ([-1, 1].some(d => natural(x + d, z) !== h || natural(x, z + d) !== h)) continue;
        box(x, h + 0.25, z, 0.125, 0.5, 0.125, p.wood);
        box(x, h + 0.75, z, 1, 0.5, 0.5, p.green.leaf);
      }
    // The windmill stands on the crown of the hill.
    const top = findSite(-6, 6, -16, -4, 1, (x, z) => -natural(x, z) + terraceCost(natural, x, z, 1));
    if (top) {
      const h = natural(top.x, top.z);
      world.level(top.x, top.z, 1, 1, h);
      windmill(at(box, top.x, h, top.z));
    }
    const farm = cottageIn(world, [-16, 2, 8, 18], (x, z) => Math.abs(x + 6) + Math.abs(z - 12));
    haystack(at(box, 15, elevation(15, 10), 10));
    for (let x = 9; x <= 18; x += 2)
      for (let z = 13; z <= 17; z += 2) stook(box, x + (z % 4 ? 0.5 : 0), elevation(x, z), z);
    scarecrow(at(box, 12, elevation(12, 11), 11, 1));
    world.trail.tryRoute([farm.door, [8, 12]]);
    return { focus: new THREE.Vector3(farm.site.x, farm.floor, farm.site.z), chimney: farm.chimney };
  },
};

// --- Floating islands ---

type Isle = { x: number; z: number; r: number; h: number };
function floating(isles: (random: () => number) => Isle[]): Pick<Sketch, "terrain" | "underside"> & {
  shape: (x: number, z: number) => { isle: Isle; d: number } | undefined;
} {
  let list: Isle[] = [];
  let relief: (x: number, z: number) => number = () => 0;
  const shape = (x: number, z: number) => {
    for (const isle of list) {
      const d = Math.hypot(x - isle.x, z - isle.z) / isle.r + 0.3 * relief(x * 1.5, z * 1.5);
      if (d < 1) return { isle, d };
    }
    return undefined;
  };
  return {
    shape,
    terrain(world) {
      list = isles(world.random);
      relief = world.relief;
      return (x, z) => {
        const s = shape(x, z);
        if (!s) return NaN;
        return half(s.isle.h + 2.5 * Math.sqrt(1 - s.d) + 1.5 * relief(x + 9, z - 4));
      };
    },
    underside(x, z, h) {
      const s = shape(x, z)!;
      const depth = 1.5 + s.isle.r * 0.9 * Math.sqrt(1 - s.d) + 1.5 * relief(x * 2, z * 2);
      return Math.round(h - depth);
    },
  };
}

const chain = floating(random => [
  { x: 0, z: 2, r: 13, h: 4 },
  { x: -25, z: -8 + 4 * random(), r: 8, h: 8 },
  { x: 22, z: -12 + 4 * random(), r: 9, h: 1 },
  { x: -4, z: -28, r: 7, h: 12 },
]);
export const floatingChain: Sketch = {
  modelHalf: [38, 36],
  terrain: chain.terrain,
  underside: chain.underside,
  dry: (x, z) => chain.shape(x, z) !== undefined,
  cover: (x, z, h, { relief }) => relief(x + 41, z - 67) + 0.15,
  place(world) {
    const { box, elevation, air } = world;
    const home = cottageIn(world, [-6, 6, -4, 6], (x, z) => Math.hypot(x, z - 2));
    const ends: [number, number, number, number][] = [
      [0, 2, -25, -8],
      [0, 2, 22, -12],
      [-25, -8, -4, -28],
    ];
    for (const [ax, az, bx, bz] of ends) {
      const edge = (fx: number, fz: number, tx: number, tz: number) => {
        const len = Math.hypot(tx - fx, tz - fz);
        let last = { x: fx, z: fz };
        for (let t = 0; t < len; t++) {
          const x = Math.round(fx + ((tx - fx) * t) / len),
            z = Math.round(fz + ((tz - fz) * t) / len);
          if (Number.isNaN(elevation(x, z))) break;
          last = { x, z };
        }
        return new THREE.Vector3(last.x, elevation(last.x, last.z), last.z);
      };
      const a = edge(ax, az, bx, bz),
        b = edge(bx, bz, ax, az);
      ropeBridge(box, a, b);
      world.clear.circle(a, 2);
      world.clear.circle(b, 2);
    }
    for (let i = 0; i < 3; i++) {
      const s = nearestCell(world, -2 + 5 * i, 8, (x, z, h) => h >= 0 && !world.clear.covers(x, z));
      if (s) sheep(turned(box, s.x, s.h, s.z, i * 2));
    }
    // A stream spills off the main island's rim and falls away as spray.
    const lip = nearestCell(world, 12, 6, (x, z) => Number.isNaN(elevation(x + 1, z)));
    if (lip) {
      const top = elevation(lip.x, lip.z);
      for (let y = top; y > top - 16; y -= 0.5) {
        const spread = Math.floor((top - y) / 5);
        for (let s = -spread; s <= spread; s++)
          if (cellNoise(lip.x + s, y, 1, 3) > 0.3 + (top - y) / 30)
            air(lip.x + 1 + 0.5 * spread, y, lip.z + s * 0.5, 0.5, 0.5, 0.5, p.water.foam);
      }
    }
    // Banks of cloud drift below and between the islands.
    for (const [x, y, z, size, salt] of [
      [-10, -9, 10, 14, 1],
      [18, -12, 4, 12, 2],
      [-26, -4, -16, 10, 3],
      [6, -5, -20, 9, 4],
      [30, -2, -28, 10, 5],
    ])
      cloudBank(air, x, y, z, size, salt);
    return { focus: new THREE.Vector3(home.site.x, home.floor, home.site.z), chimney: home.chimney };
  },
};

const orchardIsle = floating(() => [{ x: 0, z: 0, r: 19, h: 3 }]);
export const floatingOrchard: Sketch = {
  modelHalf: [30, 26],
  terrain: orchardIsle.terrain,
  underside: orchardIsle.underside,
  dry: (x, z) => orchardIsle.shape(x, z) !== undefined,
  cover: (x, z, h, { relief }) => (z > -6 ? -1 : relief(x + 41, z - 67) + 0.2),
  place(world) {
    const { box, elevation, air, natural } = world;
    const home = cottageIn(world, [-10, 0, -2, 6], (x, z) => Math.hypot(x + 4, z - 2));
    // A pond in the island's hollow, edged with flag iris and lily pads.
    const pond = { x: 5, z: 6 };
    const surface = natural(pond.x, pond.z);
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -4; dx <= 4; dx++) {
        if ((dx / 4.5) ** 2 + (dz / 3.5) ** 2 > 1) continue;
        world.level(pond.x + dx, pond.z + dz, 0, 0, surface - 1);
        world.pool(pond.x + dx, pond.z + dz, surface - 0.5);
      }
    world.clear.circle(pond, 5.5);
    lilyPads(at(box, pond.x, surface - 0.5, pond.z), 0, 0);
    irisClump(box, pond.x - 4.5, surface, pond.z + 2);
    irisClump(box, pond.x + 4, surface, pond.z - 2.5);
    // The orchard: apple trees in rows across the near slope.
    for (let z = 4; z <= 14; z += 3)
      for (let x = -14; x <= -4; x += 3) {
        const h = elevation(x, z);
        if (Number.isNaN(h) || world.clear.covers(x, z) || Number.isNaN(elevation(x, z + 2))) continue;
        appleTree(at(box, x, h, z), false);
        world.clear.circle({ x, z }, 1.5);
      }
    const mill = findSite(4, 12, -10, -2, 1, (x, z) => terraceCost(natural, x, z, 1) - natural(x, z) * 0.5);
    if (mill) {
      const h = natural(mill.x, mill.z);
      world.level(mill.x, mill.z, 1, 1, h);
      windmill(at(box, mill.x, h, mill.z));
      world.clear.circle(mill, 3);
      world.trail.tryRoute([home.door, [mill.x, mill.z + 2]]);
    }
    // Roots trail beneath the rim and clouds drift below.
    for (let a = 0; a < 24; a++) {
      const angle = (a / 24) * Math.PI * 2;
      const x = Math.round(16 * Math.cos(angle)),
        z = Math.round(16 * Math.sin(angle));
      const h = elevation(x, z);
      if (Number.isNaN(h)) continue;
      const bottom = orchardIsle.underside!(x, z, h);
      box(x + 0.3, bottom - 1, z + 0.3, 0.25, 2, 0.25, p.wood);
    }
    for (const [x, y, z, size, salt] of [
      [-6, -12, 12, 16, 1],
      [14, -9, -6, 12, 2],
      [-18, -6, -10, 10, 3],
    ])
      cloudBank(air, x, y, z, size, salt);
    // Two small rocks float beside the island.
    for (const [x, y, z] of [
      [22, 6, 10],
      [-22, 9, 2],
    ]) {
      box(x, y, z, 2, 1, 2, p.ground.stone);
      box(x, y - 1, z, 1, 1, 1, p.ground.stone);
      box(x, y + 0.625, z, 2, 0.25, 2, grassShade(0.6));
    }
    return { focus: new THREE.Vector3(home.site.x, home.floor, home.site.z), chimney: home.chimney };
  },
};

// --- Settlements ---

export const headland: Sketch = {
  modelHalf: [34, 26],
  terrain({ relief }) {
    return (x, z) => {
      // A capsule of land reaching out toward the camera's right.
      const [ax, az, bx, bz] = [-30, -24, 14, 4];
      const t = THREE.MathUtils.clamp(
        ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2),
        0,
        1,
      );
      const d = Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
      const inland = Math.max(0, -z - 20);
      const edge = 8 + 3 * relief(x / 2, z / 2) + inland * 2 - d;
      if (edge < 0) return Math.max(-5, half(-1 + edge * 0.6));
      // A sandy cove on the lee shore, below cliffs elsewhere.
      const cove = Math.hypot(x + 4, z - 6) < 7;
      const cliff = cove ? 0.5 + edge * 0.6 : 3 + edge * 0.15;
      return half(Math.min(cliff, 3 + 2 * relief(x, z) * smooth(edge, 2, 8) + inland * 0.2 + edge * 0.1));
    };
  },
  surface: (x, z, h, slope) =>
    h < 0.5
      ? p.ground.sand
      : h <= 1.5 && Math.hypot(x + 4, z - 6) < 7
        ? p.ground.sand
        : slope > 1.5
          ? p.ground.stone
          : undefined,
  cover: (x, z, h, { relief }) => (z > -14 ? -1 : relief(x + 41, z - 67)),
  place(world) {
    const { box, glow, natural, wildlife } = world;
    // The lighthouse stands near the tip.
    const tip = findSite(4, 14, -6, 4, 1, (x, z) =>
      natural(x, z) < 2 ? Infinity : terraceCost(natural, x, z, 1) - x * 0.5 - z * 0.3,
    );
    const h = natural(tip!.x, tip!.z);
    world.level(tip!.x, tip!.z, 1, 1, h);
    lighthouse(at(box, tip!.x, h, tip!.z), at(glow, tip!.x, h, tip!.z));
    world.clear.circle(tip!, 3);
    const home = cottageIn(world, [-14, -2, -14, -4], (x, z) => Math.hypot(x - tip!.x + 12, z - tip!.z + 4));
    // A walled garden and a washing line beside the keeper's cottage.
    const gx = home.site.x - 5,
      gz = home.site.z + 1;
    for (let dx = -2; dx <= 2; dx++)
      for (let dz = -2; dz <= 2; dz++) {
        const wall = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        const cx = gx + dx,
          cz = gz + dz;
        const g = natural(cx, cz);
        if (wall && !(dz === 2 && dx === 0)) box(cx, g + 0.375, cz, 1, 0.75, 1, p.ground.stone);
        else if (!wall) world.paint(cx, cz, dz % 2 ? p.ground.soil : p.green.leaf);
      }
    world.clear.circle({ x: gx, z: gz }, 3);
    washingLine(at(box, home.site.x + 1, natural(home.site.x + 1, home.site.z + 4), home.site.z + 4));
    world.clear.circle({ x: home.site.x + 1, z: home.site.z + 4 }, 2);
    world.trail.tryRoute([home.door, [tip!.x, tip!.z + 2]]);
    world.trail.tryRoute([home.door, [-Math.min(world.radiusX - 1, 30), home.door[1] - 4]]);
    for (let i = 0; i < 4; i++) {
      const s = nearestCell(
        world,
        -16 + 14 * wildlife(),
        -2 + 6 * wildlife(),
        (x, z, g) => g >= 2 && !world.clear.covers(x, z) && !world.trail.near(x, z),
      );
      if (s) sheep(turned(box, s.x, s.h, s.z, wildlife() * 6));
    }
    for (const [x, z, alt] of [
      [8, 10, 7],
      [14, -2, 9],
      [2, 14, 6],
    ])
      addBird(box, x, z, wildlife() * 6, "flying gull", alt);
    return { focus: new THREE.Vector3(tip!.x, h, tip!.z), chimney: home.chimney };
  },
};

export const castle: Sketch = {
  modelHalf: [32, 24],
  terrain({ relief }) {
    const river = (x: number) => 7 + 5 * Math.sin(x / 14);
    return (x, z) => {
      const d = Math.abs(z - river(x));
      if (d < 1.8) return d < 1 ? -1 : -0.5;
      const crag = 9 * Math.exp(-((Math.hypot(x + 6, z + 4) / 9) ** 2));
      const far =
        z < river(x)
          ? 0.5 + crag + 3 * relief(x, z) * smooth(d, 2, 10) + Math.max(0, -z - 10) * 0.2
          : 0.5 + relief(x, z) * smooth(d, 3, 12) * 2;
      return Math.max(0.5, half(far));
    };
  },
  surface: (x, z, h, slope) => (h < 0.5 ? p.ground.riverbed : slope > 1 ? p.ground.stone : undefined),
  cover: (x, z, h, { relief }) => relief(x + 41, z - 67) + 0.1 * smooth(Math.abs(z), 10, 20) - 0.1,
  place(world) {
    const { box, natural, wildlife } = world;
    const river = (x: number) => 7 + 5 * Math.sin(x / 14);
    const top = findSite(-12, 0, -10, 2, 1, (x, z) => -natural(x, z) + terraceCost(natural, x, z, 1) * 0.5)!;
    const h = natural(top.x, top.z);
    world.level(top.x, top.z, 2, 2, h);
    ruinedKeep(at(box, top.x, h, top.z), world.seed);
    world.clear.circle(top, 4.5);
    // The stone bridge crosses where the river runs straightest.
    const bx = 16;
    const bz = Math.round(river(bx));
    const deck = 2;
    for (const dz of [-3, 3]) world.level(bx, bz + dz, 1, 1, deck);
    stoneArch(at(box, bx, 0, bz, true), 16, deck * 4, 6);
    world.clear.circle({ x: bx, z: bz }, 4);
    world.trail.tryRoute([
      [bx, bz - 4],
      [top.x + 2, top.z + 3],
    ]);
    // A chapel stands on the near bank, with a cottage beside it.
    const kirk = findSite(0, 12, 14, 20, 1, (x, z) =>
      natural(x, z) < 0.5 ? Infinity : terraceCost(natural, x, z, 1) * 2 + Math.abs(x - 6),
    )!;
    const kh = natural(kirk.x, kirk.z);
    world.level(kirk.x, kirk.z, 2, 1, kh);
    chapel(at(box, kirk.x, kh, kirk.z));
    world.clear.circle(kirk, 4);
    world.trail.tryRoute([
      [bx, bz + 4],
      [kirk.x + 3, kirk.z],
    ]);
    // Willows lean over the banks; swans and a heron keep to the river.
    for (let x = -26; x <= 26; x += 7) {
      const bank = Math.round(river(x) + (x % 2 ? 2.5 : -2.5));
      if (!world.clear.covers(x, bank) && world.inside(x, bank, 3)) {
        willow(at(box, x, natural(x, bank), bank));
        world.clear.circle({ x, z: bank }, 2.5);
      }
    }
    for (const x of [-4, -2.5]) swan(turned(box, x, 0, river(x), 0.3 + wildlife()));
    const s = nearestCell(world, 6, river(6) + 1, (x, z, g) => g === -0.5);
    if (s) heron(turned(box, s.x, -0.25, s.z, 2));
    return { focus: new THREE.Vector3(top.x, h, top.z) };
  },
};

// --- Climate and season ---

const autumnLeaves = [p.autumn.gold, p.autumn.amber, p.autumn.rust, p.green.leaf];
export const autumnWoods: Sketch = {
  modelHalf: [30, 22],
  terrain({ relief }) {
    const stream = (x: number) => 0.3 * x + 4 * Math.sin(x / 9) + 3;
    return (x, z) => {
      const d = Math.abs(z - stream(x));
      if (d < 1.2) return -1;
      return Math.max(0.5, half(0.5 + 6 * relief(x, z) * smooth(d, 1, 10) + d * 0.08));
    };
  },
  surface: (x, z, h, slope) => (h < 0.5 ? p.ground.riverbed : slope > 1.5 ? p.ground.stone : undefined),
  cover: (x, z, h, { relief }) => relief(x + 41, z - 67) + 0.25,
  pineCover: 0.6,
  tint(color, x, z) {
    if (color !== p.green.leaf && color !== p.green.leafTip) return color;
    const k = Math.floor(cellNoise(x, z, 1, 11) * autumnLeaves.length);
    return color === p.green.leafTip && autumnLeaves[k] !== p.green.leaf ? autumnLeaves[(k + 1) % 3] : autumnLeaves[k];
  },
  place(world) {
    const { box, glow, natural, elevation } = world;
    const stream = (x: number) => 0.3 * x + 4 * Math.sin(x / 9) + 3;
    const home = cottageIn(world, [-14, 2, -14, -2], (x, z) => Math.hypot(x + 4, z + 6) * 0.5);
    // Pumpkin lanterns on either side of the door.
    const [dx, dz] = home.door;
    for (const side of [-1.25, 1.25]) pumpkin(box, dx + side, home.floor, dz - 0.25, glow, side > 0 ? 1.2 : 1);
    pumpkin(box, dx + 1.75, home.floor, dz + 0.25, undefined, 0.8);
    // A small field with a haystack and scarecrow beside the cottage.
    const fx = home.site.x + 7,
      fz = home.site.z + 2;
    world.level(fx, fz, 3, 2, elevation(fx, fz));
    for (let x = -3; x <= 3; x++) for (let z = -2; z <= 2; z++) world.paint(fx + x, fz + z, p.harvest.straw);
    haystack(at(box, fx - 1.5, elevation(fx, fz), fz - 0.5));
    scarecrow(at(box, fx + 1.5, elevation(fx, fz), fz + 1));
    world.clear.add((x, z) => Math.abs(x - fx) <= 4 && Math.abs(z - fz) <= 3);
    // Stepping stones carry the path over the stream.
    const sx = Math.round(home.door[0] + 4);
    const sz = stream(sx);
    steppingStones(
      box,
      [-1.5, -0.75, 0, 0.75, 1.5].map(o => [sx + 0.2 * Math.sin(o * 3), Math.round(sz) + o] as [number, number]),
    );
    world.trail.tryRoute([home.door, [sx, Math.round(sz) - 2]]);
    world.trail.tryRoute([
      [sx, Math.round(sz) + 3],
      [sx + 4, Math.min(world.radiusZ - 1, 22)],
    ]);
    // A tree has come down in the woods beyond the cottage.
    const log = nearestCell(
      world,
      home.site.x - 8,
      home.site.z - 4,
      (x, z, h) => [-2, -1, 0, 1, 2].every(d => natural(x + d, z) === h) && !world.clear.covers(x, z),
    );
    if (log) {
      fallenTree(at(box, log.x, log.h, log.z));
      world.clear.circle(log, 3);
    }
    return { focus: new THREE.Vector3(home.site.x, home.floor, home.site.z), chimney: home.chimney };
  },
};

export const desert: Sketch = {
  modelHalf: [34, 24],
  terrain({ relief }) {
    return (x, z) => {
      if (Math.hypot((x - 4) / 1.4, z - 8) < 3.5) return -1;
      const basin = 1 - smooth(Math.hypot((x - 4) / 1.4, z - 8), 8, 18);
      const mesa = relief(x / 1.6 + 50, z / 1.6 - 20) + 0.4 * smooth(-z, -4, 24) - 0.5 * smooth(z, 2, 14) - 0.5 * basin;
      const bands = [0.12, 0.17, 0.22, 0.32].filter(t => mesa > t).length;
      return Math.max(0.5, half(0.5 + bands * 3 + 0.4 * relief(x, z)));
    };
  },
  surface: (x, z, h, slope) => {
    if (h < 0.5) return p.ground.riverbed;
    if (Math.hypot((x - 4) / 1.4, z - 8) < 7 && h < 2) return p.desert.oasis;
    if (h < 2) return p.ground.sand;
    if (slope <= 0.5) return p.desert.crust;
    return [p.desert.sandstone, p.desert.red, p.desert.deep, p.desert.red][Math.floor(h / 2) % 4];
  },
  cover: (x, z, h) => (h < 2 ? 1.2 - Math.hypot((x - 4) / 1.4, z - 8) / 6 : -1),
  species: () => "palm",
  place(world) {
    const { box, natural } = world;
    const house = findSite(-12, 0, 2, 14, 1, (x, z) =>
      natural(x, z) >= 2 || natural(x, z) < 0.5 ? Infinity : terraceCost(natural, x, z, 1) + Math.hypot(x + 4, z - 8),
    )!;
    const h = natural(house.x, house.z + 2);
    world.level(house.x, house.z, 2, 1, h);
    adobe(at(box, house.x, h, house.z));
    world.clear.circle(house, 3.5);
    world.trail.tryRoute([
      [house.x, house.z + 2],
      [Math.round(4 - 6.5), 9],
    ]);
    return { focus: new THREE.Vector3(house.x, h, house.z) };
  },
};

export type { Sketch } from "./sketch-world";
export const build = (sketch: Sketch) => (options: GenerateOptions) => buildSketch(sketch, options);
