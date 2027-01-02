import * as THREE from "three";
import { cardinal, cellKey, parseCell, type Cell } from "./cells";
import { beddedRock, weatheredLand } from "./erosion";
import { cabinSize, fishingBoat, fishingBoatReach, fishingCabin, fishRack } from "./fishing";
import type { GenerateOptions, Generated } from "./landscape";
import { assetColours, grassShade, palette } from "./palette";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { quarterVoxel } from "./scale";
import { findSite, footprintRange } from "./sites";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { at, voxelBatch } from "./voxels";
import { gullsInFlight } from "./waterbirds";
import { riverDepthMap } from "./water";

const { smoothstep } = THREE.MathUtils;
const floor = -4;
// The top of the quays and of the lane behind them, clear of the highest tide.
const quayTop = 1.5;

// A fishing village in late winter. Cabins stand on stilts along a quay where
// a fjord meets the sea, with houses on the slope behind them and steep peaks
// over both shores.
export function buildFjord({ seed, model, density }: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  function between(a: number, b: number) {
    return a + random() * (b - a);
  }
  const extent = sceneExtent(density, model, 160, [36, 32]);
  const { radius, radiusX, radiusZ, bounds } = extent;
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1;
  }

  // The land is laid out in voxels at a density of 1, with the harbour toward +z
  // and the fjord running back on the right, along the view.
  const phase = random() * Math.PI * 2;
  function harbourShore(u: number) {
    // A low arm closes the harbour on the left.
    return 1.8 * Math.sin(u / 7 + phase) + 30 * smoothstep(-u, 38, 62);
  }
  function home(u: number, v: number) {
    return Math.min(harbourShore(u) - v, 11 + 2.5 * Math.sin(v / 12 + phase) + 0.25 * v - u);
  }
  function farShore(u: number, v: number) {
    return Math.min(u - 24 - 2 * Math.sin(v / 15 - phase) - 0.25 * v, -30 - v + 3 * Math.sin(u / 8));
  }
  const skerries = Array.from({ length: 5 }, (_, i) => ({
    x: [-34, -20, 22, 30, 6][i] + between(-4, 4),
    z: [20, 30, 12, 24, 34][i] + between(-4, 4),
    r: between(1.2, 2.8),
  }));
  function skerry(u: number, v: number) {
    return Math.max(...skerries.map(s => s.r - Math.hypot((u - s.x) / 1.5, v - s.z)));
  }
  // Distance to the sea in cells, negative in it. The land also ends inside
  // the edge of a vista, past the haze.
  const seaward = cachedLattice((x, z) => {
    const edge = model ? Infinity : radius - Math.max(Math.abs(x), Math.abs(z)) - 6;
    const u = x / density,
      v = z / density;
    const inland = density * Math.max(home(u, v), farShore(u, v), skerry(u, v));
    return Math.min(inland + 2 * relief(4 * x, 4 * z + 40), edge);
  }, radius + 10);

  const peaks = [
    { x: -22, z: -48, r: 27, top: 27 },
    { x: -48, z: -44, r: 30, top: 30 },
    { x: -74, z: -52, r: 34, top: 38 },
    { x: -28, z: -84, r: 28, top: 34 },
    { x: -62, z: -100, r: 36, top: 42 },
    { x: 36, z: -60, r: 25, top: 24 },
    { x: 28, z: -98, r: 30, top: 34 },
    { x: 100, z: -60, r: 38, top: 40 },
    { x: 0, z: -138, r: 34, top: 40 },
    { x: -100, z: -10, r: 30, top: 24 },
  ].map(p => ({
    x: p.x + between(-5, 5),
    z: p.z + between(-5, 5),
    r: p.r * between(0.9, 1.1),
    top: p.top * between(0.85, 1.15),
    phase: random() * 7,
  }));
  // The peaks grow with the density, though more slowly than the land around
  // them.
  const stature = Math.sqrt(density / 1.25);
  function mountains(x: number, z: number) {
    const u = x / density,
      v = z / density;
    let top = 0;
    for (const p of peaks) {
      const du = u - p.x,
        dv = v - p.z;
      const angle = Math.atan2(dv, du);
      // Sharp ridges run down from each summit with corries between them.
      const reach = p.r * (1 + 0.22 * Math.sin(3 * angle + p.phase) + 0.1 * Math.sin(5 * angle - p.phase));
      const f = 1 - Math.hypot(du, dv) / reach;
      if (f > 0) top = Math.max(top, stature * p.top * f ** 1.25 * (1 + 0.35 * relief(2.5 * x + p.phase, 2.5 * z)));
    }
    return top;
  }
  function landform(x: number, z: number) {
    const sea = seaward(x, z);
    if (sea <= 0) return 0;
    const inland = sea / density;
    const shore = 0.8 + 0.2 * Math.min(inland, 14) + 1.4 * relief(2 * x, 2 * z) * smoothstep(inland, 2, 9);
    return shore + mountains(x, z) * smoothstep(inland, 3, 12);
  }
  const beds = beddedRock(seed);
  const weathered = weatheredLand(
    seed,
    radius + 2,
    landform,
    (x, z) => seaward(x, z) <= 0,
    (x, y, z) => 0.35 + 0.45 * beds(x, y, z),
  );
  function natural(x: number, z: number) {
    const sea = seaward(x, z);
    if (sea <= 0) return Math.max(floor + 0.5, -1 - Math.floor(-sea) / 2);
    return Math.max(0.5, Math.round(2 * weathered.height(x, z)) / 2);
  }
  const ground = nearestCell(cachedLattice(natural, radius + 10));
  // Ground levelled for the lane and the buildings.
  const levelled = new Map<string, number>();
  function elevation(x: number, z: number) {
    const cx = Math.round(x),
      cz = Math.round(z);
    return levelled.get(cellKey(cx, cz)) ?? ground(cx, cz);
  }
  function wet(x: number, z: number) {
    return elevation(x, z) <= 0;
  }

  const batch = voxelBatch();
  const { box } = batch;
  const { red, white, yellow, wood } = palette;
  const chimneys: THREE.Vector3[] = [];
  const buildings: { left: number; right: number; back: number; front: number }[] = [];
  function underBuilding(x: number, z: number, margin = 0.5) {
    return buildings.some(
      b => x > b.left - margin && x < b.right + margin && z > b.back - margin && z < b.front + margin,
    );
  }
  function raise(x: number, y: number, front: number, design: number, wall: number) {
    const size = cabinSize(design);
    const z = front - size.front;
    buildings.push({ left: x + size.left, right: x + size.right, back: z + size.back, front });
    chimneys.push(fishingCabin(at(box, x, y, z), design, wall).add(new THREE.Vector3(x, y, z)));
  }

  // A post from the sea bed or shore up to a height, in whole quarter voxels.
  function post(x: number, z: number, top: number) {
    const foot = Math.min(top - quarterVoxel, elevation(x, z) - quarterVoxel);
    box(x, (foot + top) / 2, z, quarterVoxel, top - foot, quarterVoxel, wood);
  }

  // The quay runs in short straight lengths that follow the shore, each with a
  // few cabins behind it and an alley back to the lane.
  const deck = new Set<string>();
  const left = Math.round(-25 * density),
    right = Math.round(5 * density);
  const lane: [number, number][] = [];
  const paint = [red, red, yellow, red, red, white, red, red];
  let built = 0,
    previous: number | undefined;
  for (let x = left; x < right;) {
    const designs = built === 0 ? [0, 1] : [0, 1, 0, 2].slice((built * 3) % 3, 2 + ((built + 1) % 2));
    if (built === 2) designs.splice(1, 0, 2);
    const plots: { design: number; x: number }[] = [];
    let edge = x + 1.5;
    for (const design of designs) {
      const size = cabinSize(design);
      plots.push({ design, x: edge - size.left });
      edge += size.right - size.left + 1 + Math.round(random() * 2) / 2;
    }
    const end = Math.ceil(edge);
    // The fronts stand over the water and the backs on the shore.
    let shore = 0;
    for (let cx = x; cx <= end; cx++) {
      let z = Math.round(density * 6);
      while (z > -20 && ground(cx, z) <= 0) z--;
      shore += z / (end - x + 1);
    }
    let row = Math.round(shore) + 2;
    if (previous !== undefined) {
      if (Math.abs(row - previous) < 2) row = previous + (row < previous ? -2 : 2);
      row = THREE.MathUtils.clamp(row, previous - 3, previous + 3);
    }
    for (let cx = x; cx <= end; cx++) {
      deck.add(cellKey(cx, row)).add(cellKey(cx, row + 1));
      for (const z of [row - 6, row - 5, row - 4]) levelled.set(cellKey(cx, z), quayTop);
    }
    const from = Math.min(row, previous ?? row),
      to = Math.max(row, previous ?? row);
    for (let z = from - 3; z <= to + 1; z++) deck.add(cellKey(x, z));
    for (let z = from - 6; z <= to - 4; z++) levelled.set(cellKey(x, z), quayTop);
    lane.push([x, row - 5], [end, row - 5]);
    for (const plot of plots) {
      raise(plot.x, quayTop, row - 0.5, plot.design, paint[built % paint.length]);
      built++;
    }
    previous = row;
    x = end + 1;
  }
  const lastRow = previous!;

  // Keep the ground below the quay and the floors over it.
  for (const key of deck) {
    const { x, z } = parseCell(key);
    levelled.set(key, Math.min(ground(x, z), quayTop - 0.5));
  }
  const stilted = buildings.slice();
  for (const b of stilted) {
    for (let z = Math.round(b.back); z <= Math.round(b.front); z++)
      for (let x = Math.round(b.left); x <= Math.round(b.right); x++)
        levelled.set(cellKey(x, z), Math.min(ground(x, z), quayTop - 0.5));
    const width = b.right - b.left,
      depth = b.front - b.back;
    box((b.left + b.right) / 2, quayTop - 1 / 8, (b.back + b.front) / 2, width, quarterVoxel, depth, wood);
    const across = Math.round(width),
      along = Math.round(depth);
    for (let i = 0; i <= across; i++)
      for (let j = 0; j <= along; j++) {
        if (i % across && j % along) continue;
        const px = b.left + 1 / 8 + Math.round((4 * i * (width - quarterVoxel)) / across) / 4,
          pz = b.back + 1 / 8 + Math.round((4 * j * (depth - quarterVoxel)) / along) / 4;
        post(px, pz, quayTop - quarterVoxel);
      }
  }

  // A pier runs out from the quay with the fleet lying off it.
  const pier = { x: Math.round(-7 * density), from: 0, to: 0 };
  while (!deck.has(cellKey(pier.x, pier.from))) pier.from++;
  while (deck.has(cellKey(pier.x, pier.from))) pier.from++;
  pier.to = pier.from + 6;
  for (let z = pier.from; z <= pier.to; z++) deck.add(cellKey(pier.x, z)).add(cellKey(pier.x + 1, z));

  const planks = batch.terrainLayer();
  for (const { x, z } of [...deck].map(parseCell).sort((a, b) => a.z - b.z || a.x - b.x)) {
    planks(x, quayTop - 1 / 8, z, 1, quarterVoxel, 1, wood);
    // Piles stand under the outer edges, every other cell.
    for (const [dx, dz] of cardinal) {
      if (deck.has(cellKey(x + dx, z + dz)) || (dx ? z : x) % 2) continue;
      post(x + dx * 0.375 + (dz ? 1 / 8 : 0), z + dz * 0.375 + (dx ? 1 / 8 : 0), quayTop - quarterVoxel);
    }
  }

  // Boats lie beside the pier and at moorings in the harbour.
  const harbour = harbourRandom(seed);
  const paints = [assetColours.boat.blue, white, palette.darkGreen];
  const fleet: Cell[] = [];
  function moor(x: number, z: number, heading: number) {
    fishingBoat(box, x, 0, z, heading, paints[(seed + fleet.length) % paints.length]);
    fleet.push({ x, z });
  }
  moor(pier.x + 1.5 + 1.125, pier.from + 3.5, -Math.PI / 2);
  for (let i = 0; i < 2; i++) {
    const wanted = {
      x: pier.x + density * (i ? 21 : 10) + 4 * (harbour() - 0.5),
      z: pier.from + density * (i ? -2 : 9) + 4 * (harbour() - 0.5),
    };
    const site = findSite(
      Math.round(wanted.x) - 10,
      Math.round(wanted.x) + 10,
      lastRow + 3,
      lastRow + 30,
      1,
      (x, z) => {
        if (!inBounds(x, z) || fleet.some(b => Math.hypot(x - b.x, z - b.z) < 7)) return Infinity;
        for (let k = 0; k < 12; k++) {
          const px = Math.round(x + (fishingBoatReach + 1) * Math.cos((k * Math.PI) / 6)),
            pz = Math.round(z + (fishingBoatReach + 1) * Math.sin((k * Math.PI) / 6));
          if (elevation(px, pz) > -1 || deck.has(cellKey(px, pz))) return Infinity;
        }
        return Math.hypot(x - wanted.x, z - wanted.z);
      },
    );
    if (site) moor(site.x, site.z, -0.5 + 0.8 * harbour());
  }

  // Painted houses stand on the slope behind the lane, each with a path down.
  const trail = terrainTrail(
    elevation,
    (x, z) => !wet(x, z) && !deck.has(cellKey(x, z)) && !underBuilding(x, z) && inBounds(x, z),
  );
  trail.tryRoute(lane);
  const houses = [
    { design: 1, wall: white },
    { design: 2, wall: red },
    { design: 1, wall: yellow },
    { design: 0, wall: red },
  ];
  houses.forEach(({ design, wall }, i) => {
    const size = cabinSize(design);
    const wantedX = left + ((i + 0.6) / houses.length) * (right - left);
    const site = findSite(left, right, lastRow - 22, lastRow - 9, 1, (x, z) => {
      if (buildings.some(b => Math.abs(x - (b.left + b.right) / 2) < 6 && Math.abs(z - (b.back + b.front) / 2) < 7))
        return Infinity;
      const range = footprintRange(elevation, x, z, [-2, 2], [-2, 2], (px, pz) => wet(px, pz) || trail.near(px, pz));
      if (!range || range.high - range.low > 2 || range.low > 8) return Infinity;
      return 4 * (range.high - range.low) + 0.6 * Math.abs(x - wantedX) - 0.8 * range.low;
    });
    if (!site) return;
    const y = elevation(site.x, site.z + 2);
    const front = site.z + 1;
    raise(site.x, y, front, design, wall);
    const depth = size.front - size.back;
    box(site.x, y - 0.75, front - depth / 2, size.right - size.left, 1.5, depth, palette.stone);
    for (let z = Math.round(front - depth); z <= site.z + 1; z++)
      for (let x = Math.round(site.x + size.left); x <= Math.round(site.x + size.right); x++)
        levelled.set(cellKey(x, z), y);
    const near = trail
      .cells()
      .sort((a, b) => Math.hypot(a.x - site.x, a.z - front) - Math.hypot(b.x - site.x, b.z - front));
    if (near[0])
      trail.tryRoute([
        [site.x, site.z + 2],
        [near[0].x, near[0].z],
      ]);
  });

  // Fish dry on racks on the windy point and behind the lane.
  const racks: Cell[] = [];
  for (let i = 0; i < 4; i++) {
    const site = findSite(left - 8, Math.round(13 * density), lastRow - 16, lastRow + 4, 1, (x, z) => {
      if (racks.some(r => Math.abs(x - r.x) < 6 && Math.abs(z - r.z) < 3)) return Infinity;
      const range = footprintRange(
        elevation,
        x,
        z,
        [-2, 2],
        [-1, 1],
        (px, pz) => wet(px, pz) || trail.near(px, pz) || deck.has(cellKey(px, pz)) || underBuilding(px, pz, 1),
      );
      if (!range || range.high - range.low > 0.5) return Infinity;
      return 6 * (range.high - range.low) + Math.hypot(x - right - 4, z - lastRow + 5);
    });
    if (!site) break;
    racks.push(site);
    const y = elevation(site.x, site.z);
    for (let z = site.z - 1; z <= site.z + 1; z++)
      for (let x = site.x - 2; x <= site.x + 2; x++) levelled.set(cellKey(x, z), y);
    fishRack(at(box, site.x, y, site.z));
  }

  const focus = new THREE.Vector3(Math.round((left + right) / 2) + 6, quayTop, lastRow);
  gullsInFlight(
    box,
    { left: left - 10, right: right + 20, back: lastRow - 6, front: lastRow + 20 },
    elevation,
    (x, z) => (inBounds(x, z) && wet(x, z) ? 1 : 0),
    wildlifeRandom(seed),
    4,
  );

  const land = landColumns(batch, { model, bounds });
  const rock = batch.terrainLayer(),
    top = batch.terrainLayer();
  eachCell(extent, random, (x, z) => {
    const path = trail.height(x, z);
    const h = path ?? elevation(x, z);
    if (h <= 0) {
      land.cell(x, z, h, seaward(x, z) > -3 ? palette.darkStone : palette.silt, { water: 0, bedrock: h - 0.5 });
      return;
    }
    // Snow lies deep over the slopes and slides off the steepest faces, which
    // stand as bare rock. Spray keeps it off the lowest rocks, and turf shows
    // through near the shore.
    const drop = Math.max(...cardinal.map(([dx, dz]) => h - elevation(x + dx, z + dz)));
    const steepness = Math.max(...cardinal.map(([dx, dz]) => h - elevation(x + 2 * dx, z + 2 * dz)));
    const bare = h > 3 && steepness + 2.5 * relief(6 * x + 20, 6 * z) > 2.6;
    const thaw = relief(5 * x + 70, 5 * z) + 0.1;
    const crag = h > 6 ? palette.slate : palette.stone;
    if (path !== undefined || h <= 1 || bare) {
      rock(x, (floor + h - 0.5) / 2, z, 1, h - 0.5 - floor, 1, crag);
      top(x, h - 0.25, z, 1, 0.5, 1, path === undefined ? crag : palette.tan);
      return;
    }
    const turf = thaw > 0.07 * h;
    const cover = turf ? 0.5 : Math.min(h - 0.5, Math.max(1, drop));
    rock(x, (floor + h - cover) / 2, z, 1, h - cover - floor, 1, crag);
    top(x, h - cover / 2, z, 1, cover, 1, turf ? grassShade(0.3) : assetColours.snow);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    chimneys: [chimneys[1], chimneys[3]].filter(Boolean),
    focus,
    bounds,
    depth: riverDepthMap((x, z) => (wet(x, z) ? -elevation(x, z) : 0), 2 * radius + 1),
  };
}
