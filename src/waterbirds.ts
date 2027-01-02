import type { Cell } from "./cells";
import { weightedSite, type Field, type Search } from "./sites";
import { assetColours, palette } from "./palette";
import { lattice, turned, type Box } from "./voxels";

export function addBird(
  box: Box,
  x: number,
  z: number,
  heading: number,
  species: "gull" | "drake" | "hen" | "flying gull",
  altitude = 0,
): void {
  // The body sits partly below the waterline.
  const bird = turned(box, x, altitude, z, heading);
  function part(forward: number, y: number, length: number, height: number, width: number, color: number, side = 0) {
    bird(0.5 * forward, 0.5 * y, 0.5 * side, 0.5 * length, 0.5 * height, 0.5 * width, color);
  }
  if (species === "flying gull") {
    // Each wing is a single flat span with a dark tip.
    part(0, 0, 1.5, 0.5, 0.5, assetColours.mark.white);
    part(0.625, 0.25, 0.5, 0.5, 0.5, assetColours.mark.white);
    part(1, 0.25, 0.25, 0.25, 0.25, palette.yellow);
    for (const side of [-1, 1]) {
      part(0, 0.125, 0.75, 0.25, 1.25, assetColours.gull.wing, side * 0.875);
      part(-0.125, 0.125, 0.5, 0.25, 0.5, assetColours.mark.iron, side * 1.75);
    }
    return;
  }
  if (species === "gull") {
    part(0, 0.125, 1.5, 0.5, 0.75, assetColours.mark.white);
    part(-0.125, 0.375, 0.75, 0.25, 0.75, assetColours.gull.wing);
    part(-0.625, 0.375, 0.25, 0.25, 0.5, assetColours.mark.iron);
    part(0.5, 0.625, 0.5, 0.5, 0.5, assetColours.mark.white);
    part(0.875, 0.625, 0.25, 0.25, 0.25, palette.yellow);
    return;
  }
  const drake = species === "drake";
  const cell = lattice(bird, 1 / 8);
  cell(-3, -0.5, -1.5, 3, 1.5, 1.5, drake ? palette.beige : palette.tan);
  cell(-3, 1.5, -1.5, 1, 2.5, 1.5, palette.wood);
  // Lift the head one cell above the folded wings. Only the drake has a white collar.
  cell(1, 1.5, -1, 3, 2.5, 1, drake ? palette.white : palette.soil);
  cell(1, 2.5, -1, 3, 4.5, 1, drake ? palette.darkGreen : palette.soil);
  cell(3, 2.5, -1, 4, 3.5, 1, palette.yellow);
}

export function waterfowl(
  box: Box,
  x: number,
  z: number,
  heading: number,
  depth: Field,
  random: () => number,
  radius = 8,
  // Gulls float in a loose raft along the shore, clear of these points.
  gulls?: { avoid: Cell[] },
  // The height of the water surface the birds float on.
  level = 0,
): Cell[] {
  const placed: Cell[] = [];
  for (let i = 0; i < (gulls ? 6 : 3); i++) {
    // Pick the first bird by habitat, then keep companions within swimming
    // distance.
    const centre = placed[0] ?? { x, z };
    const reach = i === 0 ? radius : 6;
    const site = weightedSite(
      centre.x - reach,
      centre.x + reach,
      centre.z - reach,
      centre.z + reach,
      1,
      (cx, cz) => {
        if (placed.some(p => Math.hypot(cx - p.x, cz - p.z) < 1.7)) return 0;
        // Gulls rest in the shallows near the shore; ducks swim out on open
        // water, clear of the bank.
        const clearance = gulls ? 0.6 : 1.2;
        for (const dx of [-clearance, clearance])
          for (const dz of [-clearance, clearance]) if (depth(cx + dx, cz + dz) < (gulls ? 0.5 : 1)) return 0;
        if (gulls) {
          if (gulls.avoid.some(p => Math.hypot(cx - p.x, cz - p.z) < 8)) return 0;
          const shallow = 4 / (4 + (depth(cx, cz) - 1.5) ** 2);
          return 0.02 + shallow * shallow;
        }
        // Count open water on a ring around the site, so ducks favour the
        // middle of a pond yet can still use a narrow stream.
        let open = 0;
        for (let k = 0; k < 8; k++) {
          const angle = (k / 8) * Math.PI * 2;
          if (depth(cx + 4 * Math.cos(angle), cz + 4 * Math.sin(angle)) >= 1) open++;
        }
        return 0.02 + (open / 8) ** 4;
      },
      random,
    );
    if (!site) continue;
    placed.push(site);
    // Resting gulls all face into the wind, which carries the chimney smoke
    // toward +x; ducks paddle about in any direction.
    const turn = (random() - 0.5) * (gulls ? 0.5 : 1.5);
    addBird(box, site.x, site.z, (gulls ? Math.PI : heading) + turn, gulls ? "gull" : i % 2 ? "hen" : "drake", level);
  }
  return placed;
}

// A straight neck and a single raised tail step. Only the bill and
// its dark knob need eighth-voxel detail.
export function swan(box: Box): void {
  const cell = lattice(box, 1 / 8);
  cell(-6, -1, -3, 4, 3, 3, palette.white);
  cell(-8, 3, -2, -4, 5, 2, palette.white);
  cell(2, 3, -1, 4, 9, 1, palette.white);
  cell(2, 9, -1, 6, 11, 1, palette.white);
  cell(6, 9, -1, 8, 10, 1, assetColours.mark.orange);
  cell(6, 10, -1, 7, 11, 1, assetColours.mark.dark);
}

// A pair of swans on open water within `radius` of a point, side
// by side and facing the same way, clear of the `avoid` points (the ducks).
export function swanPair(
  box: Box,
  x: number,
  z: number,
  depth: Field,
  random: () => number,
  radius: number,
  avoid: Cell[],
): void {
  const site = weightedSite(
    x - radius,
    x + radius,
    z - radius,
    z + radius,
    1,
    (cx, cz) => {
      if (avoid.some(p => Math.hypot(cx - p.x, cz - p.z) < 5)) return 0;
      // Both swans need clear water round them, and the pair favours the
      // middle of the pond.
      let near = 0,
        far = 0;
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2;
        for (const r of [2, 5]) if (depth(cx + r * Math.cos(angle), cz + r * Math.sin(angle)) >= 1) near++;
        for (const r of [8, 12]) if (depth(cx + r * Math.cos(angle), cz + r * Math.sin(angle)) >= 1) far++;
      }
      return near === 16 ? 0.02 + (far / 16) ** 4 : 0;
    },
    random,
  );
  if (!site) return;
  const heading = random() * Math.PI * 2;
  // The mate swims a little behind and to one side.
  const [ax, az] = [Math.cos(heading), -Math.sin(heading)];
  swan(turned(box, site.x, 0, site.z, heading));
  swan(turned(box, site.x - 1.5 * ax + 2.2 * az, 0, site.z - 1.5 * az - 2.2 * ax, heading + 0.2));
}

// Gulls fly high over open land, where they show white against the grass.
// `habitat` weighs each site; birds keep well apart so they spread across
// the scene.
export function gullsInFlight(
  box: Box,
  bounds: Search,
  ground: Field,
  habitat: Field,
  random: () => number,
  count: number,
): void {
  const placed: Cell[] = [];
  for (let i = 0; i < count; i++) {
    const site = weightedSite(
      bounds.left,
      bounds.right,
      bounds.back,
      bounds.front,
      2,
      (x, z) => (placed.some(p => Math.hypot(x - p.x, z - p.z) < 20) ? 0 : habitat(x, z)),
      random,
    );
    if (!site) return;
    placed.push(site);
    // Fly well clear of the tallest crowns.
    const altitude = Math.max(0, ground(site.x, site.z)) + 12 + 2 * random();
    addBird(box, site.x, site.z, random() * Math.PI * 2, "flying gull", altitude);
  }
}
