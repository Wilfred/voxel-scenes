// Generate each scene across a sweep of seeds and check properties the art
// direction relies on, including that blocks take palette colours and how
// sparingly scenes use asset colours. Run with `npm run check` (add `--hash` to print a
// fingerprint of every landscape, for confirming a refactor changes nothing).
import { createHash } from "node:crypto";
import { differenceCiede2000 } from "culori";
import { createServer } from "vite";
import { terrainDensity } from "../src/density.ts";
import { assetColours, palette } from "../src/palette.ts";
import { voxel } from "../src/scale.ts";
import type { Generated } from "../src/landscape.ts";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const load = (path: string) => server.ssrLoadModule(path);
const { scenes } = (await load("/src/scenes.ts")) as typeof import("../src/scenes.ts");
const { dailySeed } = (await load("/src/random.ts")) as typeof import("../src/random.ts");
const { blockStride } = (await load("/src/surface.ts")) as typeof import("../src/surface.ts");
const { VoxelMesh } = (await load("/src/voxels.ts")) as typeof import("../src/voxels.ts");
const { decks } = (await load("/src/variety.ts")) as typeof import("../src/variety.ts");

const hashOnly = process.argv.includes("--hash");
const seeds = [dailySeed(new Date(2026, 10, 22)), ...Array.from({ length: 11 }, (_, i) => 1000 + i * 7919)];
// The default density across every seed, and in-between slider positions,
// where positions scaled by the density fall between terrain cells, on a few.
const sweeps: { density: number; seeds: number[]; dealt?: boolean }[] = [
  { density: 1, seeds },
  { density: 0.6, seeds: seeds.slice(0, 2) },
  { density: 0.8, seeds: seeds.slice(0, 2) },
  { density: 1, seeds: [1], dealt: true },
];
const failures: string[] = [];
// Blocks off the quarter-voxel grid, once for each scene, size and colour.
// Water may depart from the solid grid.
const offGrid = new Map<string, string>();
// Blocks in a colour from neither palette, once for each scene and colour.
const unlisted = new Map<string, string>();
const water = new Set<number>(Object.values(palette.water));

// Asset colours, other than those naming a main colour, must stand apart
// from every main material colour; a closer one should use the main colour
// instead.
// Below a CIEDE2000 difference of about 4.5 they look alike at wallpaper
// scale.
const nearestMain = 4.5;
type Colours = number | readonly Colours[] | { readonly [name: string]: Colours };
function named(colours: Colours, path: string): [string, number][] {
  if (typeof colours === "number") return [[path, colours]];
  return Object.entries(colours).flatMap(([key, value]) => named(value, `${path}.${key}`));
}
const main = named(palette, "palette");
const mainHexes = new Set(main.map(([, colour]) => colour));
// The main palette may shrink but not grow. Lower this when it shrinks.
const mainColourLimit = 31;
if (mainHexes.size > mainColourLimit)
  failures.push(`palette has ${mainHexes.size} colours, more than the limit of ${mainColourLimit}`);
const assetOnly = new Set<number>();
const difference = differenceCiede2000();
const hex = (colour: number) => "#" + colour.toString(16).padStart(6, "0");
for (const [name, colour] of named(assetColours, "assetColours")) {
  if (mainHexes.has(colour)) continue;
  assetOnly.add(colour);
  for (const [mainName, mainColour] of main) {
    const delta = difference(hex(colour), hex(mainColour));
    if (delta < nearestMain)
      failures.push(`${name} ${hex(colour)} is within ${delta.toFixed(1)} of ${mainName}; use the main colour`);
  }
}
// Asset colours have their own, looser limit. Lower it when they shrink.
const assetColourLimit = 15;
if (assetOnly.size > assetColourLimit)
  failures.push(`asset colours number ${assetOnly.size}, more than the limit of ${assetColourLimit}`);

// Every layout with every feature a scene can be dealt, each on its own seed.
function combinations(scene: string) {
  const { plans, features } = decks[scene] ?? { plans: [], features: [] };
  return plans.flatMap(plan => features.map(feature => ({ plan, feature })));
}

// `SCENE=christmas,cliff` checks only the scenes named.
const only = process.env.SCENE?.split(",");
const checked = Object.entries(scenes).filter(([name]) => !only || only.includes(name));
for (const { density, seeds, dealt } of sweeps) {
  for (const [name, scene] of checked) {
    const builds = dealt
      ? combinations(name).map((cards, i) => ({ seed: seeds[0] + i * 7919, cards }))
      : seeds.map(seed => ({ seed, cards: undefined }));
    for (const { seed, cards } of builds) {
      for (const model of dealt ? [false] : [false, true]) {
        const variant = `${cards ? ` ${cards.plan} ${cards.feature}` : ""}${density === 1 ? "" : ` density ${density}`}`;
        const label = `${name} seed ${seed} ${model ? "model" : "vista"}${variant}`;
        let landscape: Generated;
        try {
          landscape = scene.generate({ seed, model, density: terrainDensity(density), cards });
        } catch (error) {
          failures.push(`${label}: generation failed: ${error}`);
          continue;
        }
        const hash = hashOnly ? createHash("sha256") : undefined;
        const { blocks } = landscape.mesh;
        const count = blocks.length / blockStride;
        hash?.update(new Float64Array(blocks));
        for (let i = 0; i < count; i++) {
          const block = blocks.slice(i * blockStride, (i + 1) * blockStride);
          const color = block[6];
          if (!assetOnly.has(color) && !mainHexes.has(color)) unlisted.set(`${name}: ${hex(color)}`, label);
          if (!block.every(Number.isFinite)) failures.push(`${label}: block ${i} has a non-finite measure`);
          // Blocks measure whole quarter-voxels along each axis.
          for (const extent of water.has(color) ? [] : block.slice(3, 6)) {
            const size = extent / (voxel / 4);
            if (Math.abs(size - Math.round(size)) > 1e-3) {
              offGrid.set(`${name}: ${(size / 4).toFixed(3)} voxels, colour ${color.toString(16)}`, label);
              break;
            }
          }
        }
        if (hashOnly) {
          // Fingerprint the foam, lights and water surfaces too.
          for (const extra of landscape.extras ?? [])
            if (extra instanceof VoxelMesh) hash!.update(new Float64Array(extra.blocks));
          for (const { geometry, height } of landscape.water ?? []) {
            hash!.update(new Float64Array([height ?? 0]));
            hash!.update(new Float64Array(geometry.getAttribute("position").array));
          }
          console.log(label, count, hash!.digest("hex").slice(0, 16));
          continue;
        }
        // Walkers climb at most one terrain layer between neighbouring treads.
        for (const route of landscape.routes) {
          for (let i = 1; i < route.length; i++) {
            const a = route[i - 1],
              b = route[i];
            const step = Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
            if (step > 1 || Math.abs(a.y - b.y) > 0.5) {
              failures.push(`${label}: route jumps from (${a.x}, ${a.y}, ${a.z}) to (${b.x}, ${b.y}, ${b.z})`);
              break;
            }
          }
        }
      }
    }
  }
}
await server.close();
for (const [block, label] of offGrid) failures.push(`${label}: block off the quarter-voxel grid: ${block}`);
for (const [block, label] of unlisted) failures.push(`${label}: block colour in neither palette: ${block}`);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
if (!hashOnly)
  console.log(
    `Checked ${checked.length} scenes across ${seeds.length} seeds at densities ${[...new Set(sweeps.map(s => s.density))].join(", ")}, and every layout with every feature.`,
  );
