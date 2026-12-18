// Generate each scene across a sweep of seeds and check properties the art
// direction relies on, including that blocks take palette colours and how
// sparingly scenes use asset colours. Run with `npm run check` (add `--hash` to print a
// fingerprint of every landscape, for confirming a refactor changes nothing).
import { createHash } from "node:crypto";
import { differenceCiede2000 } from "culori";
import { createServer } from "vite";
import type * as THREE from "three";
import { terrainDensity } from "../src/density.ts";
import { assetColours, palette } from "../src/palette.ts";
import { voxel } from "../src/scale.ts";
import type { Generated } from "../src/landscape.ts";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
const load = (path: string) => server.ssrLoadModule(path);
const { scenes } = (await load("/src/scenes.ts")) as typeof import("../src/scenes.ts");
const { dailySeed } = (await load("/src/day.ts")) as typeof import("../src/day.ts");
const { Matrix4, Color } = await load("three");

const hashOnly = process.argv.includes("--hash");
// A prototype design to check, as the page's `variant` parameter chooses.
const variant = Number(process.env.VARIANT) || undefined;
const seeds = [dailySeed(new Date(2026, 10, 22)), ...Array.from({ length: 11 }, (_, i) => 1000 + i * 7919)];
// The default density across every seed, and in-between slider positions,
// where positions scaled by the density fall between terrain cells, on a few.
const sweeps = [
  { density: 1, seeds },
  { density: 0.6, seeds: seeds.slice(0, 2) },
  { density: 0.8, seeds: seeds.slice(0, 2) },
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
// scale. Together they may colour only a small share of a scene's blocks.
const nearestMain = 4.5;
const assetShare = 0.04;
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

function instances(mesh: THREE.InstancedMesh, visit: (matrix: number[], color: number) => void) {
  const matrix = new Matrix4(),
    color = new Color();
  mesh.traverse(part => {
    if (!(part as THREE.InstancedMesh).isInstancedMesh) return;
    const batch = part as THREE.InstancedMesh;
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      batch.getColorAt(i, color);
      visit(matrix.elements, color.getHex());
    }
  });
}

for (const { density, seeds } of sweeps) {
  for (const [name, scene] of Object.entries(scenes)) {
    for (const seed of seeds) {
      for (const model of [false, true]) {
        const label = `${name} seed ${seed} ${model ? "model" : "vista"}${density === 1 ? "" : ` density ${density}`}`;
        let landscape: Generated;
        try {
          landscape = scene.generate({ seed, model, density: terrainDensity(density), variant });
        } catch (error) {
          failures.push(`${label}: generation failed: ${error}`);
          continue;
        }
        // Fingerprint the voxels only when asked; the check itself reads them once.
        const hash = hashOnly ? createHash("sha256") : undefined;
        let count = 0,
          assetCount = 0;
        instances(landscape.mesh, (m, color) => {
          hash?.update(new Float64Array([...m, color]));
          count++;
          if (assetOnly.has(color)) assetCount++;
          else if (!mainHexes.has(color)) unlisted.set(`${name}: ${hex(color)}`, label);
          if (!m.every(Number.isFinite)) failures.push(`${label}: instance ${count} has a non-finite transform`);
          // Blocks measure whole quarter-voxels along each axis.
          for (const axis of water.has(color) ? [] : [0, 4, 8]) {
            const size = Math.hypot(m[axis], m[axis + 1], m[axis + 2]) / (voxel / 4);
            if (Math.abs(size - Math.round(size)) > 1e-6) {
              offGrid.set(`${name}: ${(size / 4).toFixed(3)} voxels, colour ${color.toString(16)}`, label);
              break;
            }
          }
        });
        if (hashOnly) {
          // Fingerprint the foam, lights and water surfaces too.
          for (const extra of landscape.extras ?? [])
            if ((extra as THREE.InstancedMesh).isInstancedMesh)
              instances(extra as THREE.InstancedMesh, (m, color) => hash!.update(new Float64Array([...m, color])));
          for (const { geometry, height } of landscape.water ?? []) {
            hash!.update(new Float64Array([height ?? 0]));
            hash!.update(new Float64Array(geometry.getAttribute("position").array));
          }
          console.log(label, count, hash!.digest("hex").slice(0, 16));
          continue;
        }
        if (assetCount > assetShare * count)
          failures.push(`${label}: asset colours cover ${((100 * assetCount) / count).toFixed(1)}% of blocks`);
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
    `Checked ${Object.keys(scenes).length} scenes across ${seeds.length} seeds at densities ${sweeps.map(s => s.density).join(", ")}.`,
  );
