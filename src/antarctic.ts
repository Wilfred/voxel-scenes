import * as THREE from "three";
import { snowOnRoofs } from "./building";
import { cardinal, cellKey, parseCell, type Cell } from "./cells";
import { terrainDensity } from "./density";
import { beddedRock, weatheredLand } from "./erosion";
import { expeditionShip, shipReach } from "./expedition-ship";
import { fieldHut } from "./field-hut";
import { cameraSide, towardCamera } from "./framing";
import type { GenerateOptions, Generated } from "./landscape";
import { assetColours, palette } from "./palette";
import { penguinColony } from "./penguins";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange, levelGround } from "./sites";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { at, voxelBatch, type Box } from "./voxels";
import { gullsInFlight } from "./waterbirds";
import { riverDepthMap } from "./water";

const { smoothstep } = THREE.MathUtils;
const floor = -4;

// A hill, by its summit, the reach of its slopes and its height.
type Peak = { x: number; z: number; r: number; top: number; phase: number };

// An iceberg afloat, by its centre, half-length and half-width, height and
// turn. Bergs that have drifted a while are worn smooth and snowed over: a
// dome rolls down to a shelf at the waterline, a wedge has tipped so that it
// climbs to a cliff at one end, and a saddle joins two peaks.
type Berg = {
  kind: "dome" | "wedge" | "saddle";
  x: number;
  z: number;
  a: number;
  b: number;
  top: number;
  turn: number;
};

// The left, right, back and front of a stretch of water, in scene units.
type Area = [number, number, number, number];

// Bergs, floes, shore ice and the glacier's front stand on half-unit cells
// that quarter the terrain cells, each keyed by its lower corner.
const unit = 0.5;
const snap = (v: number) => Math.floor(v / unit) * unit;

// A rounded mound, by its middle and reach in a berg's own frame, where the
// berg reaches 1 each way.
const mound = (u: number, v: number, du: number, dv: number, reach: number) =>
  Math.sqrt(Math.max(0, 1 - ((u - du) ** 2 + (v - dv) ** 2) / reach ** 2));

// The height of a berg above a point, in whole half-units, and how far out
// from its middle the point lies, with its waterline at 1.
function bergAt(berg: Berg, px: number, pz: number, rough: number) {
  const c = Math.cos(berg.turn),
    s = Math.sin(berg.turn);
  const u = ((px - berg.x) * c + (pz - berg.z) * s) / berg.a,
    v = ((pz - berg.z) * c - (px - berg.x) * s) / berg.b;
  const angle = Math.atan2(v, u);
  const edge =
    Math.hypot(u, v) * (1 + 0.1 * Math.sin(3 * angle + berg.x) + 0.05 * Math.sin(5 * angle + berg.z)) + 0.12 * rough;
  const shape = {
    dome: () => Math.max(mound(u, v, 0.15, -0.1, 0.72), 0.5 * mound(u, v, -0.5, 0.1, 0.5)),
    wedge: () => Math.max(0, (u + 0.9) / 1.6) ** 1.3 * Math.sqrt(Math.max(0, 1 - v * v)),
    saddle: () =>
      Math.max(
        1 - 1.25 * Math.hypot(u + 0.3, v),
        0.62 - 0.9 * Math.hypot(u - 0.55, 0.8 * v),
        0.3 * mound(u, v, 0.1, 0, 0.8),
      ),
  }[berg.kind]();
  return { edge, top: Math.max(unit, Math.round((berg.top * shape + 0.5 * rough) / unit) * unit) };
}

// An icy sea below a far, snowy coast, where a glacier winds down between low
// hills and breaks off in a white wall. Bergs and floes drift round an
// expedition ship at anchor, and a field party's red hut stands on an islet
// beside a colony of penguins.
export function buildAntarctic({ seed, model, density }: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const between = (a: number, b: number) => a + random() * (b - a);
  const wildlife = wildlifeRandom(seed);
  const extent = sceneExtent(density, model, 160, [36, 34]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The land is laid out in scene units, with the sea toward +z. The hut's
  // islet stands near the origin, and the glacier comes down to the far coast
  // behind it and to its left.
  const bay = { left: between(-46, -41), right: between(-9, -6), head: between(-31, -27) };
  const islet = { x: between(3, 5), z: between(0, 2), a: between(9.5, 11.5), b: between(7, 8.5), phase: random() * 7 };
  const wander = random() * Math.PI * 2;
  // The coast juts out a little either side of the glacier, and falls away
  // to open sea on the right.
  const shoreline = (u: number) => {
    const beyond = Math.max(bay.left - u, u - bay.right, 0);
    const cape = 4 * smoothstep(beyond, 0, 6) - 8 * smoothstep(beyond, 14, 50);
    return bay.head + cape + 1.8 * Math.sin(u / 7 + wander) * smoothstep(beyond, 0, 6) - 110 * smoothstep(u, 2, 44);
  };
  // Distance to the sea in cells, negative in it. The land also ends inside
  // the edge of a vista, past the haze.
  const seaward = cachedLattice((x, z) => {
    const edge = model ? Infinity : radius - Math.max(Math.abs(x), Math.abs(z)) - 6;
    const du = (x / density - islet.x) / islet.a,
      dv = (z / density - islet.z) / islet.b;
    const lobes = 1 + 0.1 * Math.sin(2 * Math.atan2(dv, du) + islet.phase) + 0.08 * Math.sin(3 * Math.atan2(dv, du));
    const ashore = density * islet.b * (lobes - Math.hypot(du, dv));
    const coast = density * shoreline(x / density) - z;
    return Math.min(Math.max(coast, ashore) + 2.5 * relief(3 * x, 3 * z + 40), edge);
  }, radius + 10);
  const onIslet = (z: number) => z / density > bay.head + 9;

  // The glacier fills the head of the bay and narrows upstream, winding
  // between the hills to the ice cap.
  const middle = (bay.left + bay.right) / 2;
  const bend = between(3, 6) * (random() < 0.5 ? -1 : 1);
  const upstream = (v: number) => Math.max(0, bay.head - v);
  const flowline = (v: number) => middle - 0.3 * upstream(v) + bend * Math.sin(upstream(v) / 17);
  const halfWidth = (v: number) => {
    const t = upstream(v);
    return (bay.right - bay.left) / 2 + 2 - 9 * smoothstep(t, 2, 26) + 14 * smoothstep(t, 55, 90);
  };
  // Distance outside the glacier's margin in scene units, negative on the ice.
  const besideIce = (x: number, z: number) =>
    onIslet(z)
      ? Infinity
      : Math.abs(x / density - flowline(z / density)) - halfWidth(z / density) + 1.5 * relief(4 * x + 9, 4 * z);
  const front = between(6.5, 8);
  const iceSurface = (x: number, z: number) => {
    const t = upstream(z / density);
    const across = (x / density - flowline(z / density)) / halfWidth(z / density);
    return (
      front + 4 * (1 - Math.exp(-t / 26)) + 0.06 * t + 3 * smoothstep(t, 26, 34) - 1.2 * across * across + relief(x, z)
    );
  };

  // Crevasses open across the glacier where it speeds up toward its front,
  // bowed downstream by the faster ice in the middle. Weathering widens and
  // rounds them with the rest of the ice.
  const crevasse = (x: number, z: number) => {
    const across = x / density - flowline(z / density);
    const line = (z / density + 0.012 * across * across + 1.4 * relief(4 * x, 4 * z)) / 5;
    const strain = 1 - smoothstep(upstream(z / density), 4, 20);
    return line - Math.floor(line) < 0.25 ? 2.5 * strain : 0;
  };

  // Snowy hills stand either side of the glacier, with a higher range across
  // the skyline. They grow with the voxel density, though more slowly than the
  // land around them, to keep their place on the skyline.
  const stature = Math.sqrt(density / terrainDensity(1));
  const peak = (x: number, z: number, r: number, top: number): Peak => ({
    x,
    z,
    r,
    top: top * stature,
    phase: random() * 7,
  });
  const peaks = [
    peak(between(3, 8), between(-54, -49), between(19, 22), between(12, 15)),
    peak(bay.left - between(8, 14), between(-52, -46), 22, between(11, 15)),
  ];
  for (let u = -150; u <= 150; u += 32)
    peaks.push(peak(u + between(-9, 9), between(-98, -78), between(26, 34), between(16, 25)));
  function hills(x: number, z: number) {
    const u = x / density,
      v = z / density;
    let top = 0;
    for (const p of peaks) {
      const du = u - p.x,
        dv = v - p.z;
      const angle = Math.atan2(dv, du);
      // Broad spurs run down from the summit with hollows between them.
      const reach = p.r * (1 + 0.2 * Math.sin(3 * angle + p.phase) + 0.07 * Math.sin(5 * angle - p.phase));
      const f = 1 - Math.hypot(du, dv) / reach;
      if (f > 0) top = Math.max(top, p.top * f ** 1.2 * (1 + 0.25 * relief(2 * x + p.phase, 2 * z)));
    }
    // The range runs down to the open sea on the right.
    return top * (1 - smoothstep(u, 0, 28));
  }
  function landform(x: number, z: number) {
    if (seaward(x, z) <= 0) return 0;
    const inland = seaward(x, z) / density;
    const shore = 0.6 + 0.16 * inland + 0.8 * relief(1.5 * x, 1.5 * z) * smoothstep(inland, 2, 10);
    // The islet rises to a low hump behind the hut.
    if (onIslet(z)) return shore + 4 * smoothstep(inland, 1.5, 6) * smoothstep(x / density - islet.x, -1, 5);
    const land = shore + hills(x, z) * smoothstep(inland, 3, 14);
    const beside = besideIce(x, z);
    if (beside < 0) return iceSurface(x, z) - crevasse(x, z);
    return THREE.MathUtils.lerp(iceSurface(x, z), land, smoothstep(beside, 0, 7));
  }
  const onGlacier = (x: number, z: number) => besideIce(x, z) < 0;
  // Land and ice weather alike. The sea carries off what falls from the
  // glacier's front, where sound ice stands in cliffs and jointed ice slumps
  // back between them.
  const beds = beddedRock(seed);
  const weathered = weatheredLand(
    seed,
    radius + 2,
    landform,
    (x, z) => seaward(x, z) <= 0,
    (x, y, z) =>
      onGlacier(x, z) ? 0.35 + 0.65 * smoothstep(relief(6 * x, 6 * z), -0.25, 0.15) : 0.25 + 0.2 * beds(x, y, z),
  );

  // The ship lies at anchor in the bay, broadside to the opening view with
  // its bow toward the hut.
  const { left, right, head } = bay;
  const inBounds = (x: number, z: number) => Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1;
  const rim = (x: number, z: number, reach: number) =>
    Array.from({ length: 12 }, (_, k) => ({
      x: Math.round(x + reach * Math.cos((k * Math.PI) / 6)),
      z: Math.round(z + reach * Math.sin((k * Math.PI) / 6)),
    }));
  const berth = { x: between(-21, -16) * density, z: between(4, 7) * density };
  const ship = findSite(
    Math.round(left * density),
    Math.round(right * density),
    Math.round(head * density),
    Math.round(16 * density),
    1,
    (x, z) =>
      rim(x, z, shipReach + 2).every(p => inBounds(p.x, p.z) && seaward(p.x, p.z) < 0)
        ? Math.hypot(x - berth.x, z - berth.z)
        : Infinity,
  );
  if (!ship) throw new Error("No open water for the ship");
  const shipHeading = between(-0.3, 0.1);

  // Bergs calved from the front drift about the bay and out to sea.
  const bergs: Berg[] = [];
  const bergBeside = (b: Berg, x: number, z: number, gap: number) =>
    Math.hypot(x - b.x, z - b.z) < Math.max(b.a, b.b) + gap;
  const byShip = (x: number, z: number, gap: number) => Math.hypot(x - ship.x, z - ship.z) < shipReach + gap;
  // Whether a berg would stand between the ship and the opening camera.
  const toward = towardCamera(0);
  const fromShip = (x: number, z: number) => ({
    ahead: (x - ship.x) * toward.x + (z - ship.z) * toward.z,
    aside: (x - ship.x) * toward.z - (z - ship.z) * toward.x,
  });
  const hidesShip = (x: number, z: number, reach: number) => {
    const { ahead, aside } = fromShip(x, z);
    return ahead > 0 && ahead < 16 && Math.abs(aside) < shipReach + reach;
  };
  // The ship came in along a lead of open water, which widens toward the
  // viewer and bends to one side. The pack ice closes round it with a ragged
  // edge.
  const bendSide = random() < 0.5 ? -1 : 1;
  const inLead = (x: number, z: number, margin: number) => {
    const { ahead, aside } = fromShip(x, z);
    const s = Math.max(0, ahead / density);
    const reach = 9 + 0.32 * s + 5 * relief(3 * x + 200, 3 * z);
    return ahead > -5 * density && Math.abs(aside / density - (bendSide * s * s) / 90) < reach + margin / density;
  };
  const kinds: Berg["kind"][] = ["dome", "wedge", "saddle"];
  const lead = Math.floor(random() * kinds.length);
  function launch(size: number, top: number, area: Area) {
    const kind = kinds[(lead + bergs.length) % kinds.length];
    const a = size,
      b = size * between(0.6, 0.8);
    for (let attempt = 0; attempt < 60; attempt++) {
      const x = Math.round(between(area[0], area[1]) * density),
        z = Math.round(between(area[2], area[3]) * density);
      if (
        byShip(x, z, a + 1.5) ||
        hidesShip(x, z, a) ||
        inLead(x, z, a) ||
        bergs.some(other => bergBeside(other, x, z, a + 1.5))
      )
        continue;
      if (rim(x, z, a + 1.5).some(p => seaward(p.x, p.z) > 0 || (model && !inBounds(p.x, p.z)))) continue;
      bergs.push({ kind, x, z, a, b, top, turn: between(-0.6, 0.6) + (random() < 0.5 ? Math.PI : 0) });
      return;
    }
  }
  // One large berg to the left of the ship leads, with lesser ones behind it
  // and out to either side, and small weathered lumps between.
  launch(between(6, 7.5), between(4, 5), [left - 6, left + 12, 4, 13]);
  launch(between(3.5, 4.5), between(2.5, 3.5), [left + 6, right - 2, head + 5, 0]);
  launch(between(4, 5.5), between(2.5, 4), [right + 24, right + 44, head + 2, -4]);
  for (let i = 0; i < 4; i++) launch(between(4, 7), between(2.5, 4), [-100, left - 6, head + 6, 24]);
  for (let i = 0; i < 3; i++) launch(between(5, 8), between(3, 4.5), [40, 90, -60, 0]);
  for (let i = 0; i < 20; i++)
    launch(between(1.2, 2.6), between(0.8, 1.8), [left - 6, right + 40, head + 4, model ? 24 : 46]);

  const bergCells = new Map<string, { top: number; edge: number }>();
  for (const berg of bergs) {
    const reach = Math.ceil(1.5 * berg.a);
    for (let z = berg.z - reach; z <= berg.z + reach; z += unit)
      for (let x = berg.x - reach; x <= berg.x + reach; x += unit) {
        const cell = bergAt(berg, x + unit / 2, z + unit / 2, relief(9 * x, 9 * z));
        if (cell.edge < 1.3) bergCells.set(cellKey(x, z), cell);
      }
  }
  const bergCell = (x: number, z: number) => bergCells.get(cellKey(snap(x), snap(z)));

  function natural(x: number, z: number) {
    const sea = seaward(x, z);
    if (sea <= 0) return Math.max(floor + 0.5, -1 - Math.floor(-sea) / 2);
    return Math.max(0.5, Math.round(2 * weathered.height(x, z)) / 2);
  }
  let elevation = nearestCell(cachedLattice(natural, radius + 10));
  const wet = (x: number, z: number) => elevation(x, z) <= 0;

  const batch = voxelBatch();
  const { box } = batch;

  // The hut stands in the middle of the islet, below its hump.
  const unsafe = (x: number, z: number) => seaward(x, z) < 2 || !onIslet(z) || !inBounds(x, z);
  const hutAt = { x: Math.round(islet.x * density), z: Math.round((islet.z - 1) * density) };
  const hut = findSite(hutAt.x - 14, hutAt.x + 16, hutAt.z - 12, hutAt.z + 8, 1, (x, z) => {
    const range = footprintRange(elevation, x, z, [-2, 2], [-1, 2], unsafe);
    if (!range) return Infinity;
    return (range.high - range.low) * 6 + Math.hypot(x - hutAt.x, z - hutAt.z) * 0.4 + Math.abs(range.high - 2) * 0.5;
  });
  if (!hut) throw new Error("No level ground for the hut");
  const hutFloor = footprintRange(elevation, hut.x, hut.z, [-2, 2], [-1, 1])!.high;
  const hutBase = (x: number, z: number) => Math.abs(x - hut.x) <= 2 && z >= hut.z - 1 && z <= hut.z + 1;
  const ground = elevation;
  elevation = (x, z) => (hutBase(Math.round(x), Math.round(z)) ? hutFloor : ground(x, z));
  const snowy = snowOnRoofs(box, assetColours.snow);
  const chimney = fieldHut(at(snowy, hut.x, hutFloor, hut.z)).add(new THREE.Vector3(hut.x, hutFloor, hut.z));

  // A trodden way leads from the steps to the shore.
  const trail = terrainTrail(elevation, (x, z) => !wet(x, z) && !hutBase(x, z) && !onGlacier(x, z) && inBounds(x, z));
  const door = { x: hut.x, z: hut.z + 2 };
  const landing = findSite(hut.x - 12, hut.x + 2, hut.z + 2, hut.z + 20, 1, (x, z) =>
    seaward(x, z) > 0 && seaward(x, z) < 1.6 && !onGlacier(x, z) ? Math.hypot(x - hut.x + 5, z - hut.z - 8) : Infinity,
  );
  if (landing)
    trail.tryRoute([
      [door.x, door.z],
      [landing.x, landing.z],
    ]);

  // Sea ice still fast to the islet, and floes adrift.
  const iceTop = 0.25;
  const floes = new Set<string>();
  const onFloe = (x: number, z: number) => floes.has(cellKey(snap(x), snap(z)));
  const terrainCell = (v: number) => Math.round(v + unit / 2);
  // Whether a cell of ice would float on open water.
  const afloat = (x: number, z: number) => {
    const cx = terrainCell(x),
      cz = terrainCell(z);
    return inBounds(cx, cz) && seaward(cx, cz) <= 0 && !bergCell(x, z) && !byShip(x, z, 0.5);
  };
  const spanX = model ? radiusX : Math.min(radiusX, 100 * density),
    spanZ = model ? radiusZ : 62 * density;
  for (let z = snap(-10 * density); z <= spanZ; z += unit)
    for (let x = snap(bay.right * density); x <= Math.min(radiusX, 60 * density); x += unit) {
      const out = -seaward(terrainCell(x), terrainCell(z));
      const width = density * (0.8 + 2.4 * smoothstep(relief(2 * x + 31, 11), -0.3, 0.4));
      if (afloat(x, z) && out + 1.5 * relief(8 * x, 8 * z) < width) floes.add(cellKey(x, z));
    }
  const target = Math.round((model ? 26 : 140) * density);
  for (let attempt = 0, count = 0; attempt < 20 * target && count < target; attempt++) {
    const cx = snap((random() * 2 - 1) * spanX),
      cz = snap(between(bay.head * density, spanZ));
    const size = 1 + 3.4 * random() * random();
    const turn = random() * Math.PI * 2;
    // Floes gather in loose belts outside the lead.
    const belt = relief(1.6 * cx - 120, 2.6 * cz + 60);
    if (belt < -0.12 || inLead(cx, cz, size)) continue;
    const cells: Cell[] = [];
    const span = Math.ceil(size / unit) * unit;
    for (let z = cz - span; z <= cz + span; z += unit)
      for (let x = cx - span; x <= cx + span; x += unit) {
        const angle = Math.atan2(z - cz, x - cx);
        const edge = size * (1 + 0.2 * Math.sin(3 * angle + turn) + 0.12 * Math.cos(5 * angle - turn));
        if (Math.hypot(x - cx, z - cz) <= edge) cells.push({ x, z });
      }
    const clear = ({ x, z }: Cell) =>
      afloat(x, z) && [-1, 0, 1].every(i => [-1, 0, 1].every(j => !floes.has(cellKey(x + i * unit, z + j * unit))));
    if (cells.length < 4 || !cells.every(clear)) continue;
    count++;
    for (const cell of cells) floes.add(cellKey(cell.x, cell.z));
  }
  // Lay the ice row by row, so its cells merge into runs.
  const sheet = batch.terrainLayer();
  for (const { x, z } of [...floes].map(parseCell).sort((a, b) => a.z - b.z || a.x - b.x))
    sheet(x + unit / 2, iceTop - 0.25, z + unit / 2, unit, 0.5, unit, assetColours.snow);

  // Bergs are white with snow above the water. The sea wears a band of bare
  // ice at the foot of their cliffs, and their pale feet spread below it.
  const bergIce = batch.terrainLayer(),
    bergSnow = batch.terrainLayer();
  const rows = [...bergCells].map(([key, cell]) => ({ ...parseCell(key), ...cell }));
  for (const { x, z, top, edge } of rows.sort((a, b) => a.z - b.z || a.x - b.x)) {
    if (!inBounds(x, z)) continue;
    const afloat = edge < 1;
    const from = afloat ? -1.5 : -1,
      waterline = afloat ? (top >= 1 ? unit : 0) : -0.5;
    const cx = x + unit / 2,
      cz = z + unit / 2;
    bergIce(cx, (from + waterline) / 2, cz, unit, waterline - from, unit, palette.water.frozen);
    if (afloat) bergSnow(cx, (waterline + top) / 2, cz, unit, top - waterline, unit, assetColours.snow);
  }
  expeditionShip(box, ship.x, 0, ship.z, shipHeading);

  // Penguins gather on the islet in front of the hut, most of them
  // turned toward the viewer, with a few more out on a floe.
  const facingCamera = Math.atan2(-toward.z, toward.x);
  const standing = (x: number, z: number) => (onFloe(x, z) ? iceTop : elevation(x, z));
  const firm = (x: number, z: number) => {
    if (!inBounds(x, z)) return false;
    if (onFloe(x, z)) return cardinal.every(([dx, dz]) => onFloe(x + dx * unit, z + dz * unit));
    const cx = Math.round(x),
      cz = Math.round(z);
    return (
      !wet(cx, cz) &&
      !onGlacier(cx, cz) &&
      levelGround(elevation, cx, cz) &&
      elevation(cx, cz) <= 2.5 &&
      !trail.near(cx, cz)
    );
  };
  const birds: Cell[] = [];
  const apart = (x: number, z: number, others: Cell[], gap: number) =>
    others.every(p => Math.hypot(x - p.x, z - p.z) > gap);
  const shoreBox = {
    left: hut.x - 18 * density,
    right: hut.x + 14 * density,
    back: hut.z,
    front: hut.z + 18 * density,
  };
  const rookery = { x: hut.x - 5 * density, z: hut.z + 4 * density };
  const near = (x: number, z: number, p: Cell, reach: number) => 1 / (1 + (Math.hypot(x - p.x, z - p.z) / reach) ** 4);
  const colony = (count: number, habitat: (x: number, z: number) => number, area = shoreBox) => {
    const snapped = { left: snap(area.left), right: snap(area.right), back: snap(area.back), front: snap(area.front) };
    birds.push(...penguinColony(box, snapped, habitat, standing, wildlife, count, facingCamera));
  };
  colony(12, (x, z) => (firm(x, z) && apart(x, z, [hut], 4) ? near(x, z, rookery, 3 * density) : 0));
  const adrift = (x: number, z: number) => onFloe(x, z) && seaward(Math.round(x), Math.round(z)) < -7 && firm(x, z);
  const offshore = {
    left: bay.left * density,
    right: hut.x + 10 * density,
    back: bay.head * density,
    front: hut.z + 20 * density,
  };
  const before = birds.slice();
  colony(3, (x, z) => (adrift(x, z) && apart(x, z, before, 10) ? near(x, z, hut, 22 * density) : 0), offshore);

  const seen = cameraSide(0, hut, 0.6);
  gullsInFlight(
    box,
    { left: hut.x - 40, right: hut.x + 25, back: hut.z - 20, front: Math.min(radiusZ - 3, hut.z + 20) },
    elevation,
    (x, z) => (inBounds(x, z) && wet(x, z) && apart(x, z, [hut], 10) ? 0.2 + seen(x, z) : 0),
    harbourRandom(seed),
    2,
  );

  const land = landColumns(batch, { model, bounds });
  const rock = batch.terrainLayer(),
    ice = batch.terrainLayer(),
    snow = batch.terrainLayer();
  const column = (layer: Box, x: number, z: number, from: number, to: number, colour: number) => {
    if (to > from) layer(x, (from + to) / 2, z, 1, to - from, 1, colour);
  };
  eachCell(extent, random, (x, z) => {
    const path = trail.height(x, z);
    const h = path ?? elevation(x, z);
    if (wet(x, z)) {
      land.cell(x, z, h, seaward(x, z) > -3 ? palette.stone : palette.silt, { water: 0, bedrock: h - 0.5 });
      return;
    }
    const drop = Math.max(...cardinal.map(([dx, dz]) => h - elevation(x + dx, z + dz)));
    if (onGlacier(x, z)) {
      // The ice is white with snow and air to the waterline. Where it breaks
      // off it splits into narrower columns, some of them slumped.
      const foot = Math.min(0.5, h - 0.5);
      column(ice, x, z, floor, foot, palette.water.frozen);
      if (drop <= 1.5) {
        column(snow, x, z, foot, h, assetColours.snow);
        return;
      }
      for (const dz of [-0.25, 0.25])
        for (const dx of [-0.25, 0.25]) {
          const slump = Math.max(0, relief(23 * (x + dx), 23 * (z + dz)) + 0.1) * Math.min(drop, 6);
          const top = Math.max(foot + 0.5, h - Math.round(slump / unit) * unit);
          box(x + dx, (foot + top) / 2, z + dz, unit, top - foot, unit, assetColours.snow);
        }
      return;
    }
    // Snow lies deep over the rock. Only a few of the steepest crags shed it.
    const bare = drop > 1 && h > 6 && relief(5 * x + 70, 5 * z) + 0.35 * drop > 0.85;
    const cover = bare ? h : h - (drop > 1.5 ? 2.5 : 1.5);
    column(rock, x, z, floor, cover, palette.slate);
    column(snow, x, z, cover, h, path === undefined ? assetColours.snow : palette.water.frozen);
  });

  return {
    mesh: batch.buildMesh(),
    routes: trail.routes,
    chimneys: [chimney],
    focus: new THREE.Vector3(hut.x, hutFloor, hut.z),
    bounds,
    depth: riverDepthMap((x, z) => (bergCell(x, z) ? 1 : wet(x, z) ? -elevation(x, z) : 0), 2 * radius + 1),
  };
}
