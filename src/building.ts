import { palette } from "./palette";
import { voxel } from "./scale";
import type { Box } from "./voxels";

export type Blocks = ReturnType<typeof voxelBlocks>;

export function voxelBlocks(box: Box) {
  return (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
    box((x + w / 2) * voxel, (y + h / 2) * voxel, (z + d / 2) * voxel, w * voxel, h * voxel, d * voxel, color);
  };
}

// Move a model's blocks by whole voxels.
export function shifted(block: Blocks, dx: number, dz: number): Blocks {
  return (x, y, z, w, h, d, c) => block(x + dx, y, z + dz, w, h, d, c);
}

// Swap a model's x and z axes about a point, so a roof built with its ridge
// along x runs along z instead.
export function swapped(block: Blocks, cx: number, cz: number): Blocks {
  return (x, y, z, w, h, d, c) => block(cx + z, y, cz + x, d, h, w, c);
}

// Turn a front elevation, built along x facing +z, onto the east wall
// facing +x. Its left end is the front corner.
export function eastward(block: Blocks): Blocks {
  return (u, y, v, w, h, d, c) => block(v, y, -u - w, d, h, w, c);
}

// Raise a model's blocks by whole voxels.
export function raised(block: Blocks, dy: number): Blocks {
  return (x, y, z, w, h, d, c) => block(x, y + dy, z, w, h, d, c);
}

// An octagonal drum `half` voxels from its centre to each face, its
// corners cut back by at least one voxel by `cut`. Openings in `front`
// cut its +z face, read across that face from the left.
export function drum(block: Blocks, y: number, h: number, half: number, color: number, cut = 1, front?: Row[]) {
  block(-half, y, -half + cut, 2 * half, h, 2 * half - 2 * cut, color);
  if (!front) {
    block(-half + cut, y, -half, 2 * half - 2 * cut, h, 2 * half, color);
    return;
  }
  block(-half + cut, y, -half, 2 * half - 2 * cut, h, 2 * half - 1, color);
  elevation(raised(block, y), -half + cut, half, h, front, { wall: color });
}

// The opening replaces the outer wall voxel. A half-voxel reveal catches
// light under the head and along the jambs, even in a small facade. A
// window one voxel wide is all pane between the wall either side.
export function casement(
  block: Blocks,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  surround: number,
  broad = false,
) {
  const trim = 0.5;
  block(x, y, z, width, trim, broad ? 1.5 : 1, surround);
  block(x, y + height - trim, z, width, trim, 1, surround);
  const bottom = y + trim,
    clear = height - 2 * trim;
  // Broad openings use the wall itself as the jamb and a projecting sill.
  const jamb = width > 1 && !broad ? trim : 0;
  if (jamb) {
    block(x, bottom, z, trim, clear, 1, surround);
    block(x + width - trim, bottom, z, trim, clear, 1, surround);
  }
  block(x + jamb, bottom, z, width - 2 * jamb, clear, trim, palette.glass);
  if (width >= 4) block(x + Math.floor(width - trim) / 2, bottom, z + trim, trim, clear, trim, surround);
}

// A row of openings across a wall, read from left to right as seen from
// outside: W is a pane, | a mullion between panes, D a door, L a loading
// door and . plain wall. `y` and `height` place the row's windows and
// loading doors. Doors stand on the floor. Every door is recessed half a
// voxel into the wall.
export type Row = { pattern: string; y: number; height?: number; broad?: boolean };

export type Walling = {
  wall: number;
  // A course of a second material at the foot of the walls, such as a stone
  // sill under timber boarding.
  base?: { height: number; color: number };
  door?: { height: number; color: number };
};

// One wall course, a voxel thick, from x0 along +x with its outer face at
// `front`, cut by the openings in `rows`.
export function elevation(block: Blocks, x0: number, front: number, wallHeight: number, rows: Row[], walling: Walling) {
  const { wall, base } = walling;
  const doorHeight = walling.door?.height ?? 4;
  const doorColor = walling.door?.color ?? palette.wood;
  const z = front - 1;
  const length = Math.max(...rows.map(r => r.pattern.length), 0);
  const fill = (x: number, from: number, to: number, w: number) => {
    const split = base ? Math.min(Math.max(base.height, from), to) : from;
    if (split > from) block(x, from, z, w, split - from, 1, base!.color);
    if (to > split) block(x, split, z, w, to - split, 1, wall);
  };
  const gaps: [number, number][][] = Array.from({ length }, () => []);
  for (const { pattern, y, height = 3, broad } of rows) {
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === "D") gaps[i].push([0, doorHeight]);
      else if ("W|L".includes(c)) gaps[i].push([y, y + height]);
    }
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === ".") continue;
      let w = 1;
      const run = c === "D" || c === "L" ? c : "W|";
      while (i + w < pattern.length && run.includes(pattern[i + w])) w++;
      if (c === "D") {
        block(x0 + i, 0, z, w, 0.5, 1, palette.stone);
        block(x0 + i, 0.5, z, w, doorHeight - 0.5, 0.5, doorColor);
      } else if (c === "L") block(x0 + i, y, z, w, height, 0.5, doorColor);
      else casement(block, x0 + i, y, z, w, height, base && y < base.height ? base.color : wall, broad);
      i += w - 1;
    }
  }
  // Split the wall into bands at the head and foot of every opening, and of
  // the half-voxel trim and steps set flush in them. Each piece's sides then
  // lie wholly against its neighbours or an opening, so the hidden ones can
  // be left out.
  const edges = gaps.flat().flatMap(([a, b]) => [a, a + 0.5, b - 0.5, b]);
  const levels = [...new Set([0, wallHeight, ...edges])].filter(y => y <= wallHeight).sort((a, b) => a - b);
  for (let k = 1; k < levels.length; k++) {
    const from = levels[k - 1],
      to = levels[k];
    const open = (i: number) => gaps[i].some(([a, b]) => a < to && b > from);
    for (let i = 0; i < length;) {
      let width = 1;
      while (i + width < length && open(i) === open(i + width)) width++;
      if (!open(i)) fill(x0 + i, from, to, width);
      i += width;
    }
  }
}

// A rectangular range of walls from x0 to x1 and z0 to z1, with openings in
// its front (+z) and east (+x) walls, which the camera sees. The front
// course takes the corner, so its pattern spans the whole width.
export function range(
  block: Blocks,
  [x0, x1]: [number, number],
  [z0, z1]: [number, number],
  wallHeight: number,
  front: Row[],
  east: Row[],
  walling: Walling,
) {
  const core = (y: number, h: number, color: number) => block(x0, y, z0, x1 - x0 - 1, h, z1 - z0 - 1, color);
  const baseHeight = walling.base?.height ?? 0;
  if (baseHeight) core(0, baseHeight, walling.base!.color);
  core(baseHeight, wallHeight - baseHeight, walling.wall);
  elevation(block, x0, z1, wallHeight, front.length ? front : [{ pattern: ".".repeat(x1 - x0), y: 0 }], walling);
  elevation(
    eastward(block),
    -(z1 - 1),
    x1,
    wallHeight,
    east.length ? east : [{ pattern: ".".repeat(z1 - 1 - z0), y: 0 }],
    walling,
  );
}

export type Roof = "gable" | "hip" | "saltbox";

// A stepped roof centred on the origin with its ridge along x. The gable
// ends show the wall material beneath the top layer.
export function pitchedRoof(
  block: Blocks,
  shape: Roof,
  halfWidth: number,
  halfDepth: number,
  eaves: number,
  tiers: number,
  endWall: number,
  covering: number = palette.terracotta,
  options: { joinRight?: boolean; loftWindow?: boolean; extraEaveDepth?: number } = {},
) {
  // A saltbox starts two courses lower at the back. Continue the front
  // wall until its shorter slope starts, then step both sides in together.
  const drop = shape === "saltbox" ? 2 : 0;
  for (let i = 0; i < tiers; i++) {
    const y = eaves + i;
    const back = -halfDepth + i;
    const front = halfDepth - Math.max(0, i - drop);
    const inset = shape === "hip" ? i : 0;
    const left = -halfWidth + inset;
    // At a cross gable, follow the other roof's receding slope all the
    // way to its ridge. Only the free end needs a gable wall setback.
    const right = halfWidth - inset + (options.joinRight ? i : 0);
    const width = right - left;
    if (shape === "hip" || i === tiers - 1) {
      // Give deep thatch a single solid edge so snow only settles on top.
      const extra = i === 0 ? (options.extraEaveDepth ?? 0) : 0;
      block(left, y - extra, back, width, 1 + extra, front - back, covering);
      continue;
    }
    block(left, y, back, width, 1, 1, covering);
    if (i >= drop) block(left, y, front - 1, width, 1, 1, covering);
    // Return each free verge under the next step, closing the notches
    // that would otherwise leave the tiles touching only at an edge.
    for (const x of options.joinRight ? [left] : [left, right - 1]) {
      block(x, y, back + 1, 1, 1, 1, covering);
      if (i >= drop) block(x, y, front - 2, 1, 1, 1, covering);
    }
    const depth = front - back - 2;
    const wallEnd = options.joinRight ? right : right - 1;
    if (options.loftWindow && i < 3) {
      // Leave the outer wall voxel open for the recessed east casement.
      block(left + 1, y, back + 1, wallEnd - left - 2, 1, depth, endWall);
      const side = (depth - 3) / 2;
      block(wallEnd - 1, y, back + 1, 1, 1, side, endWall);
      block(wallEnd - 1, y, 1.5, 1, 1, side, endWall);
    } else {
      block(left + 1, y, back + 1, wallEnd - left - 1, 1, depth, endWall);
    }
  }
  if (options.loftWindow) casement(eastward(block), -1.5, eaves, halfWidth - 2, 3, 3, endWall);
}

// Every roof covering, so a scene can lay snow on any of them. Sawn timber
// shares the thatch colour, so it takes snow too.
const roofCoverings = new Set<number>([palette.terracotta, palette.slate, palette.tan]);

// Lay deep snow on every roof drawn through `box`, half a voxel deep over each step.
export function snowOnRoofs(box: Box): Box {
  return (x, y, z, w, h, d, color, yaw) => {
    box(x, y, z, w, h, d, color, yaw);
    if (roofCoverings.has(color)) box(x, y + h / 2 + voxel / 4, z, w, voxel / 2, d, palette.white, yaw);
  };
}
