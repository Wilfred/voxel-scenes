import { assetColours, palette } from "./palette";
import { quarterVoxel } from "./scale";
import { lattice, turned, type Box, type Lattice } from "./voxels";

// A decked hull in quarter-voxel layers up from the keel, from `from` at the stern
// to `to` at the bow. `halfBeam` is its half-width at a station and layer, and
// `sheer` the height of its sides there.
type Hull = {
  from: number;
  to: number;
  top: number;
  deck: number;
  halfBeam: (at: number, layer: number) => number;
  sheer: (at: number) => number;
  paint: number;
  keel: number;
};

export function hull(
  cell: Lattice,
  { from: stern, to: bow, top: highest, deck, halfBeam, sheer, paint, keel }: Hull,
): void {
  for (let layer = -2; layer < highest; layer++)
    for (let from = stern; from < bow;) {
      const w = halfBeam(from + 0.5, layer),
        top = sheer(from);
      let to = from + 1;
      while (to < bow && halfBeam(to + 0.5, layer) === w && sheer(to) === top) to++;
      if (w > 0 && layer < top) {
        const colour = layer < 0 ? keel : paint;
        if (layer < deck - 1 || w === 1) cell(from, layer, -w, to, layer + 1, w, colour);
        else {
          cell(from, layer, -w, to, layer + 1, 1 - w, colour);
          cell(from, layer, w - 1, to, layer + 1, w, colour);
          if (layer === deck - 1) cell(from, layer, 1 - w, to, layer + 1, w - 1, palette.tan);
        }
      }
      from = to;
    }
}

// An orange inflatable, three and a half metres long, with its bow at +x.
function inflatable(cell: Lattice): void {
  const { orange } = assetColours.mark;
  cell(-4, 0, -3, 3, 1.5, -1.5, orange);
  cell(-4, 0, 1.5, 3, 1.5, 3, orange);
  cell(2, 0, -1.5, 3.5, 1.5, 1.5, orange);
  cell(-4, 0, -1.5, 2, 0.5, 1.5, palette.slate);
}

// The inflatable drawn up on the snow.
export function beachedInflatable(box: Box, x: number, y: number, z: number, heading: number): void {
  inflatable(lattice(turned(box, x, y, z, heading), quarterVoxel));
}

// Half the ship's length in voxels, for keeping the water round it clear.
export const shipReach = 23 * quarterVoxel;

// A small ice-strengthened expedition ship, 22 metres long, afloat with its
// waterline at `y` and its bow toward +x before it turns by `heading`. The
// red hull and white upperworks are the usual livery of polar ships.
export function expeditionShip(box: Box, x: number, y: number, z: number, heading: number): void {
  const cell = lattice(turned(box, x, y, z, heading), quarterVoxel);
  const { red, darkRust, white, glass, slate, wood } = palette;
  const { iron, orange } = assetColours.mark;
  const deck = 4;

  hull(cell, {
    from: -22,
    to: 23,
    top: 7,
    deck,
    // The stem rakes forward and the sides flare as they rise, and the stern
    // is rounded.
    halfBeam: (at, layer) => {
      const stem = 16.5 + 0.9 * layer,
        shoulder = 2 + 1.2 * layer;
      const t = Math.max(0, (at - shoulder) / (stem - shoulder));
      if (t >= 1) return 0;
      const stern = at < -21 ? 2 : at < -19 ? 1 : 0;
      return Math.max(1, Math.round(6 * Math.sqrt(1 - t * t)) - stern - (layer < 0 ? 1 : 0));
    },
    // The bulwark steps up toward the bow.
    sheer: at => (at >= 14 ? 7 : at >= 7 ? 6 : 5),
    paint: red,
    keel: darkRust,
  });
  cell(-22, deck, -4, -21, 5, 4, red);

  // The deckhouse, with portholes flush in its sides, and the bridge above it with
  // windows all round and wings out over the sides.
  cell(-6, deck, -4, 9, 8, 4, white);
  for (const side of [-4, 3.5])
    for (const port of [-4, -1, 2, 5]) cell(port, 5.5, side, port + 1, 6.5, side + 0.5, slate);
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
  inflatable((x0, y0, z0, x1, y1, z1, colour) => cell(x0 - 14, y0 + deck, z0, x1 - 14, y1 + deck, z1, colour));
  cell(-9, deck, -0.5, -8, 11, 0.5, iron);
  cell(-17, 10, -0.5, -9, 11, 0.5, iron);
  cell(11, deck, -2, 14, 5, 2, wood);
  cell(16, deck, -0.5, 17, 12, 0.5, orange);
}

// Half the yacht's length in voxels.
export const yachtReach = 16 * quarterVoxel;

// An expedition yacht, 15 metres long, under tan sails, with a stout blue hull
// and a pilothouse to keep watch from out of the wind.
export function expeditionYacht(box: Box, x: number, y: number, z: number, heading: number): void {
  const cell = lattice(turned(box, x, y, z, heading), quarterVoxel);
  const { white, slate, glass, wood, terracotta } = palette;
  const deck = 3;
  hull(cell, {
    from: -15,
    to: 16,
    top: 5,
    deck,
    halfBeam: (at, layer) => {
      const stem = 12.5 + 0.8 * layer;
      const t = Math.max(0, (at + 1) / (stem + 1));
      if (t >= 1) return 0;
      return Math.max(1, Math.round(4 * Math.sqrt(1 - t * t)) - (at < -13 ? 1 : 0) - (layer < 0 ? 1 : 0));
    },
    sheer: at => (at >= 9 ? 5 : 4),
    paint: assetColours.boat.blue,
    keel: slate,
  });
  cell(-15, deck, -2, -14, 4, 2, assetColours.boat.blue);
  cell(-8, deck, -2, 0, 5, 2, white);
  cell(-8, 5, -2, -3, 6.5, 2, glass);
  cell(-8.5, 6.5, -2.5, -2.5, 7, 2.5, white);
  // The mainsail and jib step in to the masthead in rows half a voxel high.
  const mast = 34;
  cell(2, deck, -0.5, 3, mast, 0.5, wood);
  cell(-12, 8, -0.5, 2, 9, 0.5, wood);
  const rows = 12;
  for (let row = 0; row < rows; row++) {
    const y0 = 9 + 2 * row;
    cell(2 - Math.round(13 * (1 - row / rows)), y0, -0.25, 2, y0 + 2, 0.25, terracotta);
    const jib = Math.round(11 * (1 - row / (rows - 1)));
    if (jib > 0) cell(3, y0 - 2, -0.25, 3 + jib, y0, 0.25, terracotta);
  }
}
