import { Vector3 } from "three";
import { pitchedRoof, range, shifted, swapped, voxelBlocks, type Roof, type Row, type Walling } from "./building";
import { voxel } from "./scale";
import { palette } from "./palette";
import type { Box } from "./voxels";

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
  // Trims the roof's overhang where it meets another wing.
  roofX?: [number, number];
};
type House = {
  walling: Walling;
  covering: number;
  wings: Wing[];
  // Chimneys as x and z of their south-west corner, rising to `top`.
  chimneys: [number, number][];
  top: number;
};

const { stone } = palette.ground;
const { plaster, limewash, tile, slate, thatch } = palette.cottage;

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
        front: [{ pattern: ".WW.DD.WW.", y: 1 }],
        east: [{ pattern: "..WW...", y: 1 }],
        roof: "gable",
        tiers: 4,
      },
    ],
    chimneys: [[-5, 0]],
    top: 11,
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
          { pattern: ".WW..DD..WW.", y: 1 },
          { pattern: ".WW..WW..WW.", y: 6 },
        ],
        east: [
          { pattern: "..WW...", y: 1 },
          { pattern: "..WW...", y: 6 },
        ],
        roof: "hip",
        tiers: 4,
      },
    ],
    chimneys: [
      [-4, 0],
      [2, 0],
    ],
    top: 16,
  },
  // Net mender’s house: tarred timber boarding on a stone sill under a
  // slate saltbox, its long back slope to the weather.
  {
    walling: { wall: palette.wood, base: { height: 1, color: stone }, door: { height: 4, color: palette.sawnWood } },
    covering: slate,
    wings: [
      {
        x: [-6, 6],
        z: [-5, 5],
        walls: 6,
        front: [{ pattern: ".WW|WW..DD..", y: 2 }],
        east: [{ pattern: ".WW...WW.", y: 2 }],
        roof: "saltbox",
        tiers: 6,
      },
    ],
    chimneys: [[3, -2]],
    top: 14,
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
      [-6, 1],
      [4, 1],
    ],
    top: 11,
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
        roofX: [-8, 0],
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
    top: 13,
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
  for (const wing of house.wings) {
    const { x, z, walls, tiers } = wing;
    block(x[0], -3, z[0], x[1] - x[0], 3, z[1] - z[0], stone);
    range(block, x, z, walls, wing.front, wing.east ?? [], walling);
    // Gable ends show the upper wall material.
    const [roofX0, roofX1] = wing.roofX ?? [x[0] - 1, x[1] + 1];
    const cx = (roofX0 + roofX1) / 2,
      cz = (z[0] + z[1]) / 2;
    if (wing.gableFront) {
      const ridge = swapped(block, (x[0] + x[1]) / 2, cz);
      pitchedRoof(ridge, wing.roof, (z[1] - z[0]) / 2 + 1, (x[1] - x[0]) / 2 + 1, walls, tiers, walling.wall, covering);
    } else {
      const halfDepth = (z[1] - z[0]) / 2 + 1;
      pitchedRoof(
        shifted(block, cx, cz),
        wing.roof,
        (roofX1 - roofX0) / 2,
        halfDepth,
        walls,
        tiers,
        walling.wall,
        covering,
      );
    }
  }
  for (const [x, z] of house.chimneys) block(x, 4, z, 2, house.top - 4, 2, stone);
  const [x, z] = house.chimneys[0];
  return new Vector3((x + 1) * voxel, house.top * voxel, (z + 1) * voxel);
}
