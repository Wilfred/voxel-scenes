export type Cell = { x: number; z: number };

// Terrain cells are one voxel across and centred on whole coordinates, for
// planning and drawing alike. Sets and maps key them by their coordinates.
export function cellKey(x: number, z: number): string {
  return x + "," + z;
}

export function parseCell(key: string): Cell {
  const [x, z] = key.split(",").map(Number);
  return { x, z };
}

export const cardinal = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export const diagonal = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

// Whether any of the four cells beside this one satisfies `test`.
export function besideAny(x: number, z: number, test: (x: number, z: number) => boolean): boolean {
  return cardinal.some(([dx, dz]) => test(x + dx, z + dz));
}
