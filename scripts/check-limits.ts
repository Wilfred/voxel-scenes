// Check the limits the art direction sets on colours and block sizes: how many
// colours each palette holds, how far apart they stand, that every block takes
// one of them, and that no block is finer than the smallest size. Run with
// `npm run check:limits`; CI reports it apart from the scene tests.
import { differenceCiede2000 } from "culori";
import { assetColours, palette } from "../src/palette.ts";
import { load, report, sweep } from "./sweep.ts";

const { blockStride } = (await load("/src/surface.ts")) as typeof import("../src/surface.ts");

// The smallest size of a solid block, in voxels. Every block measures a whole
// number of these along each axis. Water may depart from the solid grid.
const smallestBlock = 0.0625;

const failures: string[] = [];
// Blocks off the grid, once for each scene, size and colour.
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
const assetColourLimit = 17;
if (assetOnly.size > assetColourLimit)
  failures.push(`asset colours number ${assetOnly.size}, more than the limit of ${assetColourLimit}`);

await sweep(failures, ({ mesh: { blocks } }, label, name) => {
  for (let at = 0; at < blocks.length; at += blockStride) {
    const color = blocks[at + 6];
    if (!assetOnly.has(color) && !mainHexes.has(color)) unlisted.set(`${name}: ${hex(color)}`, label);
    if (water.has(color)) continue;
    for (const extent of blocks.slice(at + 3, at + 6)) {
      const size = extent / smallestBlock;
      if (Math.abs(size - Math.round(size)) > 1e-3) {
        offGrid.set(`${name}: ${extent.toFixed(4)} voxels, colour ${hex(color)}`, label);
        break;
      }
    }
  }
});
for (const [block, label] of offGrid)
  failures.push(`${label}: block size not a multiple of ${smallestBlock} voxels: ${block}`);
for (const [block, label] of unlisted) failures.push(`${label}: block colour in neither palette: ${block}`);
report(failures, "Colours and block sizes are within their limits");
