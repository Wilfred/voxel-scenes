import { cardinal, cellKey, parseCell } from "./cells";
import type { Field } from "./sites";

type Point = [number, number];
type Step = { x: number; z: number; cost: number; previous?: Step };

// A binary min-heap on step cost keeps the search near-linear on large grids.
// Among equal costs, the most recently queued step leaves first.
function frontier() {
  const heap: Step[] = [];
  const order = new Map<Step, number>();
  const before = (a: Step, b: Step) => a.cost < b.cost || (a.cost === b.cost && order.get(a)! > order.get(b)!);
  return {
    get size() {
      return heap.length;
    },
    push(step: Step) {
      order.set(step, order.size);
      let i = heap.push(step) - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (!before(heap[i], heap[parent])) break;
        [heap[parent], heap[i]] = [heap[i], heap[parent]];
        i = parent;
      }
    },
    pop() {
      const top = heap[0],
        last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const left = 2 * i + 1,
            right = left + 1;
          let least = i;
          if (left < heap.length && before(heap[left], heap[least])) least = left;
          if (right < heap.length && before(heap[right], heap[least])) least = right;
          if (least === i) break;
          [heap[least], heap[i]] = [heap[i], heap[least]];
          i = least;
        }
      }
      return top;
    },
  };
}

// Between destinations, prefer dry, gently sloping ground. A short search
// corridor lets the trail skirt a ledge without taking it across the valley.
// Treads already laid and the ends of a route keep their heights, so a step
// between two of them must rise no more than one terrain layer.
function connect(
  from: Point,
  to: Point,
  elevation: Field,
  dry: (x: number, z: number) => boolean,
  tiles: Map<string, number>,
  ends: Set<string>,
) {
  const layer = 0.5;
  const height = (x: number, z: number) => tiles.get(cellKey(x, z)) ?? elevation(x, z);
  const fixed = (key: string) => tiles.has(key) || ends.has(key);
  const queue = frontier();
  queue.push({ x: from[0], z: from[1], cost: 0 });
  const costs = new Map<string, number>([[cellKey(...from), 0]]);
  while (queue.size) {
    const here = queue.pop();
    if (here.cost !== costs.get(cellKey(here.x, here.z))) continue;
    if (here.x === to[0] && here.z === to[1]) {
      const segment: Point[] = [];
      for (let p: Step | undefined = here; p?.previous; p = p.previous) segment.push([p.x, p.z]);
      return segment.reverse();
    }
    for (const [dx, dz] of cardinal) {
      const x = here.x + dx,
        z = here.z + dz;
      if (
        x < Math.min(from[0], to[0]) - 4 ||
        x > Math.max(from[0], to[0]) + 4 ||
        z < Math.min(from[1], to[1]) - 4 ||
        z > Math.max(from[1], to[1]) + 4 ||
        !dry(x, z)
      )
        continue;
      const rise = Math.abs(height(x, z) - height(here.x, here.z));
      if (rise > layer && fixed(cellKey(x, z)) && fixed(cellKey(here.x, here.z))) continue;
      const cost = here.cost + 1 + rise * rise * 5 + Math.hypot(x - to[0], z - to[1]) * 0.015;
      const key = cellKey(x, z);
      if (cost >= (costs.get(key) ?? Infinity)) continue;
      costs.set(key, cost);
      queue.push({ x, z, cost, previous: here });
    }
  }
  return undefined;
}

// Trails are laid on whole terrain cells. Each tread keeps its surface height,
// which may be cut below the natural ground to smooth the route.
export function terrainTrail(elevation: Field, dry: (x: number, z: number) => boolean) {
  const verge = new Set<string>();
  const tiles = new Map<string, number>();
  // Each walked route as surface points, for checking rises between treads.
  const routes: { x: number; z: number; y: number }[][] = [];
  // Lay a route where the terrain allows one, and report whether it could.
  function tryRoute(waypoints: Point[]) {
    const route = [waypoints[0]];
    const ends = new Set([cellKey(...waypoints[0]), cellKey(...waypoints[waypoints.length - 1])]);
    for (let i = 1; i < waypoints.length; i++) {
      const segment = connect(waypoints[i - 1], waypoints[i], elevation, dry, tiles, ends);
      if (!segment) return false;
      route.push(...segment);
    }
    const points: Point[] = [];
    const indices = new Map<string, number>();
    for (const p of route) {
      const key = cellKey(...p);
      const previous = indices.get(key);
      if (previous !== undefined) {
        for (const loop of points.splice(previous + 1)) indices.delete(cellKey(...loop));
      } else {
        indices.set(key, points.length);
        points.push(p);
      }
    }
    const existing = points.map(p => tiles.get(cellKey(...p)));
    const heights = points.map(([x, z], i) => existing[i] ?? elevation(x, z));
    // Wear down a local crest by one terrain layer. Level ground keeps its
    // original surface, including the woodland grid offset at the waterline.
    const layer = 0.5;
    const tread = heights.map((h, i) => {
      if (existing[i] !== undefined || i === 0 || i === heights.length - 1) return h;
      return h > heights[i - 1] && h > heights[i + 1] ? h - layer : h;
    });
    // Grade isolated high spots from both approaches. Endpoints meet the
    // existing doorstep or bridge landing; wear is cut into the terrain.
    for (let i = 1; i < tread.length - 1; i++) tread[i] = Math.min(tread[i], tread[i - 1] + layer);
    for (let i = tread.length - 2; i > 0; i--) tread[i] = Math.min(tread[i], tread[i + 1] + layer);
    const last = tread.length - 1;
    // An existing tread is a fixed landing anywhere the two routes meet.
    const approach = existing.map((h, i) => (i === 0 || i === last ? heights[i] : (h ?? -Infinity)));
    for (let i = 1; i <= last; i++) approach[i] = Math.max(approach[i], approach[i - 1] - layer);
    for (let i = last - 1; i >= 0; i--) approach[i] = Math.max(approach[i], approach[i + 1] - layer);
    for (let i = 0; i <= last; i++) {
      if (existing[i] !== undefined) continue;
      const [x, z] = points[i];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) verge.add(cellKey(x + dx, z + dz));
      }
      tiles.set(cellKey(x, z), Math.max(tread[i], approach[i]));
    }
    routes.push(points.map(([x, z]) => ({ x, z, y: tiles.get(cellKey(x, z))! })));
    return true;
  }
  return {
    routes,
    tryRoute,
    // Lay a route the scene depends on.
    route(waypoints: Point[]) {
      if (!tryRoute(waypoints)) throw new Error("No dry approach to trail destination");
    },
    has(x: number, z: number) {
      return tiles.has(cellKey(x, z));
    },
    // The tread height at a cell, if the trail crosses it.
    height(x: number, z: number) {
      return tiles.get(cellKey(x, z));
    },
    // Every cell the trail covers, in the order it was laid.
    cells() {
      return [...tiles.keys()].map(parseCell);
    },
    // Whether a cell is on or beside the trail.
    near(x: number, z: number) {
      return verge.has(cellKey(x, z));
    },
  };
}
