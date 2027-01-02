import { voxel } from "./scale";
import { SimplexNoise } from "three/addons/math/SimplexNoise.js";
import { palette } from "./palette";
import { seededRandom } from "./random";
import type { Field } from "./sites";
import type { Box, VoxelBatch } from "./voxels";
import { plot } from "./cells";

// Sample in world coordinates so revealing more terrain also reveals new hills.
export function terrainField(seed: number): (x: number, z: number) => number {
  const field = new SimplexNoise({ random: seededRandom(seed) });
  return (x: number, z: number) =>
    0.57 * field.noise(x / 172, z / 172) +
    0.31 * field.noise(x / 68 + 19, z / 68 - 11) +
    0.12 * field.noise(x / 26 - 7, z / 26 + 31);
}

// Elevation is sampled many times per cell while a scene places its
// features, so remember each point within `radius` of the origin on a lattice
// `step` apart.
export function cachedLattice(field: Field, radius: number, step = plot): Field {
  const span = 2 * Math.ceil(radius / step) + 1,
    offset = (span - 1) / 2;
  const cache = new Float64Array(span * span).fill(NaN);
  return (x, z) => {
    const i = x / step + offset,
      j = z / step + offset;
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= span || j >= span) return field(x, z);
    const k = i + j * span;
    if (Number.isNaN(cache[k])) cache[k] = field(x, z);
    return cache[k];
  };
}

// A rectangle of whole terrain cells, by its centre and its size in cells.
export type Bounds = { x: number; z: number; width: number; depth: number };

// The cells from -halfX to halfX and -halfZ to halfZ.
function boundsAround(halfX: number, halfZ: number): Bounds {
  return {
    x: 0,
    z: 0,
    width: 2 * halfX + plot,
    depth: 2 * halfZ + plot,
  };
}

type Extent = { radius: number; radiusX: number; radiusZ: number; bounds: Bounds };

// The cells a scene generates. A vista is a square reaching `reach` cells
// either side of the origin. A rectangular model spans `halfX` by `halfZ`
// cells either side.
export function sceneExtent(model: boolean, reach: number, [halfX, halfZ]: [number, number]): Extent {
  const radiusX = model ? halfX : reach,
    radiusZ = model ? halfZ : reach;
  return { radius: reach, radiusX, radiusZ, bounds: boundsAround(radiusX, radiusZ) };
}

// Visit each cell of the extent with two draws from `random`, a chance and a
// sapling draw. Every cell of the vista takes its draws, inside a model or
// not, so a rectangular model grows the same trees as the vista around it.
export function eachCell(
  { radius, radiusX, radiusZ }: Extent,
  random: () => number,
  visit: (x: number, z: number, chance: number, sapling: number) => void,
): void {
  for (let z = -radius; z <= radius; z += plot)
    for (let x = -radius; x <= radius; x += plot) {
      const chance = random(),
        sapling = random();
      if (Math.abs(x) <= radiusX && Math.abs(z) <= radiusZ) visit(x, z, chance, sapling);
    }
}

// Whether a point lies inside the bounds, at least `margin` from each side.
export function insideBounds({ x, z, width, depth }: Bounds, px: number, pz: number, margin = 0): boolean {
  const left = x - width / 2 + margin,
    back = z - depth / 2 + margin,
    span = width - 2 * margin,
    reach = depth - 2 * margin;
  return px > left && px < left + span && pz > back && pz < back + reach;
}

// Whether a block lies on the outer ring of the bounds, where a rectangular
// model shows its cut faces.
function onBoundsRim({ x, z, width, depth }: Bounds, px: number, pz: number): boolean {
  const left = x - width / 2,
    back = z - depth / 2;
  return (
    px - voxel / 2 === left ||
    px + voxel / 2 === left + width ||
    pz - voxel / 2 === back ||
    pz + voxel / 2 === back + depth
  );
}

type GroundColumns = {
  layered: (x: number, z: number, h: number, color: number, bedrock?: number) => void;
  solid: (x: number, z: number, h: number, color: number) => void;
  cutWater: (x: number, z: number, bed: number, level: number) => void;
};

// Scenes draw two rows of blocks for each row of plots, so a material keeps a
// run-merging layer for each of the two.
export function landLayer({ terrainLayer }: VoxelBatch): Box {
  const rows = [terrainLayer(), terrainLayer()];
  return (x, y, z, ...rest) => rows[Math.floor(z / voxel) & 1](x, y, z, ...rest);
}

// Draw the land of every scene as columns of one-voxel blocks on a common
// floor.
export function groundColumns(batch: VoxelBatch, floor = -8): GroundColumns {
  const { box } = batch;
  const rock = landLayer(batch),
    soil = landLayer(batch),
    surface = landLayer(batch);
  // Tan ground is a path.
  function cover(x: number, y: number, z: number, height: number, color: number) {
    surface(x, y, z, voxel, height, voxel, color, 0, color === palette.tan ? "path" : undefined);
  }
  return {
    // A one-voxel surface block over soil, which itself lies over bedrock
    // wherever the rock rises above the floor. The rock rises in whole
    // terrain layers.
    layered(x: number, z: number, h: number, color: number, bedrock = floor) {
      const top = h - voxel,
        boundary = Math.max(floor, Math.min(top, Math.round(bedrock)));
      if (boundary > floor) rock(x, (boundary + floor) / 2, z, voxel, boundary - floor, voxel, palette.stone);
      if (top > boundary) soil(x, (boundary + top) / 2, z, voxel, top - boundary, voxel, palette.soil);
      cover(x, h - voxel / 2, z, voxel, color);
    },
    // A column of one colour from the floor to the surface.
    solid(x: number, z: number, h: number, color: number) {
      cover(x, (h + floor) / 2, z, h - floor, color);
    },
    // The water over a cell's bed, where a model's edge cuts through it.
    cutWater(x: number, z: number, bed: number, level: number) {
      box(x, (bed + level) / 2, z, voxel, level - bed, voxel, palette.water.river);
    },
  };
}

// Rock that shows in repeating bands `depth` deep, counted up from `base`,
// so a cliff face reads as strata. Each band keeps its own layer, so its
// blocks merge into long runs. A column runs from `from` to `to`, and its
// topmost band takes `crown` when one is given.
export function strata(
  batch: VoxelBatch,
  colours: number[],
  depth: number,
  base: number,
): (x: number, z: number, from: number, to: number, crown?: number) => void {
  const layers: Box[] = [];
  return (x: number, z: number, from: number, to: number, crown?: number) => {
    for (let y = from; y < to;) {
      const i = Math.floor((y - base) / depth);
      const top = Math.min(to, base + (i + 1) * depth);
      const colour = top === to && crown !== undefined ? crown : colours[i % colours.length];
      (layers[i] ??= landLayer(batch))(x, (y + top) / 2, z, voxel, top - y, voxel, colour);
      y = top;
    }
  };
}

type LandColumns = GroundColumns & {
  block: (
    x: number,
    z: number,
    h: number,
    color: number,
    options?: { water?: number; bedrock?: number; solid?: boolean },
  ) => void;
};

// Draw land one block at a time: its ground column and the water a
// rectangular model's edge cuts through.
export function landColumns(batch: VoxelBatch, { model, bounds }: { model: boolean; bounds: Bounds }): LandColumns {
  const columns = groundColumns(batch);
  return {
    ...columns,
    // `water` is the surface over a wet block. A `solid` column takes the
    // surface colour all the way down, except where a model's edge shows
    // its layers.
    block(
      x: number,
      z: number,
      h: number,
      color: number,
      { water, bedrock, solid = false }: { water?: number; bedrock?: number; solid?: boolean } = {},
    ) {
      const rim = model && onBoundsRim(bounds, x, z);
      if (solid && !rim) columns.solid(x, z, h, color);
      else columns.layered(x, z, h, color, bedrock);
      if (water === undefined) return;
      if (rim && water > h) columns.cutWater(x, z, h, water);
    },
  };
}
