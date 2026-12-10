import { voxel } from "./scale";
import { weightedSite, type Field } from "./sites";
import { assetColours, palette } from "./palette";
import { lattice, turned, type Box } from "./voxels";

// Boats are built on half-voxel cells, so a hull
// has planked sides and a seat. Each block gives opposite corners in cells,
// with the bow toward +x; `heading` turns the whole boat about its centre.
function hullLattice(box: Box, x: number, y: number, z: number, heading: number) {
  return lattice(turned(box, x, y, z, heading), voxel / 2);
}

// An open hull, built in runs of columns from the transom to the stem. Each
// entry in `beam` is the half-width of a column; the sides close in toward a
// pointed bow and rise there by one strake.
function hull(cell: ReturnType<typeof hullLattice>, beam: number[], colours: { hull: number; trim: number }) {
  const start = -beam.length / 2;
  for (let i = 0; i < beam.length;) {
    let j = i;
    while (j < beam.length && beam[j] === beam[i]) j++;
    const x0 = start + i,
      x1 = start + j,
      w = beam[i];
    const bow = j === beam.length;
    const top = bow ? 4 : 3;
    if (w > 1) cell(x0, 0, 1 - w, x1, 1, w - 1, palette.wood);
    for (const side of [-1, 1]) {
      const [inner, outer] = side > 0 ? [w - 1, w] : [-w, 1 - w];
      cell(x0, 0, inner, x1, top - 1, outer, colours.hull);
      cell(x0, top - 1, inner, x1, top, outer, colours.trim);
    }
    i = j;
  }
  // The transom closes the stern.
  const w = beam[0];
  cell(start - 1, 0, -w, start, 2, w, colours.hull);
  cell(start - 1, 2, -w, start, 3, w, colours.trim);
}

// A clinker rowing boat about three and a half metres long, with a thwart
// and a pair of oars shipped along the sides.
export function rowingBoat(box: Box, x: number, y: number, z: number, heading = 0) {
  const cell = hullLattice(box, x, y, z, heading);
  hull(cell, [2, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 1], { hull: palette.wood, trim: palette.sawnWood });
  cell(0, 1, -2, 2, 2, 2, palette.sawnWood);
  cell(-5, 1, -2, -3, 2, 2, palette.sawnWood);
  for (const side of [-1, 1]) cell(-3, 2, side * 2 - 1, 3, 2.5, side * 2, palette.sawnWood);
}

// A small sailing dinghy with a single tan sail sheeted along its boom.
export function sailingDinghy(box: Box, x: number, y: number, z: number, heading = 0) {
  const cell = hullLattice(box, x, y, z, heading);
  hull(cell, [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 2, 1, 1], { hull: assetColours.boat.hull, trim: palette.wood });
  cell(1, 1, -2, 3, 2, 2, palette.sawnWood);
  cell(3, 1, -0.5, 4, 26, 0.5, palette.wood);
  cell(-8, 4, -0.5, 3, 5, 0.5, palette.wood);
  // The sail steps in from the boom to the masthead in two-cell steps.
  for (let row = 0; row < 10; row++) {
    const reach = Math.round(11 * (1 - row / 10));
    if (reach <= 0) break;
    cell(3 - reach, 5 + row * 2, -0.25, 3, 7 + row * 2, 0.25, assetColours.boat.sail);
  }
}

export const boats = [
  { name: "Rowing boat", draw: (box: Box) => rowingBoat(box, 0, 0, 0) },
  { name: "Sailing dinghy", draw: (box: Box) => sailingDinghy(box, 0, 0, 0) },
];

// Light open boats ride high, with only the bottom half-cell of the hull
// below the waterline.
const draught = -0.0625;

// Moor a rowing boat by its bow, as a painter at the bow would hold it.
// It ties first to the head of the landing, with the hull lying straight
// out to sea clear of the shore, and otherwise to either side of the deck,
// lying out across the water. It takes the first berth with open water under
// the whole hull and a margin round it. `landing` is the middle of the deck
// and `along` its direction, out from the shore.
export function mooredBoat(box: Box, landing: { x: number; z: number }, along: [number, number], depth: Field) {
  const [dx, dz] = along;
  // The deck reaches 0.75 either side of its middle and 0.5 to each side.
  // The bow reaches 0.75 ahead of the hull's centre, with a hand's breadth
  // between it and the timber.
  const bow = 0.75 + 0.05;
  const berths = [
    { x: landing.x + dx * (0.75 + bow), z: landing.z + dz * (0.75 + bow), outX: dx, outZ: dz },
    ...[1, -1].map(side => ({
      x: landing.x + dx * 0.5 - dz * side * (0.5 + bow),
      z: landing.z + dz * 0.5 + dx * side * (0.5 + bow),
      outX: -dz * side,
      outZ: dx * side,
    })),
  ];
  for (const { x, z, outX, outZ } of berths) {
    const clear = [-1.1, -0.55, 0, 0.55, 0.9].every(t =>
      [-0.65, 0, 0.65].every(s => depth(x + outX * t - outZ * s, z + outZ * t + outX * s) > 0.3),
    );
    if (!clear) continue;
    // The bow lies along +x before the boat turns, and here points back at
    // the deck.
    rowingBoat(box, x, draught, z, Math.atan2(outZ, -outX));
    return { x, z };
  }
}

// Sail a dinghy in open water well clear of the landing and buildings, its
// bow pointing out to sea. `outward` gives the seaward direction at a site,
// `view` favours water the camera sees, in front of the land, and the shore
// stays at least `clearance` away all round.
export function dinghyOffshore(
  box: Box,
  bounds: { left: number; right: number; back: number; front: number },
  depth: Field,
  random: () => number,
  avoid: { x: number; z: number; radius: number }[],
  outward: (x: number, z: number) => [number, number],
  view: Field = () => 1,
  clearance = 6,
) {
  // The dinghy only sails where open water runs well ahead of its bow, a
  // lane two boat-widths across and as long as its clearance, so it never
  // heads for land or ice.
  const lane = clearance;
  const clearAhead = (x: number, z: number, heading: number) => {
    const dx = Math.cos(heading),
      dz = -Math.sin(heading);
    for (let s = 0; s <= lane; s += 0.5)
      for (const side of [-1, 0, 1]) if (depth(x + dx * s - dz * side, z + dz * s + dx * side) < 0.6) return false;
    return true;
  };
  // Headings near the outward bearing, nearest first.
  const turns = (x: number, z: number) => {
    const [dx, dz] = outward(x, z);
    const bearing = Math.atan2(-dz, dx);
    return [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8].map(turn => bearing + turn);
  };
  const site = weightedSite(
    bounds.left,
    bounds.right,
    bounds.back,
    bounds.front,
    0.5,
    (x, z) => {
      if (avoid.some(p => Math.hypot(x - p.x, z - p.z) < p.radius)) return 0;
      for (const dx of [-1.25, 0, 1.25]) for (const dz of [-1.25, 0, 1.25]) if (depth(x + dx, z + dz) < 0.6) return 0;
      for (let k = 0; k < 12; k++) {
        const angle = (k / 12) * Math.PI * 2;
        if (depth(x + clearance * Math.cos(angle), z + clearance * Math.sin(angle)) <= 0) return 0;
      }
      if (!turns(x, z).some(h => clearAhead(x, z, h))) return 0;
      const d = depth(x, z);
      return view(x, z) / (1 + (d - 2.5) ** 2);
    },
    random,
  );
  if (!site) return;
  // The bow lies along +x before the boat turns by its heading.
  const clear = turns(site.x, site.z).filter(h => clearAhead(site.x, site.z, h));
  const heading = clear[Math.floor(random() * Math.min(3, clear.length))];
  sailingDinghy(box, site.x, draught, site.z, heading);
  return site;
}
