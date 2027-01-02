import type { Field } from "./sites";
import { cachedLattice } from "./terrain";
import { plot, toPlot } from "./cells";

// Sample a field at the middle of the plot a point lies in.
export function nearestPlot(field: Field): Field {
  return (x, z) => field(toPlot(x), toPlot(z));
}

// Visit the middle of each of the four voxels of land on a plot.
export function eachBlock(x: number, z: number, visit: (x: number, z: number) => void): void {
  for (const dz of [-plot / 4, plot / 4]) for (const dx of [-plot / 4, plot / 4]) visit(x + dx, z + dz);
}

// The height of each voxel of land. It takes the height `shape` gives at
// its own middle, except on a `held` plot, such as one under a path or a
// building, which keeps the one height it was planned at.
export function blockHeights(
  planned: Field,
  held: (x: number, z: number) => boolean,
  shape: Field,
  radius: number,
): Field {
  const kept = nearestPlot(cachedLattice((x, z) => (held(x, z) ? planned(x, z) : Infinity), radius));
  return (x, z) => {
    const height = kept(x, z);
    return height === Infinity ? shape(x, z) : height;
  };
}

// The height where a trunk planted on a plot stands: its block nearest +x +z.
export function rootHeight(ground: Field, x: number, z: number): number {
  return ground(x + plot / 4, z + plot / 4);
}
