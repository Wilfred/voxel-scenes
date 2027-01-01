import * as THREE from "three";
import { snowOnRoofs } from "./building";
import { cardinal, cellKey, parseCell, type Cell } from "./cells";
import { terrainDensity } from "./density";
import { beddedRock, weatheredLand } from "./erosion";
import { fieldHut, pyramidTent, sledge } from "./field-hut";
import { cameraSide, towardCamera } from "./framing";
import { plannedIceCoast, type Area } from "./ice-coast";
import type { GenerateOptions, Generated } from "./landscape";
import { assetColours, palette } from "./palette";
import { penguinColony } from "./penguins";
import { orca } from "./orca";
import { expeditionShip, expeditionYacht, shipReach, yachtReach } from "./polar-boats";
import { cellNoise, harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange, levelGround, weightedSite } from "./sites";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { terrainTrail } from "./trails";
import { cardsFor } from "./variety";
import { at, turned, voxelBatch, type Box } from "./voxels";
import { gullsInFlight } from "./waterbirds";
import { blockStride } from "./surface";
import { riverDepthMap } from "./water";

const { smoothstep } = THREE.MathUtils;
const floor = -4;

// An iceberg afloat, by its centre, half-length and half-width, height and
// turn. Bergs that have drifted a while are worn smooth and snowed over: a
// dome rolls down to a shelf at the waterline, a wedge has tipped so that it
// climbs to a cliff at one end, and a saddle joins two peaks. The sea has worn
// right through an arch, and a castle has split into towers.
const bergKinds = ["dome", "arch", "wedge", "castle", "saddle"] as const;
type Berg = {
  kind: (typeof bergKinds)[number];
  x: number;
  z: number;
  a: number;
  b: number;
  top: number;
  turn: number;
};

// Bergs, floes, shore ice and the glacier's front stand on half-voxel cells
// that quarter the terrain cells, each keyed by its lower corner.
const halfVoxel = 0.5;
function snap(v: number): number {
  return Math.floor(v / halfVoxel) * halfVoxel;
}

// A rounded mound, by its middle and reach in a berg's own frame, where the
// berg reaches 1 each way.
function mound(u: number, v: number, du: number, dv: number, reach: number): number {
  return Math.sqrt(Math.max(0, 1 - ((u - du) ** 2 + (v - dv) ** 2) / reach ** 2));
}

// A steep tower in a berg's own frame, its top worn to a slope.
function tower(u: number, v: number, du: number, dv: number, reach: number): number {
  const r = Math.hypot(u - du, v - dv) / reach;
  return Math.max(0, Math.min(1 - 0.3 * r, 3 * (1 - r)));
}

// The height of a berg above a point, in whole half-voxels, how far out from
// its middle the point lies, with its waterline at 1, and the height of any
// opening worn beneath it.
function bergAt(berg: Berg, px: number, pz: number, rough: number): { edge: number; top: number; under: number } {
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
    arch: () => (1 - 0.35 * Math.max(0, u + 0.2)) * Math.max(0, 1 - Math.abs(u) ** 3) * Math.max(0, 1 - v * v) ** 0.4,
    castle: () =>
      Math.max(
        tower(u, v, -0.3, 0, 0.42),
        0.7 * tower(u, v, 0.35, -0.1, 0.36),
        0.42 * tower(u, v, 0.05, 0.45, 0.34),
        0.25 * mound(u, v, 0, 0, 0.95),
      ),
  }[berg.kind]();
  function halves(height: number) {
    return Math.round(height / halfVoxel) * halfVoxel;
  }
  const top = Math.max(halfVoxel, halves(berg.top * shape + 0.5 * rough));
  const opening = berg.kind === "arch" ? 1 - ((u - 0.05) / 0.44) ** 2 : 0;
  const under = opening > 0 ? halves(0.62 * berg.top * Math.sqrt(opening)) : 0;
  return { edge, top: Math.max(top, under && under + 1), under };
}

// An icy sea below a far, snowy coast, with bergs and floes adrift and an islet
// where people have landed or penguins have the snow to themselves. The cards
// shape the coast and set what has come to the islet. Most days a vessel lies
// off it, and half of them mirror the layout left to right.
export function buildAntarctic({
  seed,
  model,
  density,
  cards = cardsFor("antarctic", seed)!,
}: GenerateOptions): Generated {
  const { plan, feature } = cards;
  const random = seededRandom(seed),
    relief = terrainField(seed);
  function between(a: number, b: number) {
    return a + random() * (b - a);
  }
  const wildlife = wildlifeRandom(seed);
  const extent = sceneExtent(density, model, 160, [36, 34]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The land is laid out in voxels at a density of 1, with the open sea toward +z. The
  // islet stands near the origin, with the coast behind it and to its left.
  const plannedCoast = plannedIceCoast(plan, random);
  const { coast, ice, packed, peaks: hillsides, taper, islet: shape, bergs: planned } = plannedCoast;
  const mirrored = random() < 0.5;
  const visitors = {
    hut: ["yacht", "ship", "yacht", undefined],
    camp: ["ship", "yacht", "ship", undefined],
    rookery: ["yacht", "ship", "yacht", undefined],
  }[feature];
  const vessel = visitors ? visitors[Math.floor(random() * visitors.length)] : feature;
  const islet = {
    x: between(3, 5),
    z: between(0, 2),
    a: shape.a,
    b: shape.b,
    hump: feature === "rookery" ? 1.5 : shape.hump,
    phase: random() * 7,
  };
  // People settle toward one end of the islet and leave the other to the
  // penguins. Half the islets have a crag at the back, clear of the view.
  const settled = { x: islet.x + 2.5, z: islet.z - 1 };
  const crag =
    random() < 0.5
      ? { x: islet.x + between(-4, 0), z: islet.z - 0.5 * islet.b, r: between(4, 5.5), top: between(8, 12) }
      : undefined;
  function ashore(u: number, v: number) {
    const du = (u - islet.x) / islet.a,
      dv = (v - islet.z) / islet.b;
    const angle = Math.atan2(dv, du);
    const lobes = 1 + 0.1 * Math.sin(2 * angle + islet.phase) + 0.08 * Math.sin(3 * angle);
    return islet.b * (lobes - Math.hypot(du, dv));
  }
  // Distance to the sea in cells, negative in it. The land also ends inside
  // the edge of a vista, past the haze.
  const seaward = cachedLattice((x, z) => {
    const edge = model ? Infinity : radius - Math.max(Math.abs(x), Math.abs(z)) - 6;
    const inland = density * Math.max(coast(x / density, z / density), ashore(x / density, z / density));
    return Math.min(inland + 2.5 * relief(3 * x, 3 * z + 40), edge);
  }, radius + 10);
  function onIslet(x: number, z: number) {
    return ashore(x / density, z / density) > Math.max(-4, coast(x / density, z / density));
  }

  // Distance outside the flowing ice's margin in voxels, negative on it.
  function besideIce(x: number, z: number) {
    return !ice || onIslet(x, z) ? Infinity : ice.beside(x / density, z / density) + 1.5 * relief(4 * x + 9, 4 * z);
  }
  function iceSurface({ upstream, across, front, rise }: NonNullable<typeof ice>, x: number, z: number) {
    const t = upstream(z / density);
    const climb = 4 * (1 - Math.exp(-t / 26)) + 0.06 * t + 3 * smoothstep(t, 26, 34);
    return front + rise * climb - 1.2 * across(x / density, z / density) ** 2 + relief(x, z);
  }

  // Crevasses open across a glacier where it speeds up toward its front,
  // bowed downstream by the faster ice in the middle. Weathering widens and
  // rounds them with the rest of the ice.
  function crevasse({ upstream, across, crevassed }: NonNullable<typeof ice>, x: number, z: number) {
    if (!crevassed) return 0;
    const bow = 5 * across(x / density, z / density) ** 2;
    const line = (z / density + bow + 1.4 * relief(4 * x, 4 * z)) / 5;
    const strain = 1 - smoothstep(upstream(z / density), 4, 20);
    return line - Math.floor(line) < 0.25 ? 2.5 * strain : 0;
  }

  // The hills grow with the voxel density, though more slowly than the land
  // around them, to keep their place on the skyline.
  const stature = Math.sqrt(density / terrainDensity(1));
  function hills(x: number, z: number) {
    const u = x / density,
      v = z / density;
    let top = 0;
    for (const p of hillsides) {
      const du = u - p.x,
        dv = v - p.z;
      const angle = Math.atan2(dv, du);
      // Broad spurs run down from the summit with hollows between them.
      const reach = p.r * (1 + 0.2 * Math.sin(3 * angle + p.phase) + 0.07 * Math.sin(5 * angle - p.phase));
      const f = 1 - Math.hypot(du, dv) / reach;
      if (f > 0) top = Math.max(top, stature * p.top * f ** 1.2 * (1 + 0.25 * relief(2 * x + p.phase, 2 * z)));
    }
    return top * taper(u);
  }
  function landform(x: number, z: number) {
    if (seaward(x, z) <= 0) return 0;
    const inland = seaward(x, z) / density;
    const shore = 0.6 + 0.16 * inland + 0.8 * relief(1.5 * x, 1.5 * z) * smoothstep(inland, 2, 10);
    // The islet rises to a low hump at the back.
    if (onIslet(x, z)) {
      const hump = islet.hump * smoothstep(inland, 1.5, 6) * smoothstep(x / density - islet.x, -1, 5);
      const slope = crag ? 1 - Math.hypot(x / density - crag.x, z / density - crag.z) / crag.r : 0;
      return shore + Math.max(hump, crag && slope > 0 ? crag.top * slope ** 0.8 * smoothstep(inland, 0, 2) : 0);
    }
    const land = shore + hills(x, z) * smoothstep(inland, 3, 14);
    const beside = besideIce(x, z);
    if (!ice || beside > 7) return land;
    const surface = iceSurface(ice, x, z);
    return beside < 0 ? surface - crevasse(ice, x, z) : THREE.MathUtils.lerp(surface, land, smoothstep(beside, 0, 7));
  }
  function onGlacier(x: number, z: number) {
    return besideIce(x, z) < 0;
  }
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

  // A ship at anchor, a vessel under sail or, where nobody has come by sea, a
  // great berg lies off the islet, in full view.
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1;
  }
  function rim(x: number, z: number, reach: number) {
    return Array.from({ length: 12 }, (_, k) => ({
      x: Math.round(x + reach * Math.cos((k * Math.PI) / 6)),
      z: Math.round(z + reach * Math.sin((k * Math.PI) / 6)),
    }));
  }
  const berthReach = vessel ? { ship: shipReach, yacht: yachtReach }[vessel]! : between(6, 7.5);
  const mooring = { x: (vessel ? between(-21, -16) : between(-27, -21)) * density, z: between(4, 7) * density };
  const openWater = findSite(
    Math.round(-48 * density),
    Math.round(-6 * density),
    Math.round(-20 * density),
    Math.round(16 * density),
    1,
    (x, z) =>
      rim(x, z, berthReach + 2).every(p => inBounds(p.x, p.z) && seaward(p.x, p.z) < 0)
        ? Math.hypot(x - mooring.x, z - mooring.z)
        : Infinity,
  );
  if (!openWater) throw new Error("No open water off the islet");
  const berth: Cell = openWater;
  const vesselHeading = between(-0.3, 0.1);

  // Bergs calved from the front drift about the bay and out to sea.
  const bergs: Berg[] = [];
  function bergBeside(b: Berg, x: number, z: number, gap: number) {
    return Math.hypot(x - b.x, z - b.z) < Math.max(b.a, b.b) + gap;
  }
  function byBerth(x: number, z: number, gap: number) {
    return Math.hypot(x - berth.x, z - berth.z) < berthReach + gap;
  }
  // Whether a berg would stand between the berth and the opening camera.
  const toward = towardCamera(0);
  function fromBerth(x: number, z: number) {
    return {
      ahead: (x - berth.x) * toward.x + (z - berth.z) * toward.z,
      aside: (x - berth.x) * toward.z - (z - berth.z) * toward.x,
    };
  }
  function hidesBerth(x: number, z: number, reach: number) {
    const { ahead, aside } = fromBerth(x, z);
    return ahead > 0 && ahead < 16 && Math.abs(aside) < berthReach + reach;
  }
  // A lead of open water runs in to the berth. It widens toward the
  // viewer and bends to one side, and the pack ice closes round it with a ragged
  // edge.
  const bendSide = random() < 0.5 ? -1 : 1;
  function inLead(x: number, z: number, margin: number) {
    const { ahead, aside } = fromBerth(x, z);
    const s = Math.max(0, ahead / density);
    const reach = 9 + 0.32 * s + 5 * relief(3 * x + 200, 3 * z);
    return ahead > -5 * density && Math.abs(aside / density - (bendSide * s * s) / 90) < reach + margin / density;
  }
  const lead = Math.floor(random() * bergKinds.length);
  // An arch stands square to the opening view, so the sea shows through it.
  function bergTurn(kind: Berg["kind"], turn: number) {
    return kind === "arch" ? Math.atan2(-toward.x, toward.z) + 0.4 * turn : turn;
  }
  if (!vessel)
    bergs.push({
      kind: bergKinds[lead],
      ...berth,
      a: berthReach,
      b: berthReach * between(0.65, 0.8),
      top: between(4.5, 6),
      turn: bergTurn(bergKinds[lead], between(-0.4, 0.4)),
    });
  function launch(size: number, top: number, area: Area) {
    // Small bergs are too worn down to hold an arch or towers.
    const shaped = bergKinds[(lead + bergs.length) % bergKinds.length];
    const kind = top < 3 && (shaped === "arch" || shaped === "castle") ? "saddle" : shaped;
    const a = size,
      b = size * between(0.6, 0.8);
    for (let attempt = 0; attempt < 60; attempt++) {
      const x = Math.round(between(area[0], area[1]) * density),
        z = Math.round(between(area[2], area[3]) * density);
      if (
        byBerth(x, z, a + 1.5) ||
        hidesBerth(x, z, a) ||
        inLead(x, z, a) ||
        bergs.some(other => bergBeside(other, x, z, a + 1.5))
      )
        continue;
      if (rim(x, z, a + 1.5).some(p => seaward(p.x, p.z) > 0 || (model && !inBounds(p.x, p.z)))) continue;
      // A dome as tall as the rest would look like a ball.
      bergs.push({
        kind,
        x,
        z,
        a,
        b,
        top: kind === "dome" ? 0.7 * top : top,
        turn: bergTurn(kind, between(-0.6, 0.6)) + (random() < 0.5 ? Math.PI : 0),
      });
      return;
    }
  }
  // The bergs of the layout come first, with lesser ones out to either side
  // and small weathered lumps between.
  for (const { size, top, area } of planned) launch(size, top, area);
  for (let i = 0; i < 4; i++) launch(between(4, 7), between(2.5, 4), [-100, -50, -24, 24]);
  for (let i = 0; i < 3; i++) launch(between(5, 8), between(3, 4.5), [40, 90, -60, 0]);
  for (let i = 0; i < 20; i++) launch(between(1.2, 2.6), between(0.8, 1.8), [-50, 32, -26, model ? 24 : 46]);

  const bergCells = new Map<string, ReturnType<typeof bergAt>>();
  for (const berg of bergs) {
    const reach = Math.ceil(1.5 * berg.a);
    for (let z = berg.z - reach; z <= berg.z + reach; z += halfVoxel)
      for (let x = berg.x - reach; x <= berg.x + reach; x += halfVoxel) {
        const cell = bergAt(berg, x + halfVoxel / 2, z + halfVoxel / 2, relief(9 * x, 9 * z));
        if (cell.edge < 1.3) bergCells.set(cellKey(x, z), cell);
      }
  }
  function bergCell(x: number, z: number) {
    return bergCells.get(cellKey(snap(x), snap(z)));
  }

  function natural(x: number, z: number) {
    const sea = seaward(x, z);
    if (sea <= 0) return Math.max(floor + 0.5, -1 - Math.floor(-sea) / 2);
    return Math.max(0.5, Math.round(2 * weathered.height(x, z)) / 2);
  }
  let elevation = nearestCell(cachedLattice(natural, radius + 10));
  function wet(x: number, z: number) {
    return elevation(x, z) <= 0;
  }

  const batch = voxelBatch();
  const { box } = batch;

  // The hut or tents stand on level pads in the middle of the islet, the
  // first of them the focus, below its hump.
  const pads: (Cell & { half: number })[] = [];
  function onPad(x: number, z: number) {
    return pads.some(p => Math.abs(x - p.x) <= p.half && z >= p.z - 1 && z <= p.z + 1);
  }
  const ground = elevation;
  elevation = (x, z) => {
    const pad = pads.find(p => Math.abs(Math.round(x) - p.x) <= p.half && Math.abs(Math.round(z) - p.z) <= 1);
    return pad ? ground(pad.x, pad.z) : ground(x, z);
  };
  function unsafe(x: number, z: number) {
    return seaward(x, z) < 2 || !onIslet(x, z) || !inBounds(x, z);
  }
  // Find a pad `half` cells either side of its middle near an offset from the
  // islet's middle in voxels, clear of the others.
  function pitch(dx: number, dz: number, half: number) {
    const wanted = { x: Math.round((settled.x + dx) * density), z: Math.round((settled.z + dz) * density) };
    const site = findSite(wanted.x - 14, wanted.x + 14, wanted.z - 12, wanted.z + 8, 1, (x, z) => {
      if (pads.some(p => Math.abs(x - p.x) < half + p.half + 2 && Math.abs(z - p.z) < 5)) return Infinity;
      const range = footprintRange(ground, x, z, [-half, half], [-1, 2], unsafe);
      if (!range) return Infinity;
      return (
        (range.high - range.low) * 6 + Math.hypot(x - wanted.x, z - wanted.z) * 0.7 + Math.abs(range.high - 2) * 0.5
      );
    });
    if (site) pads.push({ ...site, half });
    return site && { ...site, y: ground(site.x, site.z) };
  }
  const snowy = snowOnRoofs(box, assetColours.snow);
  const chimneys: THREE.Vector3[] = [];
  function tentAt(dx: number, dz: number) {
    const site = pitch(dx, dz, 1);
    if (site) pyramidTent(at(box, site.x, site.y, site.z));
    return site;
  }
  let main: (Cell & { y: number }) | undefined;
  if (feature === "camp") {
    main = tentAt(0, 0);
    tentAt(-3.5, -1.5);
    tentAt(3.5, -1);
  } else if (feature !== "rookery") {
    // The islet is too small for more than one hut.
    main = pitch(0, 0, 2);
    if (main) {
      const { x, y, z } = main;
      const flue = fieldHut(at(snowy, x, y, z), feature === "hut" ? palette.yellow : palette.red);
      chimneys.push(flue.add(new THREE.Vector3(x, y, z)));
    }
  }
  // A party left ashore has its stores beside it.
  const load = main && visitors && pitch(-2.5, 3, 1);
  if (load) sledge(at(box, load.x, load.y, load.z));
  if (!main && feature !== "rookery") throw new Error("No level ground on the islet");
  const x0 = Math.round(islet.x * density),
    z0 = Math.round((islet.z - 1) * density);
  const hut = main ?? { x: x0, z: z0, y: elevation(x0, z0) };

  // A trodden way leads from the door to the nearest shore in front.
  const trail = terrainTrail(elevation, (x, z) => !wet(x, z) && !onPad(x, z) && onIslet(x, z) && inBounds(x, z));
  const landing =
    main &&
    findSite(hut.x - 12, hut.x + 2, hut.z + 2, hut.z + 20, 1, (x, z) =>
      seaward(x, z) > 0 && seaward(x, z) < 1.6 && onIslet(x, z) ? Math.hypot(x - hut.x + 2, z - hut.z - 8) : Infinity,
    );
  if (landing)
    trail.tryRoute([
      [hut.x, hut.z + 2],
      [landing.x, landing.z],
    ]);
  // Sea ice still fast to the islet, and floes adrift.
  const iceTop = 0.25;
  const floes = new Set<string>();
  function onFloe(x: number, z: number) {
    return floes.has(cellKey(snap(x), snap(z)));
  }
  function terrainCell(v: number) {
    return Math.round(v + halfVoxel / 2);
  }
  // Whether a cell of ice would float on open water.
  function afloat(x: number, z: number) {
    const cx = terrainCell(x),
      cz = terrainCell(z);
    return inBounds(cx, cz) && seaward(cx, cz) <= 0 && !bergCell(x, z) && !byBerth(x, z, 0.5);
  }
  const spanX = model ? radiusX : Math.min(radiusX, 100 * density),
    spanZ = model ? radiusZ : 62 * density;
  for (let z = snap(-12 * density); z <= spanZ; z += halfVoxel)
    for (let x = snap(-14 * density); x <= Math.min(radiusX, 26 * density); x += halfVoxel) {
      const out = -seaward(terrainCell(x), terrainCell(z));
      const width = density * (0.8 + 2.4 * smoothstep(relief(2 * x + 31, 11), -0.3, 0.4));
      if (afloat(x, z) && -ashore(x / density, z / density) < 5 && out + 1.5 * relief(8 * x, 8 * z) < width)
        floes.add(cellKey(x, z));
    }
  if (packed) {
    // Pack ice breaks into plates that nearly fit together, each nearest to its
    // own middle. The cracks between them open and close across the sea, and
    // a few plates have drifted off.
    const size = 7 * density;
    function middle(i: number, j: number) {
      return {
        x: (i + 0.15 + 0.7 * cellNoise(i, j, 0, seed)) * size,
        z: (j + 0.15 + 0.7 * cellNoise(i, j, 1, seed)) * size,
        adrift: cellNoise(i, j, 2, seed) < 0.1,
      };
    }
    const middles = new Map<string, ReturnType<typeof middle>>();
    function plate(i: number, j: number) {
      const key = cellKey(i, j);
      if (!middles.has(key)) middles.set(key, middle(i, j));
      return middles.get(key)!;
    }
    for (let z = snap(-64 * density); z <= spanZ; z += halfVoxel)
      for (let x = -snap(spanX); x <= spanX; x += halfVoxel) {
        if (!afloat(x, z) || floes.has(cellKey(x, z)) || inLead(x, z, 0)) continue;
        if (-ashore(x / density, z / density) < 5) continue;
        const i = Math.floor(x / size),
          j = Math.floor(z / size);
        let nearest = Infinity,
          next = Infinity,
          adrift = false;
        for (let dj = -2; dj <= 2; dj++)
          for (let di = -2; di <= 2; di++) {
            const p = plate(i + di, j + dj);
            const d = Math.hypot(x - p.x, z - p.z);
            if (d < nearest) {
              next = nearest;
              nearest = d;
              adrift = p.adrift;
            } else if (d < next) next = d;
          }
        const crack = 1 + 2.5 * smoothstep(relief(2 * x + 60, 2 * z), -0.1, 0.5);
        if (!adrift && next - nearest > crack) floes.add(cellKey(x, z));
      }
  }
  const target = packed ? 0 : Math.round((model ? 26 : 140) * density);
  for (let attempt = 0, count = 0; attempt < 20 * target && count < target; attempt++) {
    const cx = snap((random() * 2 - 1) * spanX),
      cz = snap(between(-32 * density, spanZ));
    const size = 1 + 3.4 * random() * random();
    const turn = random() * Math.PI * 2;
    // Floes gather in loose belts outside the lead.
    const belt = relief(1.6 * cx - 120, 2.6 * cz + 60);
    if (belt < -0.12 || inLead(cx, cz, size)) continue;
    const cells: Cell[] = [];
    const span = Math.ceil(size / halfVoxel) * halfVoxel;
    for (let z = cz - span; z <= cz + span; z += halfVoxel)
      for (let x = cx - span; x <= cx + span; x += halfVoxel) {
        const angle = Math.atan2(z - cz, x - cx);
        const edge = size * (1 + 0.2 * Math.sin(3 * angle + turn) + 0.12 * Math.cos(5 * angle - turn));
        if (Math.hypot(x - cx, z - cz) <= edge) cells.push({ x, z });
      }
    function clear({ x, z }: Cell) {
      return (
        afloat(x, z) &&
        [-1, 0, 1].every(i => [-1, 0, 1].every(j => !floes.has(cellKey(x + i * halfVoxel, z + j * halfVoxel))))
      );
    }
    if (cells.length < 4 || !cells.every(clear)) continue;
    count++;
    for (const cell of cells) floes.add(cellKey(cell.x, cell.z));
  }
  // Lay the ice row by row, so its cells merge into runs.
  const sheet = batch.terrainLayer();
  for (const { x, z } of [...floes].map(parseCell).sort((a, b) => a.z - b.z || a.x - b.x))
    sheet(x + halfVoxel / 2, iceTop - 0.25, z + halfVoxel / 2, halfVoxel, 0.5, halfVoxel, assetColours.snow);

  // Bergs are white with snow above the water. The sea wears a band of bare
  // ice at the foot of their cliffs, and their pale feet spread below it.
  const bergIce = batch.terrainLayer(),
    bergSnow = batch.terrainLayer();
  const rows = [...bergCells].map(([key, cell]) => ({ ...parseCell(key), ...cell }));
  for (const { x, z, top, edge, under } of rows.sort((a, b) => a.z - b.z || a.x - b.x)) {
    if (!inBounds(x, z)) continue;
    const afloat = edge < 1 && !under;
    const from = afloat ? -1.5 : -1,
      waterline = afloat ? (top >= 1 ? halfVoxel : 0) : -0.5;
    const cx = x + halfVoxel / 2,
      cz = z + halfVoxel / 2;
    bergIce(cx, (from + waterline) / 2, cz, halfVoxel, waterline - from, halfVoxel, palette.water.frozen);
    const foot = under || waterline;
    if (edge < 1) bergSnow(cx, (foot + top) / 2, cz, halfVoxel, top - foot, halfVoxel, assetColours.snow);
  }
  if (vessel === "ship") expeditionShip(box, berth.x, 0, berth.z, vesselHeading);
  if (vessel === "yacht") expeditionYacht(box, berth.x, 0, berth.z, vesselHeading);

  // Penguins gather at the far end of the islet from the hut or tents, most
  // of them turned toward the viewer, with more out on the floes.
  const facingCamera = Math.atan2(-toward.z, toward.x);
  function standing(x: number, z: number) {
    return onFloe(x, z) ? iceTop : elevation(x, z);
  }
  function firm(x: number, z: number) {
    if (!inBounds(x, z)) return false;
    if (onFloe(x, z)) return cardinal.every(([dx, dz]) => onFloe(x + dx * halfVoxel, z + dz * halfVoxel));
    const cx = Math.round(x),
      cz = Math.round(z);
    return (
      !wet(cx, cz) &&
      !onGlacier(cx, cz) &&
      levelGround(elevation, cx, cz) &&
      elevation(cx, cz) <= 3.5 &&
      !trail.near(cx, cz) &&
      !onPad(cx, cz)
    );
  }
  const birds: Cell[] = [];
  function apart(x: number, z: number, others: Cell[], gap: number) {
    return others.every(p => Math.hypot(x - p.x, z - p.z) > gap);
  }
  const shoreBox = {
    left: hut.x - 18 * density,
    right: hut.x + 14 * density,
    back: hut.z,
    front: hut.z + 18 * density,
  };
  // They keep their distance from the buildings, tents and path.
  const shy = 9;
  function undisturbed(x: number, z: number) {
    return apart(x, z, pads, shy) && apart(x, z, trail.routes.flat(), 5);
  }
  // Nor do birds on the ice beyond the hut line up with it in the opening view.
  function behindHut(x: number, z: number) {
    return (
      (x - hut.x) * toward.x + (z - hut.z) * toward.z < 0 &&
      Math.abs((x - hut.x) * toward.z - (z - hut.z) * toward.x) < shy
    );
  }
  const farEnd = { x: (islet.x - 0.6 * islet.a) * density, z: (islet.z + 0.15 * islet.b) * density };
  function near(x: number, z: number, p: Cell, reach: number) {
    return 1 / (1 + (Math.hypot(x - p.x, z - p.z) / reach) ** 4);
  }
  function colony(count: number, habitat: (x: number, z: number) => number, area = shoreBox) {
    const snapped = { left: snap(area.left), right: snap(area.right), back: snap(area.back), front: snap(area.front) };
    birds.push(...penguinColony(box, snapped, habitat, standing, wildlife, count, facingCamera));
  }
  function settle(count: number, p: Cell, reach: number) {
    colony(count, (x, z) => (firm(x, z) && undisturbed(x, z) ? near(x, z, p, reach) : 0));
  }
  if (feature === "rookery")
    // With nobody about, penguins crowd the whole islet in loose groups.
    for (const [dx, dz] of [
      [-5, 2],
      [-1, 4],
      [3, 3],
      [6, 2],
      [-3, -1],
      [1, 0],
    ])
      settle(10, { x: hut.x + dx * density, z: hut.z + dz * density }, 1.5 * density);
  else settle(12, farEnd, 3 * density);
  function adrift(x: number, z: number) {
    return onFloe(x, z) && seaward(Math.round(x), Math.round(z)) < -7 && firm(x, z);
  }
  const offshore = {
    left: -44 * density,
    right: hut.x + 10 * density,
    back: -28 * density,
    front: hut.z + 20 * density,
  };
  for (const count of [5, 3]) {
    const before = birds.slice();
    colony(
      count,
      (x, z) =>
        adrift(x, z) && undisturbed(x, z) && !behindHut(x, z) && apart(x, z, before, 10)
          ? near(x, z, hut, 22 * density)
          : 0,
      offshore,
    );
  }

  // On half the days a few orcas surface together in the lead.
  const orcas = wildlife() < 0.5;
  function roomToSurface(x: number, z: number, reach: number) {
    return (
      inBounds(x, z) &&
      !byBerth(x, z, reach + 2) &&
      [0, reach / 2, reach].every(r =>
        rim(x, z, r).every(
          p => inBounds(p.x, p.z) && seaward(p.x, p.z) < -3 && !onFloe(p.x, p.z) && !bergCell(p.x, p.z),
        ),
      )
    );
  }
  const surfacing = orcas
    ? weightedSite(
        berth.x - 24 * density,
        berth.x + 24 * density,
        berth.z,
        berth.z + 24 * density,
        1,
        (x, z) => {
          const { ahead, aside } = fromBerth(x, z);
          return ahead > 5 && Math.abs(aside) > berthReach + 2 && ahead < 20 * density && roomToSurface(x, z, 5)
            ? 1
            : 0;
        },
        wildlife,
      )
    : undefined;
  if (surfacing) {
    const heading = facingCamera + Math.PI / 2 + (wildlife() - 0.5) * 0.6;
    const pod = turned(box, surfacing.x, 0, surfacing.z, heading);
    for (const [along, aside] of [
      [0, 0],
      [-2.5, 2],
      [2, 2.5],
    ])
      orca(at(pod, along, -0.25 * (along < 0 ? 1 : 0), aside));
  }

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
    bareIce = batch.terrainLayer(),
    snow = batch.terrainLayer();
  function column(layer: Box, x: number, z: number, from: number, to: number, colour: number) {
    if (to > from) layer(x, (from + to) / 2, z, 1, to - from, 1, colour);
  }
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
      column(bareIce, x, z, floor, foot, palette.water.frozen);
      if (drop <= 1.5) {
        column(snow, x, z, foot, h, assetColours.snow);
        return;
      }
      for (const dz of [-0.25, 0.25])
        for (const dx of [-0.25, 0.25]) {
          const slump = Math.max(0, relief(23 * (x + dx), 23 * (z + dz)) + 0.1) * Math.min(drop, 6);
          const top = Math.max(foot + 0.5, h - Math.round(slump / halfVoxel) * halfVoxel);
          box(x + dx, (foot + top) / 2, z + dz, halfVoxel, top - foot, halfVoxel, assetColours.snow);
        }
      return;
    }
    // Snow lies deep over the rock. Only a few of the steepest crags shed it, and
    // the islet's keep it on their ledges.
    const bare = onIslet(x, z)
      ? drop > 1 && h > 3
      : drop > 1 && h > 6 && relief(5 * x + 70, 5 * z) + 0.35 * drop > 0.85;
    const ledge = onIslet(x, z) ? 0.5 : 0;
    const cover = bare ? h - ledge : h - (drop > 1.5 ? 2.5 : 1.5);
    column(rock, x, z, floor, cover, palette.slate);
    column(snow, x, z, cover, h, path === undefined ? assetColours.snow : palette.water.frozen);
  });

  // Everything is laid out one way round, and mirrored at the end.
  const side = mirrored ? -1 : 1;
  // A tall vista takes in the camp and the vessel, or else the whole islet.
  function box3(x: number, y: number, z: number, half: number, height: number) {
    return new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(side * x, y + height / 2, z),
      new THREE.Vector3(2 * half, height, 2),
    );
  }
  const across = vessel
    ? [box3(hut.x, hut.y, hut.z, main ? 6 : 10, 3), box3(berth.x, 0, berth.z, berthReach, 5)]
    : [box3(islet.x * density, 0, islet.z * density, islet.a * density, 3)];
  if (mirrored)
    for (let i = 0; i < batch.blocks.length; i += blockStride) {
      batch.blocks[i] *= -1;
      batch.blocks[i + 7] *= -1;
    }
  return {
    mesh: batch.buildMesh(),
    mirrored,
    across,
    routes: trail.routes.map(route => route.map(p => ({ ...p, x: side * p.x }))),
    chimneys: chimneys.map(({ x, y, z }) => new THREE.Vector3(side * x, y, z)),
    focus: new THREE.Vector3(side * hut.x, hut.y, hut.z),
    bounds,
    depth: riverDepthMap(
      (x, z) => (bergCell(side * x, z) ? 1 : wet(side * x, z) ? -elevation(side * x, z) : 0),
      2 * radius + 1,
    ),
  };
}
