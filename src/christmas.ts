import { assetColours, palette } from "./palette";
import { quarterVoxel } from "./scale";
import { lattice, type Box } from "./voxels";

const { red, gold } = assetColours.mark;
const lights = assetColours.lights.string;

// A decorated fir: a narrow cone of tiers, each an eighth of a voxel narrower on
// every side than the one below, with snow on each tier's ledge, a string of
// lights round every tier and a gold star on top. The cone is nearly twice
// as tall as it is wide, like a cut Nordmann fir. Lights and the star go to
// `glow`, drawn unlit so they shine at dusk. About six metres tall.
export function christmasTree(box: Box, glow: Box): void {
  const v = quarterVoxel;
  box(0, v / 2, 0, v, v, v, palette.wood);
  let base = v;
  function layer(y: number, width: number, height: number, colour: number) {
    // Round the corners of wide tiers by a quarter voxel.
    if (width < 5) return box(0, y, 0, width * v, height, width * v, colour);
    box(0, y, 0, width * v, height, (width - 2) * v, colour);
    for (const side of [-1, 1]) box(0, y, (side * (width - 1) * v) / 2, (width - 2) * v, height, v, colour);
  }
  [6, 5, 4, 3, 2].forEach((width, tier) => {
    // Each tier stands on the snow lying on the one below.
    layer(base + 0.75 * v, width, 1.5 * v, palette.darkGreen);
    layer(base + 1.75 * v, width, v / 2, palette.white);
    // Lights along each face, alternating colours round the tree.
    const reach = (width * v) / 2 + v / 4;
    let i = tier;
    for (let along = -(width - 3) / 2; along <= (width - 3) / 2; along += 2) {
      for (const [fx, fz] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ]) {
        const colour = lights[i++ % lights.length];
        const drop = ((i + tier) % 2) * (v / 2);
        glow(fx * reach + fz * along * v, base + v - drop, fz * reach - fx * along * v, v / 2, v / 2, v / 2, colour);
      }
    }
    base += 2 * v;
  });
  box(0, base + v / 2, 0, v, v, v, palette.darkGreen);
  const star = base + 2 * v;
  glow(0, star, 0, v / 2, 3 * (v / 2), v / 2, gold);
  glow(0, star, 0, 3 * (v / 2), v / 2, v / 2, gold);
  glow(0, star, 0, v / 2, v / 2, 3 * (v / 2), gold);
  // Presents wrapped in red and gold on the snow in front of the tree, on
  // sixteenth-voxel cells. A ribbon runs over each one from front to back.
  const cell = lattice(box, 1 / 16);
  for (const [x, z, size, wrap, ribbon] of [
    [-7, 15, 6, red, gold],
    [2, 17, 4, gold, red],
    [7, 14, 5, red, gold],
  ] as const) {
    const band = x + Math.floor(size / 2) - 1;
    cell(x, 0, z, band, size, z + size, wrap);
    cell(band, 0, z, band + 2, size, z + size, ribbon);
    cell(band + 2, 0, z, x + size, size, z + size, wrap);
  }
}

// A snowman of three stacked blocks in a scarf and hat, facing +x, about
// two metres tall on sixteenth-voxel cells so its face reads from afar.
export function snowman(box: Box): void {
  const cell = lattice(box, 1 / 16);
  const { white: snow } = palette;
  const { dark: coal, orange: carrot } = assetColours.mark;
  cell(-4, 0, -4, 4, 6, 4, snow);
  cell(-3, 6, -3, 3, 10, 3, snow);
  cell(-3, 10, -3, 3, 11, 3, red);
  cell(1, 6, 3, 2, 10, 4, red);
  cell(-2, 11, -2, 2, 15, 2, snow);
  cell(2, 12, -1, 4, 13, 1, carrot);
  for (const z of [-2, 1]) cell(2, 13, z, 3, 14, z + 1, coal);
  for (const y of [7, 9]) cell(3, y, -1, 4, y + 1, 1, coal);
  cell(-3, 15, -3, 3, 16, 3, coal);
  cell(-2, 16, -2, 2, 18, 2, coal);
}
