import { Vector3 } from "three";
import { pitchedRoof, quarterBlocks, range, shifted, swapped, type Row } from "./building";
import { assetColours, palette } from "./palette";
import { hull } from "./polar-boats";
import { quarterVoxel } from "./scale";
import { lattice, turned, type Box } from "./voxels";

// A boarded house with white window frames and corner boards, in quarter
// voxels, with its floor at zero and its door in the +z face.
type Cabin = {
  name: string;
  x: [number, number];
  z: [number, number];
  walls: number;
  tiers: number;
  // Runs the ridge front to back, so the gable faces the water.
  gableFront: boolean;
  front: Row[];
  east: Row[];
};

const cabins: Cabin[] = [
  {
    name: "Fishing cabin",
    x: [-4, 4],
    z: [-6, 4],
    walls: 6,
    tiers: 5,
    gableFront: true,
    front: [{ pattern: ".DD.WWW.", y: 2 }],
    east: [{ pattern: ".WWW.WWW.", y: 2 }],
  },
  {
    name: "Long fishing cabin",
    x: [-6, 6],
    z: [-4, 4],
    walls: 6,
    tiers: 5,
    gableFront: false,
    front: [{ pattern: ".WWW.DD.WWW.", y: 2 }],
    east: [{ pattern: "..WWW..", y: 2 }],
  },
  {
    name: "Quay house",
    x: [-5, 5],
    z: [-8, 4],
    walls: 11,
    tiers: 6,
    gableFront: true,
    front: [
      { pattern: ".WWW.DDDD.", y: 2 },
      { pattern: ".WWW..LLL.", y: 7 },
    ],
    east: [
      { pattern: ".WWW...WWW.", y: 2 },
      { pattern: ".WWW...WWW.", y: 7 },
    ],
  },
];
export const cabinNames = cabins.map(cabin => cabin.name);

// The walls of a cabin in voxels from its middle.
export function cabinSize(design: number): { left: number; right: number; back: number; front: number } {
  const { x, z } = cabins[design];
  return {
    left: x[0] * quarterVoxel,
    right: x[1] * quarterVoxel,
    back: z[0] * quarterVoxel,
    front: z[1] * quarterVoxel,
  };
}

// Build a cabin and return the top of its chimney.
export function fishingCabin(box: Box, design: number, wall: number = palette.red): Vector3 {
  const block = quarterBlocks(box);
  const { white, slate, wood, stone } = palette;
  const { x, z, walls, tiers, gableFront, front, east } = cabins[design];
  const trim = wall === white ? slate : white;
  range(block, x, z, walls, front, east, { wall, trim, door: { height: 4, color: wood } });
  const board = 0.5;
  for (const cx of [x[0], x[1] - board])
    for (const cz of [z[0], z[1] - board]) block(cx, 0, cz, board, walls, board, trim);
  const middleX = (x[0] + x[1]) / 2,
    middleZ = (z[0] + z[1]) / 2;
  const halfX = (x[1] - x[0]) / 2 + 1,
    halfZ = (z[1] - z[0]) / 2 + 1;
  if (gableFront)
    pitchedRoof(swapped(block, middleX, middleZ), "gable", halfZ, halfX, walls, tiers, wall, slate, {
      loftWindow: true,
      trim,
    });
  else pitchedRoof(shifted(block, middleX, middleZ), "gable", halfX, halfZ, walls, tiers, wall, slate);
  const ridge = walls + tiers;
  const flue = gableFront ? { x: -1, z: z[0] + 2 } : { x: x[0] + 2, z: -1 };
  block(flue.x, ridge - 1, flue.z, 2, 3, 2, stone, "masonry");
  return new Vector3((flue.x + 1) * quarterVoxel, (ridge + 2) * quarterVoxel, (flue.z + 1) * quarterVoxel);
}

// A rack where split cod dry in the wind through the winter: poles along x on
// sloping trestles, four voxels long, hung with fish.
export function fishRack(box: Box): void {
  const block = quarterBlocks(box);
  const { wood, sand } = palette;
  const half = 8;
  // The trestles lean in to a ridge pole.
  for (const x of [-half, half - 1])
    for (const side of [-1, 1]) for (let y = 0; y < 4; y++) block(x, 2 * y, side * (3 - y) - 0.5, 1, 2, 1, wood);
  for (const [y, reach] of [
    [4, 2],
    [7, 0.5],
  ])
    for (const side of [-1, 1]) {
      const z = side * reach - 0.5;
      // The fish hang close together, some longer than others.
      for (let x = -half + 1; x < half - 1; x++) {
        const drop = 2 + ((x * 7 + y + side + 40) % 3) / 2;
        block(x, y - drop, z, 1, drop, 1, sand);
      }
      block(-half - 1, y, z, 2 * half + 2, 1, 1, wood);
    }
}

// Half the fishing boat's length in voxels.
export const fishingBoatReach = 11 * quarterVoxel;

// A decked fishing boat, five voxels long, afloat with its waterline at `y`
// and its bow toward +x before it turns by `heading`, with a wheelhouse aft and
// a mast and boom over the hold.
export function fishingBoat(
  box: Box,
  x: number,
  y: number,
  z: number,
  heading: number,
  paint: number = assetColours.boat.blue,
): void {
  const cell = lattice(turned(box, x, y, z, heading), quarterVoxel);
  const { white, glass, wood, slate, darkRust } = palette;
  const { orange } = assetColours.mark;
  const deck = 3;
  hull(cell, {
    from: -10,
    to: 11,
    top: 5,
    deck,
    halfBeam: (at, layer) => {
      const stem = 9.5 + 0.3 * layer;
      const t = Math.max(0, at / stem);
      if (t >= 1) return 0;
      return Math.max(1, Math.round(3.4 * (1 - t * t)) - (at < -9 || layer < 0 ? 1 : 0));
    },
    sheer: at => (at >= 4 ? 5 : 4),
    paint,
    keel: darkRust,
  });
  cell(-10, deck, -2, -9, 4, 2, paint);
  cell(-7, deck, -2, -2, 6, 2, white);
  cell(-7, 6, -2, -2, 7.5, 2, glass);
  for (const px of [-7, -2.5]) for (const pz of [-2, 1.5]) cell(px, 6, pz, px + 0.5, 7.5, pz + 0.5, white);
  cell(-7.5, 7.5, -2.5, -1.5, 8, 2.5, white);
  cell(-6, 8, -0.5, -5, 10, 0.5, slate);
  cell(3, deck, -0.5, 4, 13, 0.5, wood);
  cell(-1, 9, -0.5, 3, 10, 0.5, wood);
  cell(-0.5, deck, -1, 2, 4, 1, orange);
}
