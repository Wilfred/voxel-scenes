import { MathUtils } from "three";
import type { Search } from "./sites";
import type { Cell } from "./cells";
import { tropicalGrove, type Species } from "./trees";
import type { Cards } from "./variety";

// The outline and planting of one kind of island. Heights are in world
// units on the island's half-unit terrain lattice; zero is sea level.
type IslandShape = {
  // World units per unit of the outline, in which the island's shape,
  // cove and search area are drawn.
  scale: number;
  height: (x: number, z: number) => number;
  // A sheltered water point, in scale units, that the cottage stairs should reach.
  cove: Cell;
  // The area to search for a cottage terrace, in world units.
  search: Search;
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
  // Where turf lies on coral sand rather than rock.
  sandy?: (x: number, z: number) => boolean;
  // The cottage looks out toward +z, so the camera sees into the bay.
  facesFront?: boolean;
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
  cards?: Cards,
): IslandShape {
  const phase = random() * Math.PI * 2;
  return { crescent, tropical, isles, skerries }[kind](random, phase, 2 * density, relief, cards);
}

type Bay = { x: number; z: number; rx: number; rz: number };
// A rounded islet, by its outline and the height of its crown.
type Islet = Ellipse & { top: number };

// The height of an islet at a point, falling away below the sea around it.
function isletHeight(isle: Islet, x: number, z: number, rough: number, phase: number) {
  const { r, angle } = inEllipse(isle, x, z);
  const edge = 1 + 0.09 * Math.sin(3 * angle + phase + isle.x) + 0.06 * Math.cos(5 * angle - phase);
  // How far a point lies in from the shore. A beach rings each islet
  // before the ground rises to its crown.
  const half = Math.min(isle.rx, isle.rz);
  const inside = (edge - r) * half;
  const crown = MathUtils.smoothstep(inside, 0.2, 0.2 + half * 0.8);
  return inside > 0 ? Math.min(0.9, 1.5 * inside) + isle.top * crown * (1 + 0.4 * rough) : inside * 3;
}

// The turn that lays an islet along a ring at angle `t`.
const alongRing = (rx: number, rz: number, t: number) => Math.atan2(rz * Math.cos(t), -rx * Math.sin(t));

// The numbers that draw a crescent, in outline units, with the bay's
// opening toward +z.
type CrescentForm = {
  // The main land, with a bay cut from it. A string of islets needs none.
  land?: {
    rx: number;
    rz: number;
    // How far the outline shears toward the eastern tip.
    skew: number;
    bay: Bay;
    // The wooded ridge: its centre, squared spreads and height.
    ridge: { x: number; z: number; sx: number; sz: number; lift: number };
    // Where the eastern arm ends, short of the outline's tip.
    end?: number;
  };
  islets: Islet[];
  // A bar of sand along an arc about a point, from one angle to another,
  // narrowing toward its tip.
  spit?: { x: number; z: number; r: number; from: number; to: number; width: number };
  // A drowned coral ring, just awash round a shallow lagoon.
  reef?: { rx: number; rz: number };
  // Sheltered water in front of the cottage, and the cottage's place along x.
  cove: Cell;
  headland: number;
  // Palms crowd the low ground east of here.
  palms?: number;
};

// A crescent bay sheltered by a long western arm, with a wooded ridge
// behind it and the cottage on the headland across the bay.
function plainCrescent(random: () => number) {
  const bay = { x: 1 + random() * 2, z: 5 + random() * 1.5, rx: 8 + random() * 2, rz: 10 };
  const ridge = { x: -10 - random() * 2, z: -1, sx: 36, sz: 68, lift: 1.55 };
  return {
    land: { rx: 17, rz: 12, skew: 0.2, bay, ridge },
    islets: [] as Islet[],
    cove: { x: bay.x, z: bay.z },
    headland: bay.x - bay.rx * 0.9,
  };
}

// Distinct layouts, each a curved shore around sheltered water.
function plannedCrescent(plan: string, random: () => number): CrescentForm {
  const between = (a: number, b: number) => a + random() * (b - a);
  switch (plan) {
    // The drowned crater of a volcano, as at Molokini: a high wall all
    // round, a narrow mouth and sometimes a young cone in the middle.
    case "caldera": {
      const bay = { x: between(-1.5, 1.5), z: 4, rx: between(6, 7), rz: 9.5 };
      const cone = { x: bay.x + 1, z: 4.5, rx: 1.9, rz: 1.6, turn: 0, top: 2.5 };
      return {
        land: {
          rx: 14,
          rz: 12,
          skew: 0,
          bay,
          ridge: { x: between(-4, 4), z: -7, sx: 110, sz: 60, lift: between(2.4, 3.4) },
        },
        islets: random() < 0.6 ? [cone] : [],
        cove: { x: bay.x, z: bay.z },
        headland: bay.x - bay.rx * 0.9,
      };
    }
    // Palm-covered islets strung along the windward side of a drowned coral
    // ring, as in the Tuamotus. The largest, at the back, has the cottage.
    case "atoll": {
      const reef = { rx: between(13, 14.5), rz: between(8.8, 9.6) };
      const at = (t: number, rx: number, rz: number, top: number): Islet => ({
        x: reef.rx * Math.cos(t),
        z: reef.rz * Math.sin(t),
        rx,
        rz,
        // Each islet lies along the reef.
        turn: alongRing(reef.rx, reef.rz, t),
        top,
      });
      const middle = -Math.PI / 2 + between(-0.35, 0.35);
      const main = at(middle, between(6, 7), between(2.8, 3.3), between(1.8, 2.4));
      const islets = [main];
      for (const way of [-1, 1]) {
        let t = middle,
          half = main.rx;
        for (;;) {
          const next = between(2.1, 3.8);
          const gap = between(0.7, 1.8);
          // Step along the ring by half of each islet and the gap between.
          for (let left = half + gap + next; left > 0; left -= 0.1)
            t += (way * 0.1) / Math.hypot(reef.rx * Math.sin(t), reef.rz * Math.cos(t));
          if (Math.abs(t + Math.PI / 2) > 2.35) break;
          islets.push(at(t, next, Math.min(2.5, next * between(0.7, 0.85)), between(1.1, 1.7)));
          half = next;
        }
      }
      return { islets, reef, cove: { x: main.x, z: main.z + 6 }, headland: main.x, palms: -Infinity };
    }
    // The sea has cut away the end of one arm, leaving wooded islets that
    // carry its curve on round the bay.
    case "broken": {
      const base = plainCrescent(random);
      const { ridge } = base.land;
      const end = between(6.5, 8);
      return {
        ...base,
        land: { ...base.land, skew: 0.05, end, ridge: { ...ridge, lift: between(1.6, 2.4) } },
        islets: [
          { x: end + between(3.8, 4.4), z: -4.6, rx: between(2.7, 3.2), rz: 2.2, turn: 0.7, top: between(2.5, 3.5) },
          { x: end + between(6.4, 7), z: 1, rx: between(2, 2.5), rz: 1.7, turn: 1.5, top: between(1.5, 3) },
          { x: end + between(5.2, 6), z: 5.8, rx: between(1.4, 1.8), rz: 1.2, turn: 2.2, top: between(1, 2) },
        ],
        palms: end,
      };
    }
    // A steep, wooded hill with a spit of sand curling from its lee.
    case "hook": {
      const hill = { x: -7.5, z: -3, rx: between(8, 9), rz: between(6.5, 7.5), turn: 0.3, top: between(6, 9) };
      const [x, z] = [between(1, 2), between(-0.5, 0.5)];
      return {
        islets: [hill],
        spit: { x, z, r: between(7.8, 8.8), from: -2.5, to: between(-0.1, 0.5), width: between(2, 2.6) },
        cove: { x, z: z + 1 },
        headland: -4,
        palms: 0,
      };
    }
    default:
      return plainCrescent(random);
  }
}

function crescent(
  random: () => number,
  phase: number,
  scale: number,
  relief: (x: number, z: number) => number,
  cards?: Cards,
): IslandShape {
  const { land, islets, spit, reef, cove, headland, palms = Infinity } = plannedCrescent(cards?.plan ?? "bay", random);
  // Half the crescents are mirrored.
  const flip = random() < 0.5 ? -1 : 1;
  const stacks: { x: number; z: number; r: number; top: number }[] = [];
  if (cards?.feature === "stacks") {
    // Sea stacks file out from one tip of the bay, or off the end of a spit.
    // Coral has no rock to leave standing, so the atoll has more low islets.
    const side = spit ? 1 : random() < 0.5 ? -1 : 1;
    [0.62, 0.36, 0.12].forEach((t, i) => {
      const x = spit ? spit.x + spit.r * (0.95 - 0.4 * i) : side * 17 * t + random();
      const z = spit ? spit.z + 6.5 + 1.8 * i : 12.2 + i * 0.5;
      if (reef) islets.push({ x, z: z - 0.8, rx: 1.9 - 0.2 * i, rz: 1.5 - 0.15 * i, turn: random(), top: 1.4 });
      else stacks.push({ x, z, r: 1.1 - 0.12 * i, top: 6 - i * 1.3 });
    });
  }
  const headlandX = Math.round(headland * flip * scale);
  return {
    scale,
    facesFront: true,
    sandy(worldX, worldZ) {
      const x = (flip * worldX) / scale,
        z = worldZ / scale;
      if (stacks.some(stack => Math.hypot(x - stack.x, z - stack.z) < stack.r + 0.3)) return false;
      return !!reef || (!!spit && x > spit.x);
    },
    height(worldX, worldZ) {
      const x = (flip * worldX) / scale,
        z = worldZ / scale;
      const rough = relief(worldX, worldZ);
      let h = -Infinity;
      if (land) {
        const { rx, rz, skew, bay, ridge, end } = land;
        // Offset the bay toward the eastern tip to leave a longer western arm.
        const angle = Math.atan2(z / rz, x / rx);
        const edge = 1 + 0.055 * Math.sin(3 * angle + phase) + 0.04 * Math.cos(5 * angle - phase);
        let inland = Math.min(
          (edge - Math.hypot(x / rx, (z + skew * x) / rz)) * 12,
          (Math.hypot((x - bay.x) / bay.rx, (z - bay.z) / bay.rz) - 1) * 9,
        );
        // The arm ends in a rounded, ragged point.
        if (end) inland = Math.min(inland, (end - x - 0.12 * (z + 7) ** 2 + 1.5 * rough) * 1.2);
        const rise = Math.exp(-((x - ridge.x) ** 2 / ridge.sx + (z - ridge.z) ** 2 / ridge.sz));
        h = inland * (0.7 + ridge.lift * rise + 0.6 * rough);
      }
      for (const isle of islets) h = Math.max(h, isletHeight(isle, x, z, rough, phase));
      if (spit) {
        const t = Math.max(spit.from, Math.min(spit.to, Math.atan2(z - spit.z, x - spit.x)));
        const along = (t - spit.from) / (spit.to - spit.from);
        // The tip curls in toward the cove.
        const r = spit.r * (1 - 0.18 * along ** 3);
        const off = Math.hypot(x - spit.x - r * Math.cos(t), z - spit.z - r * Math.sin(t));
        const inside = spit.width * (1 - 0.6 * along) * (1 + 0.25 * rough) - off;
        // Grass holds the sand near the hill.
        h = Math.max(h, inside > 0 ? Math.min(0.75 + 1.6 * (1 - along), 1.3 * inside) : inside * 2);
      }
      if (reef) {
        const r = Math.hypot(x / reef.rx, z / reef.rz);
        // The ring drops away to the ocean outside and to a sandy floor
        // within, and opens in a pass at the front.
        const pass = MathUtils.smoothstep(z / reef.rz / Math.max(r, 0.01), 0.75, 0.95);
        const crest = -0.5 - 1.8 * pass + 0.3 * rough;
        h = Math.max(h, r > 1 ? crest - Math.max(0, r - 1.1) * 25 : Math.max(-1.5, crest - Math.max(0, 0.88 - r) * 12));
      }
      for (const stack of stacks) {
        const f = 1 - Math.hypot(x - stack.x, z - stack.z) / stack.r;
        h = Math.max(h, f > 0 ? Math.min(1, 3 * f) * stack.top * (1 + 0.3 * rough) : f * 6);
      }
      return Math.floor(h / unit) * unit;
    },
    cove: { x: flip * cove.x, z: cove.z },
    search: {
      left: headlandX - (flip > 0 ? 4 : 3) * scale,
      right: headlandX + (flip > 0 ? 3 : 4) * scale,
      back: -Math.ceil(10 * scale),
      front: 5 * scale,
    },
    siteBias: x => Math.abs(x - headlandX) * 0.15,
    density(x, z, h) {
      const grove = (1 + Math.sin(x * 0.8 + phase) * Math.cos(z * 0.6)) / 2;
      if (h < 3 && (flip * x) / scale > palms) return (0.08 + 0.08 * grove) * (h < 1 ? 0.35 : 1);
      // Palms stand more sparsely along the beach than in the woods above it.
      return (flip * x < -6 || h >= 3 ? 0.1 : 0.055) * grove * (h < 1 ? 0.5 : 1);
    },
    tree: tropicalGrove(relief),
    beachTrees: true,
  };
}

// A hill standing in the lagoon, with the height of its dome.
type Hill = Ellipse & { top: number; spire?: number };

// The hills of a lagoon and the bays the sea has cut into them, about the
// middle of the reef. The cottage stands on the first hill.
function lagoonHills(plan: string, reef: { rx: number; rz: number }, random: () => number) {
  const between = (a: number, b: number) => a + random() * (b - a);
  const hills: Hill[] = [];
  const bays: Ellipse[] = [];
  switch (plan) {
    // A tall volcanic peak with a valley drowned either side, as on Mo'orea.
    case "peak": {
      const hill = { x: 0, z: -1.5, rx: between(7, 8), rz: between(5, 5.8), turn: 0, top: 4, spire: between(14, 18) };
      hills.push(hill);
      for (const side of [-1, 1])
        bays.push({ x: side * hill.rx * 0.42, z: hill.z + hill.rz, rx: 1.3, rz: between(2.4, 3), turn: -0.25 * side });
      break;
    }
    // Two islands share one lagoon across a strait, as at Huahine.
    case "twin": {
      const large = between(5, 5.8),
        small = between(3.6, 4.4);
      const x = -reef.rx * 0.4;
      hills.push({ x, z: -0.5, rx: large, rz: 4.4, turn: between(0.5, 0.9), top: between(6, 9) });
      hills.push({
        x: x + large + small + 0.6,
        z: between(-2.5, -1),
        rx: small,
        rz: 3.2,
        turn: -0.5,
        top: between(4, 7),
      });
      break;
    }
    // The last hilltops of a sunken island scattered over a wide lagoon, as
    // at Mangareva.
    case "scatter": {
      hills.push({ x: between(-5, -3), z: between(-2.5, -1), rx: 4.2, rz: 3.2, turn: 0.3, top: between(5, 7) });
      const spots = [
        [3, -4.5],
        [7, 0],
        [1.5, 3],
        [-8.5, 2.5],
      ];
      for (const [x, z] of spots) {
        const rx = between(1.6, 2.7);
        hills.push({
          x: x + between(-1, 1),
          z: z + between(-0.6, 0.6),
          rx,
          rz: rx * 0.8,
          turn: random(),
          top: between(2, 5),
        });
      }
      break;
    }
    // One wooded island curled round a single bay, as at Maupiti.
    default: {
      const hill = {
        x: 0,
        z: -1.5,
        rx: between(6.5, 9),
        rz: between(4.5, 6),
        turn: between(-0.3, 0.3),
        top: between(6, 9),
      };
      hills.push(hill);
      bays.push({
        x: between(-1.5, 1.5),
        z: hill.z + hill.rz * 0.9,
        rx: between(1.8, 2.8),
        rz: hill.rz * 0.55,
        turn: 0,
      });
    }
  }
  return { hills, bays };
}

// High wooded hills inside a barrier reef just awash, with palm-covered
// motus on its windward side. The pass opens on the sheltered side. The
// cards set how many hills stand in the lagoon and their form.
function tropical(
  random: () => number,
  phase: number,
  scale: number,
  relief: (x: number, z: number) => number,
  cards?: Cards,
): IslandShape {
  const plan = cards?.plan ?? "maupiti";
  const circular = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const reef = { rx: 14 + random() * 1.5, rz: 9.2 + random() };
  const { hills, bays } = lagoonHills(plan, reef, random);
  const flip = random() < 0.5 ? -1 : 1;
  const main = hills[0];
  const passAngle = 0.3 + random() * 0.4;
  // Motus gather on the windward reef, leaving the front of the lagoon open.
  const motus: Islet[] = [];
  for (let t = 2.35 + random() * 0.4; t < 5.6;) {
    const rx = 1.7 + random() * 2.2;
    const step = (length: number) => length / Math.hypot(reef.rx * Math.sin(t), reef.rz * Math.cos(t));
    t += step(rx);
    motus.push({
      x: reef.rx * Math.cos(t),
      z: reef.rz * Math.sin(t),
      rx,
      rz: Math.min(1.8, rx * 0.7),
      turn: alongRing(reef.rx, reef.rz, t),
      top: 0.9 + random() * 0.7,
    });
    t += step(rx + 1 + random() * 5);
  }
  const ringRadius = (x: number, z: number) => Math.hypot(x / reef.rx, z / reef.rz);
  const bay = bays[0] ?? { x: main.x + 1, z: main.z + main.rz };
  const extent = Math.max(main.rx, main.rz);
  return {
    scale,
    facesFront: true,
    sandy: (x, z) =>
      ringRadius(x / scale, z / scale) > 0.8 &&
      !hills.some(hill => inEllipse(hill, (flip * x) / scale, z / scale).r < 1.2),
    height(worldX, worldZ) {
      const x = (flip * worldX) / scale,
        z = worldZ / scale;
      const rough = relief(worldX, worldZ);
      // A sandy shelf rings each hill before the land rises in a dome. It
      // falls steeply below the water.
      let land = -Infinity;
      for (const hill of hills) {
        const { r, angle } = inEllipse(hill, x, z);
        const f = 1 + 0.06 * Math.sin(3 * angle + phase + hill.x) + 0.04 * Math.cos(5 * angle - phase) - r;
        const rise = Math.max(0, f - 0.5 / hill.rx);
        const dome = (rise * (1.4 + hill.top * (1 + 0.5 * rough))) / (0.35 + rise);
        const spire = hill.spire ? hill.spire * Math.exp(-((r / 0.5) ** 2)) * (1 + 0.3 * rough) : 0;
        land = Math.max(land, f > 0 ? Math.min(0.75, f * 12) + dome + spire : f * 9);
      }
      for (const inlet of bays) {
        const { r } = inEllipse(inlet, x, z);
        land = Math.min(land, (r - 1) * (r > 1 ? 5 : 9));
      }
      const r = ringRadius(x, z) / (1 + 0.03 * Math.sin(3 * Math.atan2(z, x) + phase));
      const channel = Math.exp(-(circular(Math.atan2(z / reef.rz, x / reef.rx), passAngle) ** 2) / 0.03);
      const crest = -0.55 - 2 * channel + 0.3 * rough;
      // Outside the rim the reef falls steeply to the ocean floor. The
      // lagoon has an even sandy floor that deepens toward the pass.
      let water =
        r > 1
          ? crest - Math.max(0, r - 1.08) * 30
          : Math.max(-1.5 - 1.6 * channel * Math.max(0, (r - 0.7) / 0.3), crest - Math.max(0, 0.9 - r) * 14);
      for (const motu of motus) water = Math.max(water, isletHeight(motu, x, z, rough, phase));
      return Math.floor(Math.max(land, water) / unit) * unit;
    },
    cove: { x: flip * bay.x, z: bay.z },
    search: {
      left: (flip * main.x - extent) * scale,
      right: (flip * main.x + extent) * scale,
      back: (main.z - extent) * scale,
      front: (main.z + extent) * scale,
    },
    siteBias: () => 0,
    density(x, z, h) {
      // Palms crowd the motus and line the beaches; broadleaves cover the hills.
      const grove = (1 + Math.sin(x * 0.7 + phase) * Math.cos(z * 0.55)) / 2;
      if (ringRadius(x / scale, z / scale) > 0.8 && h < 3) return (0.08 + 0.08 * grove) * (h < 1 ? 0.35 : 1);
      return h < 1 ? 0.05 * grove : h < 2.5 ? 0.08 * grove : 0.13 * grove;
    },
    tree: tropicalGrove(relief),
    beachTrees: true,
    sailing(worldX, worldZ) {
      const r = ringRadius(worldX / scale, worldZ / scale);
      // A regatta races on the lagoon; a lone boat passes outside the reef.
      if (cards?.feature === "regatta" && r < 0.85) return 2;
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
