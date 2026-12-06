import * as THREE from "three";
import { cellKey } from "./cells";
import { clearings } from "./clearings";
import { designsFor, type Designs } from "./designs";
import { foamMesh, waterSheets } from "./falls";
import type { GenerateOptions, Generated } from "./landscape";
import { grassShade, palette } from "./palette";
import { seededRandom, wildlifeRandom } from "./random";
import type { Field } from "./sites";
import { boundsAround, cachedLattice, onBoundsRim, terrainField, type Bounds } from "./terrain";
import { terrainTrail } from "./trails";
import { plantStand, treePlanter, type Species } from "./trees";
import { voxelBatch, type Box } from "./voxels";
import { riverDepthMap } from "./water";

// A shared frame for sketch scenes: each scene shapes its terrain, places
// its features on it, and says what grows where. The frame draws the
// columns, plants the woodland the features leave clear, and gathers
// raised water, translucent air and lit details into the `Generated` shape.

export type World = {
  seed: number;
  model: boolean;
  density: number;
  designs: Designs;
  random: () => number;
  wildlife: () => number;
  relief: Field;
  bounds: Bounds;
  radiusX: number;
  radiusZ: number;
  box: Box;
  // Unlit blocks that glow at dusk.
  glow: Box;
  // Translucent blocks of mist, cloud and spray.
  air: Box;
  clear: ReturnType<typeof clearings>;
  plant: ReturnType<typeof treePlanter>;
  // The ground as the features leave it.
  elevation: Field;
  natural: Field;
  // Level a rectangle of cells, centre and half extents in cells, to `h`.
  level(x: number, z: number, halfX: number, halfZ: number, h: number): void;
  // Colour a cell's surface.
  paint(x: number, z: number, color: number): void;
  // A flat water surface over a cell at a height above the sea.
  pool(x: number, z: number, height: number): void;
  trail: ReturnType<typeof terrainTrail>;
  inside(x: number, z: number, margin?: number): boolean;
};

export type Sketch = {
  // Half extents of a rectangular model in cells, before density.
  modelHalf: [number, number];
  // Terrain height at a cell, in half-unit steps, or NaN where there is no
  // ground (around a floating island).
  terrain(world: Pick<World, "seed" | "relief" | "random">): Field;
  // The bottom of a floating column, if the land hangs in the air.
  underside?: (x: number, z: number, h: number) => number;
  // Whether a cell is dry enough for a trail.
  dry?: (x: number, z: number) => boolean;
  place(world: World): { focus: THREE.Vector3; chimney?: THREE.Vector3 };
  surface?(x: number, z: number, h: number, slope: number, world: World): number | undefined;
  // Tree cover from about -1 to 1, the cover above which pines take over
  // from broadleaves, and a species override.
  cover?(x: number, z: number, h: number, world: World): number;
  pineCover?: number;
  species?: (x: number, z: number, h: number) => Species | undefined;
  // Recolour blocks as they are drawn, for seasonal foliage.
  tint?: (color: number, x: number, z: number) => number;
};

export function buildSketch(sketch: Sketch, { seed, model, density, designs = designsFor(seed) }: GenerateOptions) {
  const random = seededRandom(seed);
  const wildlife = wildlifeRandom(seed);
  const relief = terrainField(seed);
  const radius = Math.ceil(Math.min(80 * density, Math.max(80, 56 * density)));
  const radiusX = model ? Math.round(sketch.modelHalf[0] * density) : radius,
    radiusZ = model ? Math.round(sketch.modelHalf[1] * density) : radius;
  const bounds = boundsAround(radiusX, radiusZ);
  const natural = cachedLattice(sketch.terrain({ seed, relief, random }), radius + 2);
  const levels = new Map<string, number>();
  const paints = new Map<string, number>();
  const pools = new Map<number, ReturnType<typeof waterSheets>>();
  const poolLevels = new Map<string, number>();
  const elevation: Field = (x, z) => levels.get(cellKey(Math.round(x), Math.round(z))) ?? natural(x, z);

  const batch = voxelBatch();
  const glow = voxelBatch();
  const air = voxelBatch();
  const tint = sketch.tint;
  let cellX = 0,
    cellZ = 0;
  const box: Box = tint
    ? (x, y, z, w, h, d, color, yaw) => batch.box(x, y, z, w, h, d, tint(color, cellX, cellZ), yaw)
    : batch.box;
  const plant = treePlanter(box, designs, seed);
  const clear = clearings();
  const dry = sketch.dry ?? ((x: number, z: number) => elevation(x, z) >= 0.5);
  const trail = terrainTrail(elevation, dry);
  const world: World = {
    seed,
    model,
    density,
    designs,
    random,
    wildlife,
    relief,
    bounds,
    radiusX,
    radiusZ,
    box,
    glow: glow.box,
    air: air.box,
    clear,
    plant: (x, ground, z, species, sapling, design) => {
      cellX = x;
      cellZ = z;
      plant(x, ground, z, species, sapling, design);
    },
    elevation,
    natural,
    level(x, z, halfX, halfZ, h) {
      for (let dz = -halfZ; dz <= halfZ; dz++)
        for (let dx = -halfX; dx <= halfX; dx++) levels.set(cellKey(Math.round(x + dx), Math.round(z + dz)), h);
    },
    paint(x, z, color) {
      paints.set(cellKey(Math.round(x), Math.round(z)), color);
    },
    pool(x, z, height) {
      let sheet = pools.get(height);
      if (!sheet) pools.set(height, (sheet = waterSheets()));
      poolLevels.set(cellKey(Math.round(x), Math.round(z)), height);
      sheet.tile(x, z);
    },
    trail,
    inside: (x, z, margin = 1) => Math.abs(x) <= radiusX - margin && Math.abs(z) <= radiusZ - margin,
  };
  const { focus, chimney } = sketch.place(world);
  clear.add(trail.near);

  const rock = batch.terrainLayer(),
    soil = batch.terrainLayer(),
    top = batch.terrainLayer();
  const floor = -4;
  for (let z = -radius; z <= radius; z++) {
    for (let x = -radius; x <= radius; x++) {
      const chance = random(),
        sapling = random() < 0.25;
      if (Math.abs(x) > radiusX || Math.abs(z) > radiusZ) continue;
      const h = trail.height(x, z) ?? elevation(x, z);
      if (Number.isNaN(h)) continue;
      const neighbours = [-1, 1].flatMap(d => [elevation(x + d, z), elevation(x, z + d)]);
      const slope = Math.max(...neighbours.map(n => (Number.isNaN(n) ? 3 : h - n)));
      const color = trail.has(x, z)
        ? palette.ground.path
        : (paints.get(cellKey(x, z)) ??
          sketch.surface?.(x, z, h, slope, world) ??
          (h < 0.5
            ? palette.ground.sand
            : slope > 1.5
              ? palette.ground.stone
              : grassShade(h / 14 + 0.3 * relief(x, z))));
      const bottom = sketch.underside?.(x, z, h) ?? floor;
      const rim = model && onBoundsRim(bounds, x, z);
      const bed = Math.max(bottom, h - 1.5 + relief(x + 13, z - 7));
      if (bed > bottom) rock(x, (bed + bottom) / 2, z, 1, bed - bottom, 1, palette.ground.stone);
      if (h - 0.5 > bed) soil(x, (bed + h - 0.5) / 2, z, 1, h - 0.5 - bed, 1, palette.ground.soil);
      top(x, h - 0.25, z, 1, 0.5, 1, color);
      if (rim && h < 0 && !sketch.underside) batch.box(x, h / 2, z, 1, -h, 1, palette.water.cutFace);
      if (!sketch.cover || h < 0.5 || clear.covers(x, z) || !world.inside(x, z)) continue;
      const species = sketch.species?.(x, z, h);
      const cover = sketch.cover(x, z, h, world);
      cellX = x;
      cellZ = z;
      if (species) {
        if (chance < Math.max(0, cover) * 0.5) plant(x, h, z, species, sapling);
      } else plantStand(plant, x, h, z, cover, chance, sketch.pineCover ?? 0.35, () => sapling);
    }
  }

  const lights = glow.buildMesh();
  const shine = new THREE.MeshBasicMaterial();
  lights.traverse(part => {
    if (!(part instanceof THREE.InstancedMesh)) return;
    part.material = shine;
    part.castShadow = part.receiveShadow = false;
  });
  const haze = foamMesh(air);
  haze.material.opacity = 0.35;
  return {
    mesh: batch.buildMesh(),
    chimney,
    routes: trail.routes,
    focus,
    bounds,
    extras: [lights, haze],
    water: Array.from(pools, ([height, sheet]) => ({ height, geometry: sheet.geometry() })),
    depth: riverDepthMap((x, z) => (poolLevels.get(cellKey(x, z)) ?? 0) - elevation(x, z), 2 * radius + 1),
  } satisfies Generated;
}
