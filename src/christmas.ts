import { palette } from "./palette";
import { constructionVoxel as treeVoxel } from "./scale";
import { lattice, type Box } from "./voxels";

const { red, gold, lights } = palette.christmas;

// A tall, decorated fir: even tiers tapering to a leader, snow on each tier,
// a string of lights round every tier and a gold star on top. Lights and the
// star go to `glow`, drawn unlit so they shine at dusk. About six metres
// tall, as tall as the cottage ridge.
export function christmasTree(box: Box, glow: Box) {
  const v = treeVoxel;
  box(0, v, 0, v, 2 * v, v, palette.wood);
  let base = 2 * v;
  const widths = [9, 7, 5, 3];
  widths.forEach((width, tier) => {
    const height = 2 * v;
    const y = base + height / 2;
    // Round each tier's corners by one voxel.
    box(0, y, 0, width * v, height, (width - 2) * v, palette.green.pine);
    box(0, y, 0, (width - 2) * v, height, width * v, palette.green.pine);
    box(0, base + height + v / 4, 0, (width - 2) * v, v / 2, (width - 2) * v, palette.ground.snow);
    // Lights along each face, alternating colours round the tree.
    const reach = (width * v) / 2 + v / 8;
    let i = tier;
    for (let along = -(width - 3) / 2; along <= (width - 3) / 2; along += 2) {
      for (const [fx, fz] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ]) {
        const colour = lights[i++ % lights.length];
        const drop = (i % 2) * v;
        glow(fx * reach + fz * along * v, y - drop, fz * reach - fx * along * v, v / 2, v / 2, v / 2, colour);
      }
    }
    base += height;
  });
  box(0, base + v / 2, 0, v, v, v, palette.green.pine);
  const star = base + 2 * v;
  glow(0, star, 0, v / 2, 3 * (v / 2), v / 2, gold);
  glow(0, star, 0, 3 * (v / 2), v / 2, v / 2, gold);
  glow(0, star, 0, v / 2, v / 2, 3 * (v / 2), gold);
  // Presents wrapped in red and gold on the snow in front of the tree.
  for (const [x, z, size, wrap, ribbon] of [
    [-0.25, 1.4, 0.375, red, gold],
    [0.25, 1.45, 0.25, gold, red],
    [0.6, 1.25, 0.3125, red, gold],
  ] as const) {
    box(x, size / 2, z, size, size, size, wrap);
    box(x, size / 2 + 0.01, z, size / 4, size + 0.02, size + 0.02, ribbon);
  }
}

// A snowman of three stacked blocks in a scarf and hat, facing +x, about
// two metres tall on eighth-metre cells so its face reads from afar.
export function snowman(box: Box) {
  const cell = lattice(box, 1 / 16);
  const { snow } = palette.ground;
  const { coal, carrot } = palette.christmas;
  cell(-4, 0, -4, 4, 6, 4, snow);
  cell(-3, 6, -3, 3, 10, 3, snow);
  cell(-3, 10, -3, 3, 11, 3, red);
  cell(1, 6, 3, 2, 10, 4, red);
  cell(-2, 11, -2, 2, 15, 2, snow);
  cell(2, 12, -0.5, 4, 13, 0.5, carrot);
  for (const z of [-1.5, 0.5]) cell(2, 13, z, 2.5, 14, z + 1, coal);
  for (const y of [7, 8.5]) cell(3, y, -0.5, 3.5, y + 1, 0.5, coal);
  cell(-3, 15, -3, 3, 15.5, 3, coal);
  cell(-2, 15.5, -2, 2, 17, 2, coal);
}

// A holly wreath for a door, facing +z, centred on a point of the door's
// face: a ring of half-course greenery with a red bow at its foot.
export function wreath(box: Box, x: number, y: number, z: number) {
  const c = treeVoxel / 2;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      if (i || j) box(x + i * c, y + j * c, z + c / 4, c, c, c / 2, j === -1 && i === 0 ? red : palette.green.pine);
}
