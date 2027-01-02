import * as THREE from "three";
import type { Field } from "./sites";
import { cachedLattice, terrainField } from "./terrain";

// Hardness of the bedrock at a point and depth, from 0 (crumbling) to 1
// (resistant).
type Hardness = (x: number, y: number, z: number) => number;

type Weathered = {
  // The ground surface: bedrock and the loose cover over it.
  surface: Field;
  // The depth of loose cover: soil, scree and drift over the rock.
  cover: Field;
};

// Weather a landform of bare bedrock over the whole cells within `half` of the
// origin. Heights scale with `grain`, a fifth of the depth of one cycle of beds,
// so thicker beds stand in taller faces under deeper cover. Rock crumbles into
// loose cover, fastest where it is soft and bare. Faces of rock steeper than
// its hardness allows collapse into scree on the ground below. Loose cover
// creeps downhill and slides off steep slopes, and runoff gathering in hollows
// strips it and cuts into the rock. Hard beds are left standing as scarps,
// bare where the cover has slid away, and the soft beds between them wear back
// into slopes of scree. The cells on the edge of the grid and the `fixed`
// cells, such as water, stay as they are, and loose cover reaching them is
// carried away. Points off the grid take the nearest edge cell.
function weather(
  initial: Field,
  hardness: Hardness,
  half: number,
  fixed: (x: number, z: number) => boolean,
  grain: number,
): Weathered {
  const iterations = 100;
  const span = 2 * half + 1,
    cells = span * span;
  const rock = new Float64Array(cells),
    cover = new Float64Array(cells).fill(0.4 * grain);
  const held = new Uint8Array(cells);
  for (let j = 0; j < span; j++)
    for (let i = 0; i < span; i++) {
      const k = i + j * span;
      rock[k] = initial(i - half, j - half);
      if (i === 0 || j === 0 || i === span - 1 || j === span - 1 || fixed(i - half, j - half)) {
        held[k] = 1;
        cover[k] = 0;
      }
    }
  const surface = new Float64Array(cells),
    hard = new Float64Array(cells),
    stands = new Float64Array(cells),
    dRock = new Float64Array(cells),
    dCover = new Float64Array(cells),
    area = new Float64Array(cells);
  const neighbours = [-1, 1, -span, span];
  // Held cells never change, so only the live cells, and the held cells beside
  // them, need weathering.
  const live: number[] = [],
    active: number[] = [];
  held.forEach((fast, k) => {
    if (!fast) live.push(k);
    if (!fast || neighbours.some(offset => held[k + offset] === 0)) active.push(k);
  });
  // A bucket for each hundredth of a voxel of height, for sorting cells.
  const fine = 100;
  const buckets = new Int32Array(live.length),
    downhill = new Int32Array(live.length);

  // A rock face higher than its hardness can hold above the ground beside it
  // collapses onto that ground as scree. Loose cover creeps downhill in
  // proportion to the slope, and slides faster wherever the slope exceeds
  // its angle of repose. A cell sheds at most a fifth of its cover to each
  // neighbour, and under a quarter of the slope, beyond which cells overshoot
  // one another and settle into a chequerboard of pits.
  function exchange(a: number, b: number) {
    const fall = surface[a] - surface[b],
      from = fall > 0 ? a : b,
      to = fall > 0 ? b : a,
      slope = fall > 0 ? fall : -fall;
    const collapse = slope - cover[from] - stands[from];
    if (collapse > 0) {
      dRock[from] -= 0.2 * collapse;
      dCover[to] += 0.2 * collapse;
    }
    const creep = slope > 0.5 ? 0.23 * slope - 0.04 : 0.15 * slope,
      spare = 0.2 * cover[from],
      moved = creep < spare ? creep : spare;
    dCover[from] -= moved;
    dCover[to] += moved;
  }

  for (let step = 0; step < iterations; step++) {
    for (let k = 0; k < cells; k++) surface[k] = rock[k] + cover[k];
    // The rock wears down slowly, so its hardness at the surface is
    // looked up every few steps.
    if (step % 5 === 0)
      for (const k of active) {
        hard[k] = hardness((k % span) - half, rock[k], Math.floor(k / span) - half);
        // The height of bare face the rock can hold.
        stands[k] = grain * (0.6 + 3.4 * hard[k]);
      }
    dRock.fill(0);
    dCover.fill(0);
    for (const k of active) {
      if (!held[k] || held[k + 1] === 0) exchange(k, k + 1);
      if (!held[k] || held[k + span] === 0) exchange(k, k + span);
    }

    // Bare rock weathers into loose cover, which shields the rock beneath
    // it.
    for (const k of live) {
      const crumble = 0.075 * grain * (1 - 0.9 * hard[k]) * Math.exp(-cover[k] / (0.25 * grain));
      dRock[k] -= crumble;
      dCover[k] += crumble;
    }

    // Runoff gathers downhill from cell to lowest neighbour. Where enough
    // has gathered on a slope it carries the cover away and cuts into the
    // rock, softer rock the faster. It runs every few steps, cutting as much
    // as it would have in each.
    const every = 5;
    if (step % every === every - 1) {
      // Sort the cells from high to low by counting those at each height.
      let top = -Infinity,
        bottom = Infinity;
      for (const k of live) {
        top = Math.max(top, surface[k]);
        bottom = Math.min(bottom, surface[k]);
      }
      const starts = new Int32Array(Math.ceil((top - bottom) * fine) + 2);
      for (let i = 0; i < live.length; i++) {
        buckets[i] = Math.floor((top - surface[live[i]]) * fine);
        starts[buckets[i] + 1]++;
      }
      for (let i = 1; i < starts.length; i++) starts[i] += starts[i - 1];
      for (let i = 0; i < live.length; i++) downhill[starts[buckets[i]]++] = live[i];
      area.fill(1);
      for (const k of downhill) {
        let low = k;
        for (const offset of neighbours) if (surface[k + offset] < surface[low]) low = k + offset;
        if (low === k) continue;
        area[low] += area[k];
        const cut = every * 0.015 * Math.sqrt(area[k]) * Math.min(surface[k] - surface[low], 2 * grain);
        const stripped = Math.min(cover[k] + dCover[k], cut);
        dCover[k] -= stripped;
        dRock[k] -= (cut - stripped) * (1 - 0.85 * hard[k]);
      }
    }

    for (const k of live) {
      rock[k] += dRock[k];
      cover[k] = Math.max(0, cover[k] + dCover[k]);
    }
  }

  function sample(grid: Float64Array) {
    return (x: number, z: number) => {
      const i = Math.min(span - 1, Math.max(0, x + half)),
        j = Math.min(span - 1, Math.max(0, z + half));
      return grid[i + j * span];
    };
  }
  for (let k = 0; k < cells; k++) surface[k] = rock[k] + cover[k];
  return { surface: sample(surface), cover: sample(cover) };
}

// The bedrock under every scene: hard beds, two fifths of a cycle of `depth`
// voxels thick, between softer ones, dipping gently and warped, and broken by
// joints into blocks that wear like the softer rock. Weathering asks about a
// cell many times over, so the noise is remembered within `radius`.
export function beddedRock(seed: number, radius: number, depth = 10): Hardness {
  const grain = depth / 5;
  const relief = terrainField(seed ^ 0x2f6b);
  const warp = cachedLattice((x, z) => relief((1.2 * x) / grain + 14, (1.2 * z) / grain - 10), radius),
    joints = cachedLattice((x, z) => relief((8 * x) / grain + 34, (8 * z) / grain - 46), radius);
  const smooth = THREE.MathUtils.smoothstep;
  return (x, y, z) => {
    const bed = ((y + 0.05 * x - 0.03 * z) / grain + 1.5 * warp(x, z)) / 5;
    const f = bed - Math.floor(bed);
    const hard = smooth(f, 0, 0.08) * (1 - smooth(f, 0.36, 0.44));
    return joints(x, z) > -0.25 ? hard : 0.3 * hard;
  };
}

type WeatheredLand = {
  height: Field;
  rocky: (x: number, z: number, ground: Field) => boolean;
};

// Weather the land of a scene within `radius` of the origin, from its
// unweathered `landform`, leaving the `fixed` cells, such as
// water, as they are. Off the grid the land keeps its landform. The harder the
// rock, and the deeper its cycle of beds, `depth` voxels, the taller the crags
// left standing.
export function weatheredLand(
  seed: number,
  radius: number,
  landform: Field,
  fixed: (x: number, z: number) => boolean,
  depth = 10,
  hardness = beddedRock(seed, radius, depth),
): WeatheredLand {
  const half = Math.ceil(radius),
    grain = depth / 5;
  const { surface, cover } = weather(landform, hardness, half, fixed, grain);
  function onGrid(x: number, z: number) {
    return Math.abs(Math.round(x)) < half && Math.abs(Math.round(z)) < half;
  }
  // The weathered height, before a scene rounds it to its layers. Land
  // standing above the water, at zero, wears down no lower than it.
  function height(x: number, z: number) {
    const original = landform(x, z);
    return onGrid(x, z) ? Math.max(surface(Math.round(x), Math.round(z)), Math.min(original, 0)) : original;
  }
  return {
    height,
    // Whether a cell shows bare rock: its cover is stripped and it stands
    // steeply above the `ground` nearby, as a scene draws it.
    rocky: (x: number, z: number, ground: Field) => {
      if (!onGrid(x, z) || cover(Math.round(x), Math.round(z)) >= 0.15 * grain) return false;
      const h = ground(x, z);
      return [-grain, grain].some(d => h - ground(x + d, z) >= grain || h - ground(x, z + d) >= grain);
    },
  };
}
