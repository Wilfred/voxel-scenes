export type Cell = { x: number; z: number };

// Scenes plan their land on plots two voxels across: paths, buildings, fields
// and trees each take whole plots, centred on whole multiples of `plot`.
// The land itself is then drawn in single voxels.
export const plot = 2;

// The middle of the plot a coordinate lies in.
export function toPlot(v: number): number {
  return plot * Math.round(v / plot);
}

// Terrain cells are keyed by their coordinates in sets and maps.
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
export function besideAny(x: number, z: number, test: (x: number, z: number) => boolean, step = plot): boolean {
  return cardinal.some(([dx, dz]) => test(x + dx * step, z + dz * step));
}
