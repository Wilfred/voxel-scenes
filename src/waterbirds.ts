import { voxel } from "./scale";
import { weightedSite, type Field } from "./sites";
import { assetColours, palette } from "./palette";
import { lattice, turned, type Box } from "./voxels";

export function addBird(
  box: Box,
  x: number,
  z: number,
  heading: number,
  species: "gull" | "drake" | "hen" | "flying gull",
  altitude = 0,
) {
  // The body sits partly below the waterline. Each part follows the same local X axis.
  const bird = turned(box, x, altitude, z, heading);
  const scale = 0.5;
  function part(forward: number, y: number, length: number, height: number, width: number, color: number, side = 0) {
    bird(scale * forward, scale * y, scale * side, length * scale, height * scale, width * scale, color);
  }
  if (species === "flying gull") {
    // Each wing is a single flat span with a dark tip.
    part(0, 0, 0.75, 0.25, 0.25, assetColours.mark.white);
    part(0.3125, 0.125, 0.25, 0.25, 0.25, assetColours.mark.white);
    part(0.5, 0.125, 0.125, 0.125, 0.125, palette.yellow);
    for (const side of [-1, 1]) {
      part(0, 0.0625, 0.375, 0.125, 0.625, assetColours.gull.wing, side * 0.4375);
      part(-0.0625, 0.0625, 0.25, 0.125, 0.25, assetColours.mark.iron, side * 0.875);
    }
    return;
  }
  if (species === "gull") {
    part(0, 0.0625, 0.75, 0.25, 0.375, assetColours.mark.white);
    part(-0.0625, 0.1875, 0.375, 0.125, 0.375, assetColours.gull.wing);
    part(-0.3125, 0.1875, 0.125, 0.125, 0.25, assetColours.mark.iron);
    part(0.25, 0.3125, 0.25, 0.25, 0.25, assetColours.mark.white);
    part(0.4375, 0.3125, 0.125, 0.125, 0.125, palette.yellow);
    return;
  }
  const drake = species === "drake";
  const cell = lattice(bird, voxel / 4);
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
  radius = 4,
  // Gulls float in a loose raft along the shore, clear of these points.
  gulls?: { avoid: { x: number; z: number }[] },
  // The height of the water surface the birds float on.
  level = 0,
) {
  const placed: { x: number; z: number }[] = [];
  for (let i = 0; i < (gulls ? 6 : 3); i++) {
    // Pick the first bird by habitat, then keep companions within swimming
    // distance.
    const centre = placed[0] ?? { x, z };
    const reach = i === 0 ? radius : 3;
    const site = weightedSite(
      centre.x - reach,
      centre.x + reach,
      centre.z - reach,
      centre.z + reach,
      0.5,
      (cx, cz) => {
        if (placed.some(p => Math.hypot(cx - p.x, cz - p.z) < 0.85)) return 0;
        // Gulls rest in the shallows near the shore; ducks swim out on open
        // water, clear of the bank.
        const clearance = gulls ? 0.3 : 0.6;
        for (const dx of [-clearance, clearance])
          for (const dz of [-clearance, clearance]) if (depth(cx + dx, cz + dz) < (gulls ? 0.25 : 0.5)) return 0;
        if (gulls) {
          if (gulls.avoid.some(p => Math.hypot(cx - p.x, cz - p.z) < 4)) return 0;
          const shallow = 1 / (1 + (depth(cx, cz) - 0.75) ** 2);
          return 0.02 + shallow * shallow;
        }
        // Count open water on a ring around the site, so ducks favour the
        // middle of a pond yet can still use a narrow stream.
        let open = 0;
        for (let k = 0; k < 8; k++) {
          const angle = (k / 8) * Math.PI * 2;
          if (depth(cx + 2 * Math.cos(angle), cz + 2 * Math.sin(angle)) >= 0.5) open++;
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
// its dark knob need quarter-voxel detail.
export const swan = (box: Box) => {
  const cell = lattice(box, voxel / 4);
  cell(-6, -1, -3, 4, 3, 3, palette.white);
  cell(-8, 3, -2, -4, 5, 2, palette.white);
  cell(2, 3, -1, 4, 9, 1, palette.white);
  cell(2, 9, -1, 6, 11, 1, palette.white);
  cell(6, 9, -1, 8, 10, 1, assetColours.mark.orange);
  cell(6, 10, -1, 7, 11, 1, assetColours.mark.dark);
};

// A pair of swans on open water within `radius` of a point, side
// by side and facing the same way, clear of the `avoid` points (the ducks).
export function swanPair(
  box: Box,
  x: number,
  z: number,
  depth: Field,
  random: () => number,
  radius: number,
  avoid: { x: number; z: number }[],
) {
  const site = weightedSite(
    x - radius,
    x + radius,
    z - radius,
    z + radius,
    0.5,
    (cx, cz) => {
      if (avoid.some(p => Math.hypot(cx - p.x, cz - p.z) < 2.5)) return 0;
      // Both swans need clear water round them, and the pair favours the
      // middle of the pond.
      let near = 0,
        far = 0;
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2;
        for (const r of [1, 2.5]) if (depth(cx + r * Math.cos(angle), cz + r * Math.sin(angle)) >= 0.5) near++;
        for (const r of [4, 6]) if (depth(cx + r * Math.cos(angle), cz + r * Math.sin(angle)) >= 0.5) far++;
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
  swan(turned(box, site.x - 0.75 * ax + 1.1 * az, 0, site.z - 0.75 * az - 1.1 * ax, heading + 0.2));
}

// Gulls fly high over open land, where they show white against the grass.
// `habitat` weighs each site; birds keep well apart so they spread across
// the scene.
export function gullsInFlight(
  box: Box,
  bounds: { left: number; right: number; back: number; front: number },
  ground: Field,
  habitat: Field,
  random: () => number,
  count: number,
) {
  const placed: { x: number; z: number }[] = [];
  for (let i = 0; i < count; i++) {
    const site = weightedSite(
      bounds.left,
      bounds.right,
      bounds.back,
      bounds.front,
      1,
      (x, z) => (placed.some(p => Math.hypot(x - p.x, z - p.z) < 10) ? 0 : habitat(x, z)),
      random,
    );
    if (!site) return;
    placed.push(site);
    // Fly well clear of the tallest crowns.
    const altitude = Math.max(0, ground(site.x, site.z)) + 6 + random();
    addBird(box, site.x, site.z, random() * Math.PI * 2, "flying gull", altitude);
  }
}
