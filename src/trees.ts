import { quarterVoxel } from "./scale";
import { designsFor, type Designs } from "./designs";
import { assetColours, palette } from "./palette";
import { cardinal, cellKey, diagonal, type Cell } from "./cells";
import type { Box } from "./voxels";

export type Species = "pine" | "broadleaf" | "palm" | "tropical" | "shrub";
// Trees share their quarter-voxel blocks with buildings. Each tier is
// width, height and depth in quarter voxels, from the trunk up, centred on a trunk
// one across. Odd widths keep every crown symmetric about its trunk.
// A tier one across below the top is bare trunk; a top one across is a leader.
// Saplings have their own profiles rather than scaled-down adults.
type Tier = [number, number, number];
type Profile = Tier[];
type Builder = (sapling: boolean, upright: boolean) => Part[];

// Woodland trees are faceted: square tiers step in, a quarter voxel each side,
// above and below the widest, so every crown reads as a cut gem.
// prettier-ignore
const profiles: Record<"pine" | "broadleaf", [Profile, Profile][]> = {
  pine: [
    // Scots pine: a long bare trunk under a high, flat-topped crown.
    [[[1,7,1],[5,1,5],[7,1,7],[9,1,9],[7,1,7],[3,1,3]], [[1,3,1],[5,1,5],[3,1,3]]],
    // Norway spruce: a narrow spire, widest a third of the way up, tapering
    // to a leader.
    [[[1,3,1],[3,1,3],[5,1,5],[7,2,7],[5,3,5],[3,4,3],[1,2,1]], [[1,2,1],[3,1,3],[5,1,5],[3,3,3],[1,1,1]]],
    // Highland fir: a broad cone, widest near the ground, in even steps to
    // a pointed leader.
    [[[1,2,1],[7,1,7],[9,2,9],[7,2,7],[5,2,5],[3,1,3],[1,1,1]], [[1,1,1],[5,2,5],[3,1,3],[1,1,1]]],
    // Cedar: two flat layers of foliage on one limb, the lower one wider,
    // under a flat top.
    [[[1,3,1],[5,1,5],[9,1,9],[7,1,7],[1,2,1],[7,1,7],[5,1,5],[3,1,3]], [[1,2,1],[5,1,5],[1,1,1],[5,1,5],[3,1,3]]],
  ],
  broadleaf: [
    // Woodland oak: a broad, spreading crown on a short, stout trunk.
    [[[1,4,1],[5,1,5],[9,1,9],[11,3,11],[9,1,9],[5,1,5]], [[1,2,1],[3,1,3],[7,2,7],[3,1,3]]],
    // Birch: a slender diamond on a longer trunk.
    [[[1,4,1],[3,1,3],[5,2,5],[7,2,7],[5,2,5],[3,1,3]], [[1,2,1],[3,1,3],[5,2,5],[3,1,3]]],
    // Hornbeam: a dense crown, widest below its middle.
    [[[1,3,1],[3,1,3],[5,1,5],[7,1,7],[9,3,9],[7,1,7],[5,1,5],[3,1,3]], [[1,1,1],[3,1,3],[5,1,5],[7,1,7],[5,1,5],[3,1,3]]],
    // Alder: an upright block with bevelled ends on a straight trunk.
    [[[1,3,1],[5,1,5],[7,5,7],[5,1,5],[3,1,3]], [[1,2,1],[3,1,3],[5,2,5],[3,1,3]]],
  ],
};

// A part of a free-form tree, in quarter voxels: the centre offset from the trunk
// and ground, its size, and whether to round its corners like a crown tier.
type Part = {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  // Dead fronds hang as a pale skirt below a fan palm's head.
  part: "trunk" | "leaf" | "fruit" | "dead";
  round?: boolean;
};

// Palm fronds spring from the crown and droop toward their tips. Each step
// is a quarter voxel out from the crown; `fall` lists the drop at each step.
function frond(parts: Part[], top: [number, number], y: number, dx: number, dz: number, fall: number[]): void {
  fall.forEach((drop, i) => {
    const step = i + 2;
    // Extend each block down to the next one's top, so the leaf stays joined
    // face to face where it bends.
    const bottom = y - Math.max(drop, fall[i + 1] ?? drop);
    const upper = y + 1 - drop;
    const cell = { y: (upper + bottom) / 2, width: 1, height: upper - bottom, depth: 1 };
    parts.push({ x: top[0] + dx * step, z: top[1] + dz * step, ...cell, part: "leaf" });
    // Diagonal fronds fill the inside corner of each step so they read as
    // one leaf rather than a dotted line.
    if (dx && dz) parts.push({ x: top[0] + dx * step, z: top[1] + dz * (step - 1), ...cell, part: "leaf" });
  });
}

// A trunk a quarter voxel across, stepping sideways at each listed height to lean.
// Bends close together near the ground and further apart above draw a
// trunk that leans out at its foot and curves back up toward the crown.
function palmTrunk(parts: Part[], height: number, lean: number[]): [number, number] {
  let x = 0,
    bottom = 0;
  for (const bend of [...lean, height]) {
    parts.push({ x, y: (bottom + bend) / 2, z: 0, width: 1, height: bend - bottom, depth: 1, part: "trunk" });
    // Overlap each bend by a quarter voxel so the leaning trunk stays joined.
    bottom = bend - 1;
    if (bend < height) x++;
  }
  return [x, 0];
}

// A rosette of fronds round a heart leaf: `long` fronds point along the
// axes and `short` ones along the diagonals, each listing its drop per step.
function palmCrown(parts: Part[], top: [number, number], y: number, long: number[], short: number[]): void {
  parts.push({ x: top[0], y: y + 0.5, z: top[1], width: 3, height: 1, depth: 3, part: "leaf" });
  parts.push({ x: top[0], y: y + 1.5, z: top[1], width: 1, height: 1, depth: 1, part: "leaf" });
  for (const [dx, dz] of cardinal) frond(parts, top, y, dx, dz, long);
  for (const [dx, dz] of diagonal) frond(parts, top, y, dx, dz, short);
}

// Coconuts hang in heavy bunches round the top of the trunk, below the
// frond bases: a block of nuts half a voxel deep with a smaller cluster
// hanging below.
function coconuts(parts: Part[], top: [number, number], y: number): void {
  parts.push({ x: top[0], y: y - 1, z: top[1], width: 3, height: 2, depth: 3, part: "fruit" });
  for (const [w, d] of [
    [3, 1],
    [1, 3],
  ])
    parts.push({ x: top[0], y: y - 2.5, z: top[1], width: w, height: 1, depth: d, part: "fruit" });
}

// A fan palm's leaf is a stiff, round fan on a bare stalk: a frond whose
// last step spreads three blocks across.
function fan(parts: Part[], y: number, dx: number, dz: number, fall: number[]): void {
  frond(parts, [0, 0], y, dx, dz, fall);
  const step = fall.length + 1;
  const drop = fall[fall.length - 1];
  for (const side of [-1, 1])
    parts.push({
      x: dx * step + dz * side,
      y: y + 0.5 - drop,
      z: dz * step + dx * side,
      width: 1,
      height: 1,
      depth: 1,
      part: "leaf",
    });
}

// Banana leaves are long paddles half a voxel wide that arch out and down.
function bananaLeaves(parts: Part[], y: number, length: number): void {
  for (const [dx, dz] of cardinal) {
    for (let i = 1; i <= length; i++) {
      const drop = i <= 1 ? -1 : i - 2;
      const along = i + 0.5;
      // Offset each paddle to one side of its rib, so the leaves turn like a pinwheel.
      parts.push({
        x: dx * along - dz * 0.5,
        y: y - drop + 0.5,
        z: dz * along + dx * 0.5,
        width: dx ? 1 : 2,
        height: 1,
        depth: dz ? 1 : 2,
        part: "leaf",
      });
    }
  }
}

// prettier-ignore
const freeForms: Record<"palm" | "tropical" | "shrub", (Builder | [Profile, Profile])[]> = {
  palm: [
    // Coconut palm: a slender trunk curving up from a leaning foot to a
    // full, fountain-shaped crown. Its upper fronds arch out and its lower
    // ones droop well below the bunches of golden nuts round the trunk top.
    // Away from the shore the trunk grows upright.
    (sapling, upright) => {
      const parts: Part[] = [];
      const height = sapling ? 6 : 14;
      const top = palmTrunk(parts, height, upright ? [] : sapling ? [3] : [2, 4, 7, 11]);
      if (!sapling) for (const [w, d] of [[3, 1], [1, 3]]) parts.push({ x: 0, y: 0.5, z: 0, width: w, height: 1, depth: d, part: "trunk" });
      palmCrown(parts, top, height, sapling ? [-1, 0, 1] : [-1, -2, -2, -1, 0, 2], sapling ? [0, 1, 2] : [-1, -1, 0, 1, 3]);
      if (!sapling) coconuts(parts, top, height);
      return parts;
    },
    // Royal palm: a tall, straight, white trunk, a smooth, green crownshaft
    // and a plume of fronds that rise before they arch over. Old fronds drop
    // cleanly, so nothing hangs below the crownshaft.
    sapling => {
      const parts: Part[] = [];
      const height = sapling ? 3 : 12;
      const shaft = sapling ? 2 : 3;
      palmTrunk(parts, height, []);
      parts.push({ x: 0, y: height + shaft / 2, z: 0, width: 1, height: shaft, depth: 1, part: "leaf" });
      const crown = height + shaft;
      palmCrown(parts, [0, 0], crown, sapling ? [-2, -1, 0] : [-3, -2, -1, 0, 1, 2], sapling ? [-1, 0] : [-2, -1, 0, 1, 2]);
      return parts;
    },
    // Fan palm: a round head of stiff fans, the lowest turned down, over a
    // pale skirt of dead fronds hanging against the trunk.
    sapling => {
      const parts: Part[] = [];
      const height = sapling ? 3 : 10;
      parts.push({ x: 0, y: height / 2, z: 0, width: 1, height, depth: 1, part: "trunk" });
      if (!sapling) parts.push({ x: 0, y: height - 2, z: 0, width: 3, height: 4, depth: 3, part: "dead" });
      parts.push({ x: 0, y: height + 1, z: 0, width: 3, height: 2, depth: 3, part: "leaf" });
      parts.push({ x: 0, y: height + 2.5, z: 0, width: 1, height: 1, depth: 1, part: "leaf" });
      if (sapling) {
        for (const [dx, dz] of cardinal) fan(parts, height + 1, dx, dz, [-1]);
        return parts;
      }
      for (const [dx, dz] of cardinal) {
        fan(parts, height + 2, dx, dz, [-1, -1]);
        fan(parts, height, dz, -dx, [0, 1, 2]);
      }
      for (const [dx, dz] of diagonal) frond(parts, [0, 0], height + 1, dx, dz, [-1, 0]);
      return parts;
    },
  ],
  tropical: [
    // Sea almond: flat, widely spaced tiers like a pagoda.
    [[[1,5,1],[9,1,9],[1,1,1],[7,1,7],[1,1,1],[5,1,5],[3,1,3]], [[1,2,1],[5,1,5],[1,1,1],[3,1,3]]],
    // Banana plant: a short stem below broad, arching paddle leaves.
    sapling => {
      const parts: Part[] = [];
      const height = sapling ? 2 : 4;
      parts.push({ x: 0, y: height / 2, z: 0, width: 1, height, depth: 1, part: "leaf" });
      parts.push({ x: 0, y: height + 1, z: 0, width: 1, height: 2, depth: 1, part: "leaf" });
      bananaLeaves(parts, height, sapling ? 2 : 4);
      if (!sapling) parts.push({ x: 1, y: height - 1, z: 0, width: 1, height: 2, depth: 1, part: "fruit" });
      return parts;
    },
    // Breadfruit: a dense, glossy dome hung with yellow fruit.
    sapling => {
      const tiers: Tier[] = sapling ? [[1,2,1],[5,2,5],[3,1,3]] : [[1,4,1],[7,1,7],[9,4,9],[7,2,7],[3,1,3]];
      const parts = stack(tiers, false);
      if (!sapling) for (const [x, y, z] of [[5,6.5,1],[-1,7.5,5],[-5,5.5,-2],[2,7.5,-5]]) parts.push({ x, y, z, width: 1, height: 1, depth: 1, part: "fruit" });
      return parts;
    },
  ],
  // Shrubs grow straight from the ground, without a trunk of their own.
  shrub: [
    // Hazel: a full, rounded crown on a few short stems.
    sapling => {
      const tiers: Tier[] = sapling ? [[3,1,3],[5,1,5],[3,1,3]] : [[5,1,5],[7,2,7],[5,1,5]];
      const crown = stack(tiers, false).map(p => ({ ...p, y: p.y + 1, part: p.part === "trunk" ? "leaf" as const : p.part }));
      const stems: Part[] = [[-1,0],[1,-1],[0,1]].map(([x, z]) => ({ x, y: 0.5, z, width: 1, height: 1, depth: 1, part: "trunk" }));
      return [...stems, ...crown];
    },
    // Gorse: a dark, dense dome of columns, the top of a few in flower.
    sapling => {
      const parts: Part[] = [];
      const reach = sapling ? 1 : 2;
      const flowers = sapling ? [] : ["-1,1", "1,-1", "2,0", "-2,-1", "0,2", "0,0"];
      for (let x = -reach; x <= reach; x++)
        for (let z = -reach; z <= reach; z++) {
          if (Math.abs(x) === reach && Math.abs(z) === reach) continue;
          const height = Math.abs(x) < reach && Math.abs(z) < reach ? reach + 1 : reach;
          const bloom = flowers.includes(cellKey(x, z));
          const leaves = bloom ? height - 1 : height;
          if (leaves > 0) parts.push({ x, y: leaves / 2, z, width: 1, height: leaves, depth: 1, part: "leaf" });
          if (bloom) parts.push({ x, y: height - 0.5, z, width: 1, height: 1, depth: 1, part: "fruit" });
        }
      return parts;
    },
    // Bramble: low tangles spreading from a mat.
    sapling => {
      if (sapling) return [
        { x: 0, y: 0.5, z: 0, width: 5, height: 1, depth: 3, part: "leaf" },
        { x: -1, y: 1.25, z: 0, width: 3, height: 0.5, depth: 3, part: "leaf" },
      ];
      return [
        { x: 0, y: 0.5, z: 0, width: 7, height: 1, depth: 5, part: "leaf", round: true },
        { x: -2, y: 1.5, z: 0, width: 3, height: 1, depth: 3, part: "leaf" },
        { x: 2, y: 1.5, z: -1, width: 1, height: 1, depth: 3, part: "leaf" },
      ];
    },
  ],
};

// The palm with pale bark, in designNames order.
const royalPalm = 1;

// Shrub designs, in designNames order.
const [hazel, gorse, bramble] = [0, 1, 2];

// Shrubs fill the ground the trees leave, by role: hazel in the woods,
// bramble along their edges, and gorse scattered on open ground. `cover` is
// the smooth woodland field that standDensity reads, and `chance` a draw
// from the scene's sequence. Returns the design to plant, if any.
export function shrubFor(cover: number, chance: number): number | undefined {
  if (cover > 0.3) return chance < 0.04 ? hazel : undefined;
  if (cover > -0.05) return chance < 0.05 ? bramble : undefined;
  return chance < 0.004 ? gorse : undefined;
}

// The palm that lines tropical beaches, in designNames order.
const coconutPalm = 0;

// Tropical designs, in designNames order.
const [seaAlmond, banana, breadfruit] = [0, 1, 2];

// Plant tropical trees by role: bananas in the cottage garden, sea almonds
// in patches behind the beach and breadfruit on higher ground, all among
// palms. Coconut palms line the beach whatever the seed; the seed's palm
// design grows inland. `home` is the distance to the cottage.
export function tropicalGrove(
  relief: (x: number, z: number) => number,
): (x: number, z: number, h: number, home: number) => { species: Species; design?: number } {
  return (x, z, h, home) => {
    if (home < 7 && h >= 1) return { species: "tropical", design: banana };
    const patch = relief(x + 61, z - 13);
    if (h < 1 || (h < 2.5 && patch < 0.2)) return { species: "palm", design: coconutPalm };
    if (h < 2.5) return { species: "tropical", design: seaAlmond };
    return patch < -0.2 ? { species: "palm" } : { species: "tropical", design: breadfruit };
  };
}

// Woodland grows in stands separated by open meadows, with the odd lone
// tree between them. `cover` is a smooth field, roughly -1 to 1, and the
// result is the chance of planting in one terrain cell.
export function standDensity(cover: number): number {
  const edge = 0.08;
  return cover < edge ? 0.003 : Math.min(0.5, 0.05 + 0.9 * (cover - edge));
}

// Shift a woodland `cover` field so that about `share` of the land carries
// established stands, on every seed, however high or low its noise runs.
// Samples every third cell within `radius` where `land` holds, so a
// rectangular model takes the same shift as the vista around it.
export function coverShare(
  cover: (x: number, z: number) => number,
  radius: number,
  land: (x: number, z: number) => boolean,
  share: number,
): (x: number, z: number) => number {
  const samples: number[] = [];
  for (let z = -radius; z <= radius; z += 3)
    for (let x = -radius; x <= radius; x += 3) if (land(x, z)) samples.push(cover(x, z));
  samples.sort((a, b) => a - b);
  const threshold = samples[Math.floor(samples.length * (1 - share))] ?? establishedCover;
  return (x: number, z: number) => cover(x, z) - threshold + establishedCover;
}

// The cover of an established stand, where about one cell in five holds a tree.
const establishedCover = 0.25;
// Pines take the densest cores of the stands.
const pineCover = 0.4;

// Plant one cell of woodland from a smooth `cover` field and one draw from
// the scene's sequence: a tree where the draw falls under the stand
// density, pine in the densest cover and broadleaf elsewhere, and otherwise
// a shrub decided by the same draw. `sapling` is asked only for a tree.
export function plantStand(
  plant: TreePlanter,
  x: number,
  h: number,
  z: number,
  cover: number,
  chance: number,
  sapling: () => boolean,
): void {
  const density = standDensity(cover);
  if (chance < density) plant(x, h, z, cover > pineCover ? "pine" : "broadleaf", sapling());
  else {
    const shrub = shrubFor(cover, (chance - density) / (1 - density));
    if (shrub !== undefined) plant(x, h, z, "shrub", false, shrub);
  }
}

// Beach palms lean toward the light, which is strongest over open water, and
// curve back upright above. Sum the pull of the water around a palm, nearer
// water counting for more. The result is zero out of reach of the shore,
// where the light comes from overhead and palms grow straight.
export function seawardLean(x: number, z: number, water: (x: number, z: number) => boolean): Cell {
  const reach = 6;
  const lean = { x: 0, z: 0 };
  for (let dz = -reach; dz <= reach; dz++)
    for (let dx = -reach; dx <= reach; dx++) {
      const squared = dx * dx + dz * dz;
      if (!squared || squared > reach * reach || !water(x + dx, z + dz)) continue;
      lean.x += dx / squared;
      lean.z += dz / squared;
    }
  return lean;
}

// The quarter turns that bring a model leaning along +x nearest to `lean`.
function turnToward({ x, z }: Cell): number {
  return Math.abs(x) >= Math.abs(z) ? (x < 0 ? 2 : 0) : z < 0 ? 1 : 3;
}

type TreePlanter = (
  x: number,
  ground: number,
  z: number,
  species: Species,
  sapling: boolean,
  design?: number,
  laden?: boolean,
  lean?: Cell,
) => void;

// With `snow`, fresh snow lies on every tier of each crown.
export function treePlanter(box: Box, designs: Designs, seed = 0, snow = false): TreePlanter {
  type CrownBox = { x: number; y: number; z: number; width: number; height: number; depth: number };
  const stands = new Map<string, CrownBox[]>();
  const adultRoots = new Set<string>();
  // Bin roots into patches for the neighbour checks below. Coconut palms
  // reach further than a patch, so two can still meet across one.
  const patchSize = 11;
  // Pines, broadleaves and palms take the seed's design unless the caller
  // names one. Tropical trees and shrubs fill different roles, so callers
  // always name them.
  // A `laden` tree carries heavier snow. A `lean` turns the tree to face that
  // way, or stands a coconut palm upright when zero.
  return (
    x: number,
    ground: number,
    z: number,
    species: Species,
    sapling: boolean,
    design?: number,
    laden = false,
    lean?: Cell,
  ) => {
    // Centre the trunk on a quarter voxel so every tier edge lies on the grid.
    const gx = Math.floor(x / quarterVoxel);
    const gy = Math.round(ground / quarterVoxel);
    const gz = Math.floor(z / quarterVoxel);
    const cx = (gx + 0.5) * quarterVoxel;
    const cz = (gz + 0.5) * quarterVoxel;

    // A crown growing beside an established adult starts a metre higher.
    const patchX = Math.floor(gx / patchSize);
    const patchZ = Math.floor(gz / patchSize);
    let crowded = false;
    if (!sapling) {
      for (let dz = -1; dz <= 1 && !crowded; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (adultRoots.has(cellKey(patchX + dx, patchZ + dz))) {
            crowded = true;
            break;
          }
        }
      }
    }
    const index = design ?? (species === "tropical" || species === "shrub" ? 0 : designs[species]);
    // Gorse takes the darker pine greens, flecked with the banana's yellow.
    // The royal palm has pale bark.
    const foliage =
      species === "shrub" && index === gorse
        ? { ...colours.pine, fruit: palette.yellow }
        : species === "palm" && index === royalPalm
          ? { ...colours[species], trunk: palette.white }
          : colours[species];
    const twist = Math.imul(gx ^ seed, 73856093) ^ Math.imul(gz, 19349663);
    const upright = !!lean && !lean.x && !lean.z;
    const turn = lean && !upright ? turnToward(lean) : (twist ^ (twist >>> 16)) & 3;
    const parts = treeParts(species, index, sapling, crowded, upright).map(p => {
      // Turn the model a whole number of quarter turns about its trunk.
      let { x, z, width, depth } = p;
      for (let i = 0; i < turn; i++) [x, z, width, depth] = [z, -x, depth, width];
      return { ...p, x, z, width, depth, color: foliage[p.part] };
    });
    const boxes = parts.map(p => ({
      x: gx + p.x,
      y: gy + p.y,
      z: gz + p.z,
      width: p.width,
      height: p.height,
      depth: p.depth,
    }));
    // Check whole tiers against trees rooted in adjoining patches, instead
    // of storing every leaf cell.
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const neighbors = stands.get(cellKey(patchX + dx, patchZ + dz));
        if (
          neighbors?.some(a =>
            boxes.some(
              b =>
                2 * Math.abs(a.x - b.x) < a.width + b.width &&
                2 * Math.abs(a.y - b.y) < a.height + b.height &&
                2 * Math.abs(a.z - b.z) < a.depth + b.depth,
            ),
          )
        )
          return;
      }
    }
    const key = cellKey(patchX, patchZ);
    const patch = stands.get(key);
    if (patch) patch.push(...boxes);
    else stands.set(key, boxes);
    if (!sapling) adultRoots.add(key);
    for (const part of parts) {
      const at = [cx + part.x * quarterVoxel, ground + part.y * quarterVoxel, cz + part.z * quarterVoxel] as const;
      if (part.round) tier(box, ...at, part);
      else if (snow && laden && part.part !== "trunk" && part.height >= 2) {
        // Snow clings to all but the lowest quarter voxel of a deep tier.
        const { width, height, depth } = part;
        box(
          at[0],
          at[1] - ((height - 1) / 2) * quarterVoxel,
          at[2],
          width * quarterVoxel,
          quarterVoxel,
          depth * quarterVoxel,
          part.color,
        );
        box(
          at[0],
          at[1] + 1 / 8,
          at[2],
          width * quarterVoxel,
          (height - 1) * quarterVoxel,
          depth * quarterVoxel,
          palette.white,
        );
      } else box(...at, part.width * quarterVoxel, part.height * quarterVoxel, part.depth * quarterVoxel, part.color);
      // Snow settles an eighth of a voxel deep over the whole top of each tier, out
      // to the branch tips, and caps the leader, so the crown's top is white.
      if (snow && part.part !== "trunk") {
        const { width, depth } = part;
        const cap = { ...part, height: 0.5, color: palette.white };
        const capAt = [at[0], at[1] + (part.height / 2 + 0.25) * quarterVoxel, at[2]] as const;
        if (part.round) tier(box, ...capAt, cap);
        else box(...capAt, width * quarterVoxel, cap.height * quarterVoxel, depth * quarterVoxel, cap.color);
      }
    }
  };
}

const lush: Record<Part["part"], number> = {
  trunk: palette.wood,
  leaf: palette.green,
  fruit: palette.yellow,
  dead: palette.tan,
};

const colours: Record<Species, Record<Part["part"], number>> = {
  pine: {
    trunk: palette.wood,
    leaf: palette.darkGreen,
    fruit: palette.wood,
    dead: palette.tan,
  },
  broadleaf: {
    trunk: palette.wood,
    leaf: palette.green,
    fruit: palette.wood,
    dead: palette.tan,
  },
  palm: {
    trunk: palette.wood,
    leaf: palette.lightGreen,
    fruit: assetColours.harvest.coconut,
    dead: palette.tan,
  },
  tropical: lush,
  // The planter gives gorse the darker pine greens.
  shrub: lush,
};

// Stack a profile's tiers from the ground, or draw a free-form model.
function treeParts(species: Species, index: number, sapling: boolean, crowded: boolean, upright: boolean): Part[] {
  const design = species === "pine" || species === "broadleaf" ? profiles[species][index] : freeForms[species][index];
  if (typeof design === "function") return design(sapling, upright);
  return stack(design[sapling ? 1 : 0], crowded, !(species === "pine" || species === "broadleaf"));
}

// With `round`, wide tiers have their corners rounded.
function stack(model: Profile, crowded: boolean, round = true): Part[] {
  let base = 0;
  return model.map(([width, layers, depth], i) => {
    const top = i === model.length - 1;
    const part = i === 0 || (!top && width === 1 && depth === 1) ? "trunk" : "leaf";
    const height = layers + (i === 0 && crowded ? 2 : 0);
    const bottom = base;
    base += height;
    return { x: 0, y: bottom + height / 2, z: 0, width, height, depth, part, round };
  });
}

// Round the corners of wide tiers in whole quarter voxels: one step from
// five across, two from nine. Rows never overlap.
function tier(
  box: Box,
  x: number,
  y: number,
  z: number,
  part: { width: number; height: number; depth: number; color: number },
): void {
  const { width, height, depth, color } = part;
  const steps = Math.min(width, depth) >= 9 ? 2 : Math.min(width, depth) >= 5 ? 1 : 0;
  const core = depth - 2 * steps;
  box(x, y, z, width * quarterVoxel, height * quarterVoxel, core * quarterVoxel, color);
  for (let step = 1; step <= steps; step++) {
    for (const side of [-1, 1]) {
      const offset = (core / 2 + step - 0.5) * side;
      box(
        x,
        y,
        z + offset * quarterVoxel,
        (width - 2 * step) * quarterVoxel,
        height * quarterVoxel,
        quarterVoxel,
        color,
      );
    }
  }
}

export function treeStudy(box: Box, species: Species, index: number): void {
  const plant = treePlanter(box, designsFor(0));
  plant(-0.75, 0, 0, species, false, index);
  plant(species === "palm" ? 2.75 : 1.5, 0, 0, species, true, index);
}
