import { Vector3 } from "three";
import { pitchedRoof, range, shifted, swapped, voxelBlocks, type Roof, type Row, type Walling } from "./building";
import { voxel } from "./scale";
import { palette } from "./palette";
import type { Cell } from "./cells";
import type { clearings } from "./clearings";
import { findSite, terraceCost, type Field, type Search } from "./sites";
import { facing, type Box } from "./voxels";

// A range of walls under one roof, in voxels, on a stone plinth that
// reaches down over a sloping site. Every house fits within 14 by 10 voxels,
// with its front door in the front face at z = 5, so a scene can level and
// approach any design alike.
type Wing = {
  x: [number, number];
  z: [number, number];
  walls: number;
  front: Row[];
  east?: Row[];
  roof: Roof;
  tiers: number;
  // Runs the ridge front to back, so the wing shows its gable to the front.
  gableFront?: boolean;
  // Meet the perpendicular gable on the right.
  joinRight?: boolean;
};
type House = {
  walling: Walling;
  covering: number;
  wings: Wing[];
  // Chimneys sit on the first wing’s ridge, located by their lower x and z.
  chimneys: [number, number][];
};

const { stone, slate, beige: plaster, white: limewash, terracotta: tile, tan: thatch } = palette;

// In designNames order.
const houses: House[] = [
  // Stone bothy: a small, low hut of rubble stone under slate, with a gable
  // chimney.
  {
    walling: { wall: stone },
    covering: slate,
    wings: [
      {
        x: [-5, 5],
        z: [-3, 5],
        walls: 5,
        front: [{ pattern: ".WW.DD.WW.", y: 1, broad: true }],
        east: [{ pattern: "..WW...", y: 1 }],
        roof: "gable",
        tiers: 5,
      },
    ],
    chimneys: [[-5, 0]],
  },
  // Orchard house: a tall, square house of two storeys in warm plaster
  // under a hipped tile roof.
  {
    walling: { wall: plaster, base: { height: 1, color: stone } },
    covering: tile,
    wings: [
      {
        x: [-6, 6],
        z: [-3, 5],
        walls: 10,
        front: [
          { pattern: ".WW..DD..WW.", y: 1, broad: true },
          { pattern: ".WW..WW..WW.", y: 6 },
        ],
        east: [
          { pattern: "..WW...", y: 1 },
          { pattern: "..WW...", y: 6 },
        ],
        roof: "hip",
        tiers: 5,
      },
    ],
    chimneys: [
      [-3, 0],
      [1, 0],
    ],
  },
  // Net mender’s house: tarred timber boarding on a stone sill under a
  // slate saltbox, its long back slope to the weather.
  {
    walling: { wall: palette.wood, base: { height: 1, color: stone }, door: { height: 4, color: palette.tan } },
    covering: slate,
    wings: [
      {
        x: [-6, 6],
        z: [-5, 5],
        walls: 5,
        front: [{ pattern: ".WW|WW..DD..", y: 2 }],
        east: [{ pattern: ".WW...WW.", y: 2 }],
        roof: "saltbox",
        tiers: 7,
      },
    ],
    chimneys: [[3, 0]],
  },
  // Crofter’s cottage: a long, low limewashed cottage under deep thatch,
  // with a chimney at each end of the ridge.
  {
    walling: { wall: limewash },
    covering: thatch,
    wings: [
      {
        x: [-7, 7],
        z: [-1, 5],
        walls: 5,
        front: [{ pattern: "..WW..DD..WW..", y: 1 }],
        east: [{ pattern: ".WW..", y: 1 }],
        roof: "hip",
        tiers: 4,
      },
    ],
    chimneys: [
      [-5, 1],
      [3, 1],
    ],
  },
  // Farmhouse: an L of stone and tile, with a gabled wing standing forward
  // of the main range and the door in its gable.
  {
    walling: { wall: stone },
    covering: tile,
    wings: [
      {
        x: [-7, 1],
        z: [-5, 1],
        walls: 7,
        front: [{ pattern: ".WW..WW.", y: 2 }],
        roof: "gable",
        tiers: 4,
        joinRight: true,
      },
      {
        x: [1, 7],
        z: [-5, 5],
        walls: 7,
        front: [{ pattern: "WW.DD.", y: 2 }],
        east: [{ pattern: ".WW...WW.", y: 2 }],
        roof: "gable",
        tiers: 4,
        gableFront: true,
      },
    ],
    chimneys: [[-6, -3]],
  },
];

export function cottageDoor(design: number) {
  for (const wing of houses[design].wings) {
    const door = wing.front[0].pattern.indexOf("DD");
    if (door >= 0) return (wing.x[0] + door + 1) * voxel;
  }
  return 0;
}

export function buildCottage(box: Box, design = 0) {
  const house = houses[design];
  const { walling, covering } = house;
  const block = voxelBlocks(box);
  const extraCourse = covering === thatch ? 1 : 0;
  for (const wing of house.wings) {
    const { x, z, walls, tiers } = wing;
    block(x[0], -3, z[0], x[1] - x[0], 3, z[1] - z[0], stone);
    range(block, x, z, walls, wing.front, wing.east ?? [], walling);
    // Gable ends show the upper wall material.
    const roofX0 = x[0] - 1,
      roofX1 = wing.joinRight ? x[1] - 1 : x[1] + 1;
    const cx = (roofX0 + roofX1) / 2,
      cz = (z[0] + z[1]) / 2;
    if (wing.gableFront) {
      const ridge = swapped(block, (x[0] + x[1]) / 2, cz);
      pitchedRoof(ridge, wing.roof, (z[1] - z[0]) / 2 + 1, (x[1] - x[0]) / 2 + 1, walls, tiers, walling.wall, covering);
    } else {
      const halfDepth = (z[1] - z[0]) / 2 + 1;
      // A double course at the eaves gives the thatch a deep edge.
      if (extraCourse) block(roofX0, walls, z[0] - 1, roofX1 - roofX0, extraCourse, 2 * halfDepth, covering);
      pitchedRoof(
        shifted(block, cx, cz),
        wing.roof,
        (roofX1 - roofX0) / 2,
        halfDepth,
        walls + extraCourse,
        tiers,
        walling.wall,
        covering,
        { joinRight: wing.joinRight },
      );
    }
  }
  const main = house.wings[0];
  const ridgeTop = main.walls + extraCourse + main.tiers;
  for (const [x, z] of house.chimneys) block(x, ridgeTop, z, 2, 2, 2, stone);
  const [x, z] = house.chimneys[0];
  return new Vector3((x + 1) * voxel, (ridgeTop + 2) * voxel, (z + 1) * voxel);
}

type Clearings = ReturnType<typeof clearings>;

export type Cottage = Cell & {
  // The cell in front of the door, where paths start, and the floor height there.
  door: Cell;
  // The direction the front faces.
  forward: [number, number];
  floor: number;
  chimney: Vector3;
  // Whether a point lies on the cells the house stands over.
  footprint: (x: number, z: number) => boolean;
  // A field with the footprint levelled to the floor, so no ground pokes
  // into the house.
  level: (field: Field) => Field;
};

// Build a cottage on the best terrace in `search`, ranked by `terraceCost`
// with its front row `frontRow` cells out, plus the scene's `bias`. Infinite
// bias rules a site out. The front faces `forward`, toward the camera at +z
// unless a scene turns it. Clears the trees around it.
export function placeCottage(
  box: Box,
  elevation: Field,
  { left, right, back, front }: Search,
  design: number,
  bias: Field,
  clear: Clearings,
  frontRow = 1,
  forward: [number, number] = [0, 1],
): Cottage | undefined {
  const site = findSite(left, right, back, front, 1, (x, z) => {
    const extra = bias(x, z);
    return extra === Infinity ? extra : terraceCost(elevation, x, z, frontRow, forward) + extra;
  });
  if (!site) return;
  const { x, z } = site;
  const [fx, fz] = forward;
  // The door's offset along the front, turned with the house.
  const along = cottageDoor(design);
  const door = { x: Math.round(x + along * fz + 2 * fx), z: Math.round(z - along * fx + 2 * fz) };
  const floor = elevation(door.x, door.z);
  const chimney = buildCottage(facing(box, x, floor, z, fx, fz), design);
  chimney.set(x + chimney.x * fz + chimney.z * fx, floor + chimney.y, z - chimney.x * fx + chimney.z * fz);
  const [halfX, halfZ] = fx ? [1.5, 2.5] : [2.5, 1.5];
  const footprint = (px: number, pz: number) => Math.abs(px - x) <= halfX && Math.abs(pz - z) <= halfZ;
  clear.circle(site, 3.5);
  return {
    x,
    z,
    door,
    forward,
    floor,
    chimney,
    footprint,
    level: field => (px, pz) => (footprint(px, pz) ? floor : field(px, pz)),
  };
}
