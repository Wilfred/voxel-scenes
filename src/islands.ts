import { tropicalGrove, type Species } from "./trees";

// The outline and planting of one kind of island. Heights are in world
// units on the island's half-unit terrain lattice; zero is sea level.
export type IslandShape = {
  // World units per unit of the outline, in which the island's shape,
  // cove and search area are drawn.
  scale: number;
  // A seeded angle that varies the coastline and the seabed patches.
  phase: number;
  height: (x: number, z: number) => number;
  // A sheltered water point, in scale units, that the cottage stairs should reach.
  cove: { x: number; z: number };
  // The area to search for a cottage terrace, in world units.
  search: { left: number; right: number; back: number; front: number };
  // An extra cost for a cottage terrace, such as distance from a headland.
  siteBias: (x: number, z: number) => number;
  // The chance of a tree in a grass or sand cell, and which kind grows there,
  // given its distance from the cottage. A design is named when the kind of
  // tree depends on its role rather than the seed.
  density: (x: number, z: number, h: number) => number;
  tree: (x: number, z: number, h: number, home: number) => { species: Species; design?: number };
  // Whether trees also grow from the beach, as palms do.
  beachTrees: boolean;
  // Where a dinghy sails, as a weight: outside the reef but near enough
  // to keep the island and boat together in the frame.
  sailing?: (x: number, z: number) => number;
  // Snow lies on level rock, sea ice floats offshore and penguins stand on both.
  polar?: boolean;
};

export type IslandKind = "crescent" | "tropical" | "isles" | "skerries";

const unit = 0.5;

type Ellipse = { x: number; z: number; rx: number; rz: number; turn: number };

// The normalised radius of a point in a turned ellipse, and its angle
// around it.
function inEllipse(e: Ellipse, x: number, z: number) {
  const c = Math.cos(e.turn),
    s = Math.sin(e.turn);
  const u = (x - e.x) * c + (z - e.z) * s,
    v = (z - e.z) * c - (x - e.x) * s;
  return { r: Math.hypot(u / e.rx, v / e.rz), angle: Math.atan2(v / e.rz, u / e.rx) };
}

// One unit of the outline spans two scene units before voxel density is applied.
export function islandShape(
  kind: IslandKind,
  random: () => number,
  density: number,
  relief: (x: number, z: number) => number,
): IslandShape {
  const phase = random() * Math.PI * 2;
  return { crescent, tropical, isles, skerries }[kind](random, phase, 2 * density, relief);
}

// A crescent bay sheltered by a long western arm, with a wooded ridge
// behind it and the cottage on the headland across the bay.
function crescent(
  random: () => number,
  phase: number,
  scale: number,
  relief: (x: number, z: number) => number,
): IslandShape {
  const bayX = 1 + random() * 2;
  const bayZ = 5 + random() * 1.5;
  const bayWidth = 8 + random() * 2;
  const ridgeX = -10 - random() * 2;
  const headlandX = Math.round((bayX - bayWidth * 0.9) * scale);
  return {
    phase,
    scale,
    height(worldX, worldZ) {
      const x = worldX / scale,
        z = worldZ / scale;
      // Offset the bay toward the eastern tip to leave a longer western arm.
      const angle = Math.atan2(z / 12, x / 17);
      const edge = 1 + 0.055 * Math.sin(3 * angle + phase) + 0.04 * Math.cos(5 * angle - phase);
      const outer = (edge - Math.hypot(x / 17, (z + 0.2 * x) / 12)) * 12;
      const inner = (Math.hypot((x - bayX) / bayWidth, (z - bayZ) / 10) - 1) * 9;
      const inland = Math.min(outer, inner);
      const ridge = Math.exp(-((x - ridgeX) ** 2 / 36 + (z + 1) ** 2 / 68));
      return Math.floor((inland * (0.7 + 1.55 * ridge + 0.6 * relief(worldX, worldZ))) / unit) * unit;
    },
    cove: { x: bayX, z: bayZ },
    search: {
      left: headlandX - 4 * scale,
      right: headlandX + 3 * scale,
      back: -Math.ceil(10 * scale),
      front: 5 * scale,
    },
    siteBias: x => Math.abs(x - headlandX) * 0.15,
    density(x, z, h) {
      const grove = (1 + Math.sin(x * 0.8 + phase) * Math.cos(z * 0.6)) / 2;
      // Palms stand more sparsely along the beach than in the woods above it.
      return (x < -6 ? 0.1 : 0.055) * grove * (h < 1 ? 0.5 : 1);
    },
    tree: tropicalGrove(relief),
    beachTrees: true,
  };
}
// A high wooded island inside a barrier reef, as around Bora Bora or
// Maupiti. The sea has drowned a valley's mouth, leaving a bay that opens
// toward the front. The trade wind blows toward +x, carrying the chimney
// smoke, and piles sand into a palm-covered motu on the windward reef. The
// pass opens on the sheltered side. The seed sets the island's size, its bay
// and how far it sits within the reef.
function tropical(
  random: () => number,
  phase: number,
  scale: number,
  relief: (x: number, z: number) => number,
): IslandShape {
  const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
  const circular = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  // The reef ring, kept inside the rectangular model's frame.
  const reef = { rx: 12 + random() * 3.5, rz: 8 + random() * 2.2, x: 0, z: 0 };
  reef.x = (random() - 0.5) * 2 * (15.5 - reef.rx);
  reef.z = (random() - 0.5) * 2 * (10.5 - reef.rz);
  // The bay, and most of the lagoon beyond it, open toward the front.
  const open = Math.PI / 2 + (random() - 0.5) * 1.2;
  const openX = Math.cos(open),
    openZ = Math.sin(open);
  // The island stands between the middle of the reef and its back edge.
  const back = 0.3 + random() * 0.35;
  const main = {
    x: 0,
    z: 0,
    rx: 6.5 + random() * 3,
    rz: 4.5 + random() * 1.5,
    // The long axis lies across the opening, so the shores curl round the bay.
    turn: open - Math.PI / 2 + (random() - 0.5) * 0.5,
    top: 6 + random() * 3,
  };
  main.x = clamp(reef.x - openX * reef.rx * back, 16 - main.rx);
  main.z = clamp(reef.z - openZ * reef.rz * back, 11 - main.rx * 0.8);
  const reach = 0.35 + random() * 0.3;
  const mouth = Math.hypot(openX * main.rx, openZ * main.rz);
  const bay = {
    x: main.x + openX * mouth * (1.05 - reach / 2),
    z: main.z + openZ * mouth * (1.05 - reach / 2),
    rx: (mouth * reach) / 2 + 1,
    rz: main.rx * (0.25 + random() * 0.15),
    turn: open,
  };
  const ringRadius = (x: number, z: number) => Math.hypot((x - reef.x) / reef.rx, (z - reef.z) / reef.rz);
  const ringAngle = (x: number, z: number) => Math.atan2((z - reef.z) / reef.rz, (x - reef.x) / reef.rx);
  // Where a line from the summit meets the reef.
  function reefPoint(angle: number) {
    let t = 0;
    while (t < 40 && ringRadius(main.x + t * Math.cos(angle), main.z + t * Math.sin(angle)) < 1) t += 0.25;
    return { x: main.x + t * Math.cos(angle), z: main.z + t * Math.sin(angle) };
  }
  // The pass opens on the leeward reef, toward the front.
  const pass = reefPoint(0.2 + random() * 0.7);
  const passAngle = ringAngle(pass.x, pass.z);
  // The motu lies on the windward reef.
  const motuAt = reefPoint(Math.PI + (random() - 0.5) * 1.2);
  const islet = { angle: ringAngle(motuAt.x, motuAt.z), size: 1 + random() };
  const extent = (axis: "x" | "z", sign: number) => (sign * main[axis] + Math.max(main.rx, main.rz)) * sign * scale;
  return {
    phase,
    scale,
    height(worldX, worldZ) {
      const x = worldX / scale,
        z = worldZ / scale;
      const rough = relief(worldX, worldZ);
      // A sandy shelf rings the island before the land rises in a dome. It
      // falls steeply below the water.
      const { r: fromCentre, angle: around } = inEllipse(main, x, z);
      const shore = 1 + 0.06 * Math.sin(3 * around + phase) + 0.04 * Math.cos(5 * around - phase);
      const f = shore - fromCentre;
      const rise = Math.max(0, f - 0.08);
      const dome = (rise * (1.4 + main.top * (1 + 0.5 * rough))) / (0.35 + rise);
      let land = f > 0 ? Math.min(0.75, f * 12) + dome : f * 9;
      const inBay = inEllipse(bay, x, z).r;
      land = Math.min(land, (inBay - 1) * (inBay > 1 ? 5 : 9));

      const angle = ringAngle(x, z);
      const edge = 1 + 0.03 * Math.sin(3 * angle + phase) + 0.02 * Math.cos(5 * angle - phase);
      const r = ringRadius(x, z) / edge;
      // The reef stands just awash on the leeward side and rises into a sand
      // bar toward the windward motu.
      const windward = 0.5 - 0.5 * Math.cos(angle);
      const width = 0.1;
      const band = 1 - Math.abs(r - 1) / width;
      const channel = Math.exp(-(circular(angle, passAngle) ** 2) / 0.02);
      const motu = Math.exp(-(circular(angle, islet.angle) ** 2) / 0.08) * islet.size;
      const crest = 0.3 + 0.7 * windward + motu + 0.2 * rough;
      // The pass stays deep enough for a boat however high the reef beside it.
      let water = Math.min(band > 0 ? band * crest - 0.4 : -Infinity, 8 * (1 - channel) - 2.5);
      // Outside the rim the reef falls steeply to the ocean floor.
      if (r > 1) water = Math.min(water, (1 + 0.5 * width - r) * 30);
      // The lagoon has an even sandy floor that deepens toward the pass.
      else water = Math.max(water, -1.5 - 1.6 * channel * Math.max(0, (r - 0.7) / 0.3));
      return Math.floor(Math.max(land, water) / unit) * unit;
    },
    cove: { x: bay.x, z: bay.z },
    search: {
      left: extent("x", -1),
      right: extent("x", 1),
      back: extent("z", -1),
      front: extent("z", 1),
    },
    // Favour a site looking across the bay toward the pass.
    siteBias: (x, z) => 0.1 * Math.hypot(x / scale - pass.x, z / scale - pass.z),
    density(x, z, h) {
      // Palms line the beaches and the reef; broadleaves crowd the hills.
      const grove = (1 + Math.sin(x * 0.7 + phase) * Math.cos(z * 0.55)) / 2;
      return h < 1 ? 0.05 * grove : h < 2.5 ? 0.08 * grove : 0.13 * grove;
    },
    tree: tropicalGrove(relief),
    beachTrees: true,
    sailing(worldX, worldZ) {
      const r = ringRadius(worldX / scale, worldZ / scale);
      return r > 1.1 && r < 1.4 ? 1 : 0;
    },
  };
}

// A chain of wooded islands along a drowned ridge, as on a sunken coast
// such as Dalmatia's: each island is drawn out along the ridge, the largest
// with the cottage, and sounds of open water lie between them. Softer rock
// has weathered into coves between headlands. The seed sets the ridge's
// bearing and bend and the islands strung along it, and sometimes joins the
// largest to its neighbour with a sand spit.
function isles(
  random: () => number,
  phase: number,
  scale: number,
  relief: (x: number, z: number) => number,
): IslandShape {
  // The ridge runs across the frame or diagonally, bowed into an arc that
  // shelters a sound on one side.
  const bearing = (random() - 0.5) * 1.3;
  const bend = (random() < 0.5 ? -1 : 1) * (5 + random() * 8);
  const along = { x: Math.cos(bearing), z: Math.sin(bearing) };
  const across = { x: -along.z, z: along.x };
  const count = 3 + Math.floor(random() * 2.5);
  const mainIndex = Math.floor(random() * count);
  type Isle = Ellipse & { top: number; s: number };
  const isles: Isle[] = [];
  let s = 0;
  for (let i = 0; i < count; i++) {
    const main = i === mainIndex;
    const rx = main ? 7 + random() * 2.5 : 2.5 + random() * 3.5;
    const rz = main ? 3.8 + random() * 1.4 : rx * (0.4 + random() * 0.3);
    if (i > 0) s += isles[i - 1].rx + rx + 0.6 + random() * 1.6;
    isles.push({
      x: 0,
      z: 0,
      rx,
      rz,
      turn: 0,
      s,
      // Some islets are bare skerries barely clear of the water.
      top: main ? 7 + random() * 2 : random() < 0.25 ? 0.5 + random() : 2 + random() * 4,
    });
  }
  // Lay the islands along the bowed ridge, centred, then shrink the chain if
  // it would leave the rectangular model's frame.
  const length = s;
  for (const isle of isles) {
    const t = length ? isle.s / length - 0.5 : 0;
    const offset = bend * (1 - 4 * t * t) + (random() - 0.5) * 2;
    isle.x = along.x * isle.s - (along.x * length) / 2 + across.x * (offset - bend / 2);
    isle.z = along.z * isle.s - (along.z * length) / 2 + across.z * (offset - bend / 2);
    // Each island follows the ridge's local direction.
    isle.turn = bearing + Math.atan((-8 * bend * t) / Math.max(length, 1)) + (random() - 0.5) * 0.4;
  }
  const reachX = Math.max(...isles.map(i => Math.abs(i.x) + i.rx));
  const reachZ = Math.max(...isles.map(i => Math.abs(i.z) + i.rx * 0.7));
  const fit = Math.min(1.3, 16.5 / reachX, 11.5 / reachZ);
  for (const isle of isles) {
    isle.x *= fit;
    isle.z *= fit;
    isle.rx *= fit;
    isle.rz *= fit;
  }
  const main = isles[mainIndex];
  const neighbour = isles[mainIndex + (mainIndex === count - 1 || (mainIndex > 0 && random() < 0.5) ? -1 : 1)];
  const joined = random() < 0.6;
  function spit(x: number, z: number) {
    const dx = neighbour.x - main.x,
      dz = neighbour.z - main.z;
    const t = Math.max(0, Math.min(1, ((x - main.x) * dx + (z - main.z) * dz) / (dx * dx + dz * dz)));
    const curve = Math.sin(t * Math.PI) * 1.5;
    const px = main.x + dx * t - (dz / Math.hypot(dx, dz)) * curve,
      pz = main.z + dz * t + (dx / Math.hypot(dx, dz)) * curve;
    // The bar shelves gently, then drops away like the islands' shores.
    const d = Math.hypot(x - px, z - pz);
    return 0.9 - d * 0.45 - Math.max(0, d - 2) * 4;
  }
  return {
    phase,
    scale,
    height(worldX, worldZ) {
      const x = worldX / scale,
        z = worldZ / scale;
      const rough = relief(worldX, worldZ);
      // Weathering cuts coves into the softer rock and leaves headlands.
      const coves = relief(2.2 * worldX + 137, 2.2 * worldZ - 59);
      let h = -Infinity;
      for (const isle of isles) {
        const { r, angle } = inEllipse(isle, x, z);
        const edge = 1 + 0.06 * Math.sin(3 * angle + phase + isle.x) + 0.04 * Math.cos(5 * angle - phase);
        const f = edge - r + (0.45 * coves) / Math.max(1, isle.rz / 3);
        // Land rises in a dome; the seabed falls away more steeply.
        const v = f > 0 ? (f * (1.6 + isle.top * (1 + 0.5 * rough))) / (0.4 + f) : f * 9;
        h = Math.max(h, v);
      }
      if (joined) h = Math.max(h, Math.min(0.5, spit(x, z) + 0.2 * rough));
      return Math.floor(h / unit) * unit;
    },
    cove: { x: (main.x + neighbour.x) / 2, z: (main.z + neighbour.z) / 2 },
    search: {
      left: (main.x - main.rx) * scale,
      right: (main.x + main.rx) * scale,
      back: (main.z - main.rx) * scale,
      front: (main.z + main.rx) * scale,
    },
    siteBias: () => 0,
    density(x, z) {
      const grove = (1 + Math.sin(x * 0.6 + phase) * Math.cos(z * 0.5 - phase)) / 2;
      return 0.11 * grove * grove;
    },
    tree: (x, z) => ({ species: relief(x + 41, z - 67) > 0.1 ? "pine" : "broadleaf" }),
    beachTrees: false,
  };
}

// A snowy, rocky island with a craggy summit, ringed by low skerries and
// sea stacks in a wide, cold sea. Rock breaks steeply from the water, with
// a few level shelves by the shore where penguins can stand.
function skerries(
  random: () => number,
  phase: number,
  scale: number,
  relief: (x: number, z: number) => number,
): IslandShape {
  const main = {
    x: -2 + random() * 2,
    z: -1 - random() * 1.5,
    rx: 10 + random() * 2.5,
    rz: 6.5 + random() * 1.5,
    top: 10 + random() * 3,
  };
  const islets = [main];
  const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
  const start = random() * Math.PI * 2;
  // Place an islet beyond the main island's shore along `angle`, inside the
  // rectangular model's frame.
  const beside = (angle: number, rx: number, rz: number, gap: number, top: number) => {
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const reach = Math.hypot(cos * main.rx, sin * main.rz) + Math.hypot(cos * rx, sin * rz) + gap;
    islets.push({
      x: clamp(main.x + cos * reach, 17.5 - rx),
      z: clamp(main.z + sin * reach, 12.5 - rz),
      rx,
      rz,
      top,
    });
  };
  // A second, smaller island across a sound from the first.
  const second = 3.5 + random() * 2;
  beside(start, second * 1.3, second, 1.5 + random() * 2, 4 + random() * 3);
  const count = 6 + Math.floor(random() * 3);
  for (let i = 1; i <= count; i++) {
    const angle = start + (i / (count + 1)) * Math.PI * 2 + (random() - 0.5) * 0.5;
    // Sea stacks are narrow and tall; skerries low and broader.
    const stack = random() < 0.35;
    const size = stack ? 1 + random() * 0.6 : 1.5 + random() * 1.8;
    beside(angle, size * (1 + random() * 0.4), size, 1 + random() * 4, stack ? 3 + random() * 3 : 1 + random() * 2.5);
  }
  const neighbour = islets
    .slice(1)
    .reduce((a, b) => (Math.hypot(a.x - main.x, a.z - main.z) < Math.hypot(b.x - main.x, b.z - main.z) ? a : b));
  return {
    phase,
    scale,
    height(worldX, worldZ) {
      const x = worldX / scale,
        z = worldZ / scale;
      // Finer noise breaks the slopes into crags and gullies.
      const crag = relief(2.7 * worldX + 211, 2.7 * worldZ - 157);
      let h = -Infinity;
      for (const isle of islets) {
        const angle = Math.atan2((z - isle.z) / isle.rz, (x - isle.x) / isle.rx);
        const edge = 1 + 0.12 * Math.sin(3 * angle + phase + isle.x) + 0.07 * Math.cos(7 * angle - phase);
        const f = edge - Math.hypot((x - isle.x) / isle.rx, (z - isle.z) / isle.rz);
        // A low shelf at the waterline, then rock rising to a ragged top.
        const rise = Math.min(1, Math.max(0, f - 0.12) * 1.7);
        const v = f > 0 ? 0.5 + isle.top * rise ** 1.2 * (0.8 + 0.5 * crag) : f * 14;
        h = Math.max(h, v);
      }
      return Math.floor(h / unit) * unit;
    },
    cove: { x: (main.x + neighbour.x) / 2, z: (main.z + neighbour.z) / 2 },
    search: {
      left: (main.x - main.rx) * scale,
      right: (main.x + main.rx) * scale,
      back: (main.z - main.rz) * scale,
      front: (main.z + main.rz) * scale,
    },
    siteBias: () => 0,
    // Snowy pines stand in groves on the lower slopes, below bare crags.
    density(x, z, h) {
      const grove = relief(x - 83, z + 29);
      return h >= 1.5 && h < 7 && grove > 0 ? 0.1 : 0;
    },
    tree: () => ({ species: "pine" }),
    beachTrees: false,
    polar: true,
  };
}
