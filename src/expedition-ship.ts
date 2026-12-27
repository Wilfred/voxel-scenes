import { assetColours, palette } from "./palette";
import { voxel } from "./scale";
import { lattice, turned, type Box } from "./voxels";

// Half the ship's length in scene units, for keeping the water round it clear.
export const shipReach = 23 * voxel;

// A small ice-strengthened expedition ship, 22 metres long, afloat with its
// waterline at `y` and its bow toward +x before it turns by `heading`. The
// red hull and white upperworks are the usual livery of polar ships.
export function expeditionShip(box: Box, x: number, y: number, z: number, heading: number) {
  const cell = lattice(turned(box, x, y, z, heading), voxel);
  const { red, darkRust, white, tan, glass, slate, wood } = palette;
  const { iron, orange } = assetColours.mark;
  const deck = 4;

  // The half-beam at a station along the hull. The stem rakes forward and the
  // sides flare as they rise, and the stern is rounded.
  const halfBeam = (at: number, layer: number) => {
    const stem = 16.5 + 0.9 * layer,
      shoulder = 2 + 1.2 * layer;
    const t = Math.max(0, (at - shoulder) / (stem - shoulder));
    if (t >= 1) return 0;
    const stern = at < -21 ? 2 : at < -19 ? 1 : 0;
    return Math.max(1, Math.round(6 * Math.sqrt(1 - t * t)) - stern - (layer < 0 ? 1 : 0));
  };
  // The bulwark steps up toward the bow.
  const sheer = (at: number) => (at >= 14 ? 7 : at >= 7 ? 6 : 5);
  for (let layer = -2; layer < 7; layer++)
    for (let from = -22; from < 23;) {
      const w = halfBeam(from + 0.5, layer),
        top = sheer(from);
      let to = from + 1;
      while (to < 23 && halfBeam(to + 0.5, layer) === w && sheer(to) === top) to++;
      const planked = layer < deck - 1;
      if (w > 0 && layer < top) {
        const paint = layer < 0 ? darkRust : red;
        if (planked || w === 1) cell(from, layer, -w, to, layer + 1, w, paint);
        else {
          cell(from, layer, -w, to, layer + 1, 1 - w, paint);
          cell(from, layer, w - 1, to, layer + 1, w, paint);
          if (layer === deck - 1) cell(from, layer, 1 - w, to, layer + 1, w - 1, tan);
        }
      }
      from = to;
    }
  cell(-22, deck, -4, -21, 5, 4, red);

  // The deckhouse, with a row of portholes, and the bridge above it with
  // windows all round and wings out over the sides.
  cell(-6, deck, -4, 9, 8, 4, white);
  for (const side of [-4.25, 4])
    for (const port of [-4, -1, 2, 5]) cell(port, 5.5, side, port + 1, 6.5, side + 0.25, slate);
  cell(-7, 8, -5, 10, 8.5, 5, white);
  cell(2, 8.5, -4, 8, 9.5, 4, white);
  cell(2, 9.5, -4, 8, 11, 4, glass);
  for (const pillar of [2, 7.5])
    for (const side of [-4, 3.5]) cell(pillar, 9.5, side, pillar + 0.5, 11, side + 0.5, white);
  cell(1.5, 11, -5, 8.5, 12, 5, white);
  // The funnel stands aft of the bridge, and the mast on its roof.
  cell(-4, 8.5, -1.5, -1, 13, 1.5, red);
  cell(-4, 13, -1.5, -1, 14, 1.5, slate);
  cell(3, 12, -0.5, 4, 21, 0.5, orange);
  cell(3, 17, -3, 4, 17.5, 3, orange);
  cell(2.5, 14, -1.5, 5, 14.5, 1.5, white);

  // An orange inflatable rides on the after deck under a crane, and a hatch
  // and foremast stand on the foredeck.
  cell(-18, deck, -3, -11, 5.5, -1.5, orange);
  cell(-18, deck, 1.5, -11, 5.5, 3, orange);
  cell(-12, deck, -1.5, -10.5, 5.5, 1.5, orange);
  cell(-18, deck, -1.5, -12, 4.5, 1.5, slate);
  cell(-9, deck, -0.5, -8, 11, 0.5, iron);
  cell(-17, 10, -0.5, -9, 11, 0.5, iron);
  cell(11, deck, -2, 14, 5, 2, wood);
  cell(16, deck, -0.5, 17, 12, 0.5, orange);
}
