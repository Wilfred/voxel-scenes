import type { Field } from "./sites";

// Hardness of the bedrock at a point and depth, from 0 (crumbling) to 1
// (resistant).
export type Hardness = (x: number, y: number, z: number) => number;

export type Weathered = {
  // The ground surface: bedrock and the loose cover over it.
  surface: Field;
  // The depth of loose cover: soil, scree and drift over the rock.
  cover: Field;
};

// Weather a landform of bare bedrock over the whole cells within `radius` of
// the origin. Rock crumbles into loose cover, fastest where it is soft and
// bare. Faces of rock steeper than its hardness allows collapse into scree on
// the ground below. Loose cover creeps downhill and slides off steep slopes,
// and runoff gathering in hollows strips it and cuts into the rock. Hard beds
// are left standing as scarps, bare where the cover has slid away, and the
// soft beds between them wear back into slopes of scree. The cells on the
// edge of the grid stay as they are. Points off the grid take the nearest
// edge cell.
export function weather(initial: Field, hardness: Hardness, radius: number, iterations = 100): Weathered {
  const half = Math.ceil(radius),
    span = 2 * half + 1,
    cells = span * span;
  const rock = new Float64Array(cells),
    cover = new Float64Array(cells).fill(0.4);
  for (let j = 0; j < span; j++) for (let i = 0; i < span; i++) rock[i + j * span] = initial(i - half, j - half);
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
  const exchange = (a: number, b: number) => {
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
  };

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
        const i = k % span;
        if (i === 0 || i === span - 1 || k < span || k >= cells - span) continue;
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

    for (let j = 1; j < span - 1; j++)
      for (let i = 1; i < span - 1; i++) {
        const k = i + j * span;
        rock[k] += dRock[k];
        cover[k] = Math.max(0, cover[k] + dCover[k]);
      }
  }

  const sample = (grid: Float64Array) => (x: number, z: number) => {
    const i = Math.min(span - 1, Math.max(0, Math.round(x) + half)),
      j = Math.min(span - 1, Math.max(0, Math.round(z) + half));
    return grid[i + j * span];
  };
  for (let k = 0; k < cells; k++) surface[k] = rock[k] + cover[k];
  return { surface: sample(surface), cover: sample(cover) };
}
