import { SimplexNoise } from "three/addons/math/SimplexNoise.js";
import { palette } from "./palette";
import { seededRandom } from "./random";
import type { Field } from "./sites";
import type { voxelBatch } from "./voxels";

// Sample in world coordinates so revealing more terrain also reveals new hills.
export function terrainField(seed: number) {
  const field = new SimplexNoise({ random: seededRandom(seed) });
  return (x: number, z: number) =>
    0.57 * field.noise(x / 86, z / 86) +
    0.31 * field.noise(x / 34 + 19, z / 34 - 11) +
    0.12 * field.noise(x / 13 - 7, z / 13 + 31);
}

// Sample a field on whole terrain cells at the cell nearest a point.
export const nearestCell =
  (field: Field): Field =>
  (x, z) =>
    field(Math.round(x), Math.round(z));

// Elevation is sampled many times per cell while a scene places its
// features, so remember each whole cell within `radius` of the origin.
export function cachedLattice(field: Field, radius: number): Field {
  const span = 2 * Math.ceil(radius) + 1,
    offset = (span - 1) / 2;
  const cache = new Float64Array(span * span).fill(NaN);
  return (x, z) => {
    const i = x + offset,
      j = z + offset;
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= span || j >= span) return field(x, z);
    const k = i + j * span;
    if (Number.isNaN(cache[k])) cache[k] = field(x, z);
    return cache[k];
  };
}

// A rectangle of whole terrain cells, by its centre and its size in cells.
export type Bounds = { x: number; z: number; width: number; depth: number };

// The cells from -halfX to halfX and -halfZ to halfZ.
export const boundsAround = (halfX: number, halfZ: number): Bounds => ({
  x: 0,
  z: 0,
  width: 2 * halfX + 1,
  depth: 2 * halfZ + 1,
});

export function insideBounds({ x, z, width, depth }: Bounds, px: number, pz: number) {
  const left = x - width / 2,
    back = z - depth / 2;
  return px > left && px < left + width && pz > back && pz < back + depth;
}

// Whether a cell lies on the outer ring of the bounds, where a rectangular
// model shows its cut faces.
export function onBoundsRim({ x, z, width, depth }: Bounds, px: number, pz: number) {
  const left = x - width / 2,
    back = z - depth / 2;
  return px - 0.5 === left || px + 0.5 === left + width || pz - 0.5 === back || pz + 0.5 === back + depth;
}

// Draw terrain as one column per cell of `size`, standing on a common floor.
// Each material keeps its own run-merging layer.
export function groundColumns({ box, terrainLayer }: ReturnType<typeof voxelBatch>, floor = -4, size = 1) {
  const rock = terrainLayer(),
    soil = terrainLayer(),
    surface = terrainLayer();
  return {
    // A half-unit surface block over soil, which itself lies over bedrock
    // wherever the rock rises above the floor.
    layered(x: number, z: number, h: number, color: number, bedrock = floor) {
      const top = h - 0.5,
        boundary = Math.max(floor, Math.min(top, bedrock));
      if (boundary > floor) rock(x, (boundary + floor) / 2, z, size, boundary - floor, size, palette.ground.stone);
      if (top > boundary) soil(x, (boundary + top) / 2, z, size, top - boundary, size, palette.ground.soil);
      surface(x, h - 0.25, z, size, 0.5, size, color);
    },
    // A column of one colour from the floor to the surface.
    solid(x: number, z: number, h: number, color: number) {
      surface(x, (h + floor) / 2, z, size, h - floor, size, color);
    },
    // The water over a cell's bed, where a model's edge cuts through it.
    cutWater(x: number, z: number, bed: number, level: number) {
      box(x, (bed + level) / 2, z, size, level - bed, size, palette.water.cutFace);
    },
  };
}
