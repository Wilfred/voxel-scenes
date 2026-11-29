export type Cell = { x: number; z: number };

// Terrain cells are keyed by their coordinates in sets and maps.
export const cellKey = (x: number, z: number) => x + "," + z;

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
export const besideAny = (x: number, z: number, test: (x: number, z: number) => boolean, step = 1) =>
  cardinal.some(([dx, dz]) => test(x + dx * step, z + dz * step));
