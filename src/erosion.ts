import * as THREE from "three";
import type { Field } from "./sites";
import { cachedLattice, terrainField } from "./terrain";
import { plot } from "./cells";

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
// origin, with every distance and height measured in cells. Rock crumbles into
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
): Weathered {
  const iterations = 100;
  const span = 2 * half + 1,
    cells = span * span;
  const rock = new Float64Array(cells),
    cover = new Float64Array(cells).fill(0.4);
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
    dRock = new Float64Array(cells),
    dCover = new Float64Array(cells),
    keys = new Float64Array(cells),
    area = new Float64Array(cells);
  const neighbours = [-1, 1, -span, span];

  // A rock face higher than its hardness can hold above the ground beside it
  // collapses onto that ground as scree. Loose cover creeps downhill in
  // proportion to the slope, and slides faster wherever the slope exceeds
  // its angle of repose. A cell sheds at most a fifth of its cover to each
  // neighbour.
  function exchange(a: number, b: number) {
    const fallA = rock[a] - surface[b] - (0.6 + 3.4 * hard[a]);
    if (fallA > 0) {
      dRock[a] -= 0.2 * fallA;
      dCover[b] += 0.2 * fallA;
    }
    const fallB = rock[b] - surface[a] - (0.6 + 3.4 * hard[b]);
    if (fallB > 0) {
      dRock[b] -= 0.2 * fallB;
      dCover[a] += 0.2 * fallB;
    }
    const fall = surface[a] - surface[b],
      from = fall > 0 ? a : b,
      to = fall > 0 ? b : a,
      slope = Math.abs(fall);
    const moved = Math.min(0.2 * cover[from], 0.15 * slope + 0.45 * Math.max(0, slope - 0.5));
    dCover[from] -= moved;
    dCover[to] += moved;
  }

  for (let step = 0; step < iterations; step++) {
    for (let k = 0; k < cells; k++) surface[k] = rock[k] + cover[k];
    // The rock wears down slowly, so its hardness at the surface is
    // looked up every few steps.
    if (step % 5 === 0)
      for (let j = 0; j < span; j++)
        for (let i = 0; i < span; i++) hard[i + j * span] = hardness(i - half, rock[i + j * span], j - half);
    dRock.fill(0);
    dCover.fill(0);
    for (let j = 0; j < span; j++)
      for (let i = 0; i < span; i++) {
        const k = i + j * span;
        if (i + 1 < span) exchange(k, k + 1);
        if (j + 1 < span) exchange(k, k + span);
      }

    // Bare rock weathers into loose cover, which shields the rock beneath
    // it.
    for (let k = 0; k < cells; k++) {
      const crumble = 0.075 * (1 - 0.9 * hard[k]) * Math.exp(-cover[k] / 0.25);
      dRock[k] -= crumble;
      dCover[k] += crumble;
    }

    // Runoff gathers downhill from cell to lowest neighbour. Where enough
    // has gathered on a slope it carries the cover away and cuts into the
    // rock, softer rock the faster. It runs every few steps, cutting as much
    // as it would have in each.
    const every = 5;
    if (step % every === every - 1) {
      // Sort cells from high to low by keys that pack the height, to a
      // ten-thousandth, above the cell's index, which sort natively.
      let top = -Infinity;
      for (let k = 0; k < cells; k++) top = Math.max(top, surface[k]);
      for (let k = 0; k < cells; k++) keys[k] = Math.round((top - surface[k]) * 1e4) * cells + k;
      keys.sort();
      area.fill(1);
      for (const key of keys) {
        const k = key % cells;
        if (held[k]) continue;
        let low = k;
        for (const offset of neighbours) if (surface[k + offset] < surface[low]) low = k + offset;
        if (low === k) continue;
        area[low] += area[k];
        const cut = every * 0.015 * Math.sqrt(area[k]) * Math.min(surface[k] - surface[low], 2);
        const stripped = Math.min(cover[k] + dCover[k], cut);
        dCover[k] -= stripped;
        dRock[k] -= (cut - stripped) * (1 - 0.85 * hard[k]);
      }
    }

    for (let k = 0; k < cells; k++) {
      if (held[k]) continue;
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

// The bedrock under every scene: hard beds, a fifth of a five-cell cycle
// thick, between softer ones, dipping gently and warped, and broken by
// joints into blocks that wear like the softer rock.
export function beddedRock(seed: number, cell = plot): Hardness {
  const relief = terrainField(seed ^ 0x2f6b);
  const smooth = THREE.MathUtils.smoothstep;
  return (px, py, pz) => {
    const x = px / cell,
      y = py / cell,
      z = pz / cell;
    const bed = (y + 0.05 * x - 0.03 * z + 1.5 * relief(plot * (0.6 * x + 7), plot * (0.6 * z - 5))) / 5;
    const f = bed - Math.floor(bed);
    const hard = smooth(f, 0, 0.08) * (1 - smooth(f, 0.36, 0.44));
    return relief(plot * (4 * x + 17), plot * (4 * z - 23)) > -0.25 ? hard : 0.3 * hard;
  };
}

type WeatheredLand = {
  height: Field;
  between: Field;
  rocky: (x: number, z: number, ground: Field) => boolean;
};

// A field sampled on whole plots, blended between them. Cliffs stay sheer: the
// steeper the ground between plots, the less of it the blend crosses.
function blended(field: Field): Field {
  const { clamp, lerp, smoothstep } = THREE.MathUtils;
  function at(i: number, j: number) {
    return field(i * plot, j * plot);
  }
  return (x, z) => {
    const i = Math.floor(x / plot),
      j = Math.floor(z / plot);
    const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
    const sheer = 1 + 7 * smoothstep(Math.max(a, b, c, d) - Math.min(a, b, c, d), 2.4, 4.8);
    function across(t: number) {
      return clamp((t - 0.5) * sheer + 0.5, 0, 1);
    }
    return lerp(lerp(a, b, across(x / plot - i)), lerp(c, d, across(x / plot - i)), across(z / plot - j));
  };
}

// Weather the land of a scene within `radius` of the origin, from its
// unweathered `landform`, a `cell` at a time, leaving the `fixed` cells, such as
// water, as they are. Off the grid the land keeps its landform. The harder the
// rock, the taller the crags left standing.
export function weatheredLand(
  seed: number,
  radius: number,
  landform: Field,
  fixed: (x: number, z: number) => boolean,
  cell = plot,
  hardness = beddedRock(seed, cell),
): WeatheredLand {
  const half = Math.ceil(radius / cell);
  const { surface, cover } = weather(
    (i, j) => landform(i * cell, j * cell) / cell,
    (i, y, j) => hardness(i * cell, y * cell, j * cell),
    half,
    (i, j) => fixed(i * cell, j * cell),
  );
  function index(v: number) {
    return Math.round(v / cell);
  }
  function onGrid(x: number, z: number) {
    return Math.abs(index(x)) < half && Math.abs(index(z)) < half;
  }
  // The weathered height, before a scene rounds it to its layers. Land
  // standing above the water, at zero, wears down no lower than it.
  function height(x: number, z: number) {
    const original = landform(x, z);
    return onGrid(x, z) ? Math.max(cell * surface(index(x), index(z)), Math.min(original, 0)) : original;
  }
  return {
    height,
    // The height of a block of land, which may lie between plots.
    between: blended(cachedLattice(height, radius)),
    // Whether a cell shows bare rock: its cover is stripped and it stands
    // at least its own width above a neighbour on the `ground` a scene draws.
    rocky: (x: number, z: number, ground: Field) => {
      if (!onGrid(x, z) || cover(index(x), index(z)) >= 0.15) return false;
      const h = ground(x, z);
      return [-cell, cell].some(d => h - ground(x + d, z) >= cell || h - ground(x, z + d) >= cell);
    },
  };
}
