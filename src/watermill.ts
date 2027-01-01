import * as THREE from "three";
import type { Cell } from "./cells";
import type { Clearings } from "./clearings";
import type { Turning } from "./landscape";
import type { Field } from "./sites";
import { appleTree, mill, millAxle, millWheel } from "./village";
import { at, pivotMesh, type Box } from "./voxels";

type Watermill = Cell & {
  door: Cell;
  footprint: (px: number, pz: number) => boolean;
  pit: (px: number, pz: number, to?: number) => boolean;
  pitBed: number;
  build: (box: Box, clear: Clearings) => Turning;
};

// A watermill on a floor at `floor`, its door to +z and its wheel on the
// east side, turning in a race that runs toward +z. The mill stands half way
// between cells, so the wheel fills the column of cells at `wheelX`. The
// race's surface lies half a voxel below the floor, over a pit a voxel deeper.
export function watermill(x: number, floor: number, z: number): Watermill {
  const wheelX = x + 2.5;
  return {
    x,
    z,
    // The cell in front of the door.
    door: { x: Math.round(x - 1), z: z + 2 },
    // The mill and the yard round its door.
    footprint: (px: number, pz: number) => px >= x - 3 && px <= x + 2 && Math.abs(pz - z) <= 1.5,
    // The pit the wheel turns in, from the mill wall out to `to`.
    pit: (px: number, pz: number, to = wheelX) => Math.abs(pz - z) <= 1 && px >= wheelX && px <= to,
    pitBed: floor - 1.5,
    // Build the mill, keep the trees back from it and return its wheel.
    build(box: Box, clear: Clearings): Turning {
      mill(at(box, x, floor, z));
      clear.circle({ x, z }, 5);
      return {
        part: pivotMesh(millWheel, new THREE.Vector3(x, floor, z).add(millAxle)),
        axis: new THREE.Vector3(-1, 0, 0),
        perMinute: 1.5,
      };
    },
  };
}

// The cells of an orchard of `rows` by `cols` apple trees three cells apart,
// stepping toward -x along each row and `rowStep` cells along z between rows.
export function orchardCells({ x, z }: Cell, rows: number, cols: number, rowStep = 3): Cell[] {
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => ({ x: x - col * 3, z: z + row * rowStep })),
  ).flat();
}

// Plant apple trees, in blossom or in fruit, on whichever cells `plantable`
// allows, and report whether a point lies within `margin` of a tree's cell.
export function orchard(
  box: Box,
  elevation: Field,
  cells: Cell[],
  plantable: (x: number, z: number) => boolean,
  blossom: boolean,
  random: () => number,
): (x: number, z: number, margin: number) => boolean {
  const trees = cells.filter(p => plantable(p.x, p.z));
  for (const p of trees) appleTree(at(box, p.x, elevation(p.x, p.z), p.z, random() < 0.5), blossom);
  return (x: number, z: number, margin: number) =>
    trees.some(p => Math.abs(x - p.x) <= 1 + margin && Math.abs(z - p.z) <= 1 + margin);
}
