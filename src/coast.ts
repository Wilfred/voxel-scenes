import * as THREE from "three";
import { dinghyOffshore, mooredBoat } from "./boats";
import { clearings } from "./clearings";
import { buildCottage, cottageDoor } from "./cottage";
import { designNames, designsFor } from "./designs";
import { gullsInFlight, waterfowl } from "./waterbirds";
import { fallFoam, foamMesh, waterSheets } from "./falls";
import { farmland, type Stock } from "./fences";
import type { GenerateOptions, Generated, Turning } from "./landscape";
import { placeOutbuildings } from "./outbuildings";
import { grassShade, palette } from "./palette";
import { cellNoise, harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { bankApproach, findSite, footprintRange, reservoir, riverBanks, terraceCost, weightedSite } from "./sites";
import { boundsAround, cachedLattice, insideBounds, landColumns, nearestCell, terrainField } from "./terrain";
import { footbridge, pier } from "./trail-details";
import { terrainTrail } from "./trails";
import { plantStand, treePlanter } from "./trees";
import { appleTree, cart, cow, deer, horse, mill, millAxle, millWheel, sheep, villageYard } from "./village";
import { at, pivotMesh, voxelBatch } from "./voxels";
import { windmill, windmillHub, windmillSails } from "./windmill";
import { riverDepthMap } from "./water";

// A vista centres on the mill and fits the land within this many terrain
// cells of it, per unit of voxel density, to the frame.
export const coastVistaRadius = 26;

// A whole valley in one diorama: a river leaves the wooded hills through a
// millpond, turns a watermill, drops over a weir to the tidal reach, passes
// under a footbridge between the fields and reaches the sea at a beach,
// where a cottage keeps a landing.
export function buildCoast({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const harbour = harbourRandom(seed);
  const phase = random() * Math.PI * 2;
  const radiusX = Math.ceil((model ? 48 : 92) * density),
    radiusZ = model ? Math.ceil(32 * density) : radiusX;
  const inBounds = (x: number, z: number) => Math.abs(x) <= radiusX && Math.abs(z) <= radiusZ;

  // The coast runs across the front of the model; the sea lies toward +z.
  const coastZ = (x: number) => 16 * density + 5 * density * Math.sin(x / (18 * density) + phase) + 2 * relief(x, 91);
  // The river runs straight past the mill and winds above and below it.
  const pondZ = -Math.round(14 * density),
    millZ = pondZ + Math.round(6 * density) + 3;
  const millRiverX = -Math.round(8 * density);
  function riverX(z: number) {
    const straight = THREE.MathUtils.smoothstep(Math.abs(z - millZ), 2, 8 * density + 2);
    const wander = 10 * density * Math.sin(z / (16 * density) + phase) + 6 * density * relief(33, z);
    return millRiverX + straight * (wander - 10 * density * Math.sin(millZ / (16 * density) + phase));
  }
  // The river widens toward its mouth.
  const riverHalf = (z: number) =>
    1.6 + Math.max(0, (z - coastZ(riverX(z)) + 20 * density) / (20 * density)) * 4 * density;
  const pondX = millRiverX + Math.round(2 * density);
  const millX = Math.round(millRiverX - riverHalf(millZ)) - 2.5;
  const millYard = (x: number, z: number) => x >= millX - 3 && x <= millX + 2 && Math.abs(z - millZ) <= 1.5;
  // The wheel turns in a pit cut from the bank to the river.
  const wheelPit = (x: number, z: number) => Math.abs(z - millZ) <= 1 && x >= millX + 2 && x <= riverX(z);
  // A weir below the mill holds the millpond and the river above it at
  // `head` above the tidal reach. Upstream of the weir the land stands as
  // much higher, and it eases back down over the next few rows, where the
  // river runs in a short gorge.
  const head = 2;
  const weirZ = millZ + 3;
  const upstream = (z: number) => z < weirZ;
  const lift = (z: number) => head * (1 - THREE.MathUtils.smoothstep(z, weirZ, weirZ + 10 * density));

  // Distance to the sea, negative in it. In a vista the land also falls to
  // a distant shore near the edge, rather than ending in a cliff.
  function seaward(x: number, z: number) {
    const edge = model ? Infinity : radiusX - Math.max(Math.abs(x), Math.abs(z)) - 4;
    return Math.min(coastZ(x) - z, edge);
  }
  // Distance to the nearest water, negative in it.
  function water(x: number, z: number) {
    // The river ends at the shore, where the sea takes over.
    const river = z > coastZ(x) ? Infinity : Math.abs(x - riverX(z)) - riverHalf(z);
    const pond = (Math.hypot((x - pondX) / 1.5, z - pondZ) - density * (6.4 + relief(x, z))) * 1.2;
    return Math.min(seaward(x, z), river, pond);
  }
  const wet = (x: number, z: number) => wheelPit(x, z) || water(x, z) <= 0;
  // The water surface over a wet cell: the millpond above the weir, and the
  // tidal river and the sea below it.
  const surface = (x: number, z: number) => (upstream(z) && seaward(x, z) > 0 ? head : 0);
  function natural(x: number, z: number) {
    if (wheelPit(x, z)) return head - 1;
    if (millYard(x, z)) return head + 0.5;
    const bank = water(x, z);
    if (bank <= 0) {
      const sea = seaward(x, z);
      // Water wears the land in proportion to its force. Surf cuts the beach
      // into a short step, so the sea is a unit deep off the sand and then
      // shelves away. The river's current deepens its channel toward the
      // mouth, where more water flows, and carries on out to sea, scouring a
      // channel through the bar it would otherwise leave, fading offshore.
      const current = Math.max(0, riverHalf(z) + 1 - Math.abs(x - riverX(z)));
      if (sea <= 0) {
        const shelf = 1 + Math.floor(-sea) / 2;
        const scour = current > 0 ? (2.5 + 0.3 * current) * Math.exp(sea / (12 * density)) : 0;
        return -0.5 - Math.min(4.5, Math.floor(2 * Math.max(shelf, scour)) / 2);
      }
      // Above the weir the bed stays above sea level, so the pond hides the
      // sea surface beneath it.
      const mouth = THREE.MathUtils.clamp(1 - sea / (24 * density), 0, 1);
      // The channel deepens toward the mouth in whole terrain layers.
      const deepest = upstream(z) ? 1 : Math.round(2 * (2.5 + mouth)) / 2;
      const bed = -0.5 - Math.min(deepest, Math.floor(-bank * 2) / 2);
      return surface(x, z) + bed;
    }
    // Hills rise toward the back of the valley.
    const back = THREE.MathUtils.clamp((-z + 8 * density) / (40 * density), 0, 1);
    const rise = (3 + 9 * back + 6 * relief(x, z)) * (1 - Math.exp(-Math.max(0, bank - 3) / (20 * density)));
    return 0.5 + Math.round(2 * lift(z)) / 2 + Math.max(0, Math.round(rise * 2) / 2);
  }
  const elevation = nearestCell(cachedLattice(natural, Math.max(radiusX, radiusZ) + 10));
  const dry = (x: number, z: number) => !wet(Math.round(x), Math.round(z));
  // A vista frames the land around the mill. There the farm, the fields and
  // the dinghy stay wholly inside the frame, rather than cut by its edge; a
  // rectangular model shows the whole landscape.
  const inView = (x: number, z: number, margin: number) =>
    model || Math.hypot(x - millX, z - millZ) <= coastVistaRadius * density - margin;
  // The sea bed darkens from sand toward silt with depth, in a few steps.
  const sand = new THREE.Color(palette.ground.sand),
    silt = new THREE.Color(palette.ground.silt),
    tint = new THREE.Color();
  const seabed = (h: number) =>
    tint
      .copy(sand)
      .lerp(silt, Math.round(Math.min(1, -h / 6) * 6) / 6)
      .getHex();

  const batch = voxelBatch();
  const { box, buildMesh } = batch;
  const bounds = boundsAround(radiusX, radiusZ);
  const land = landColumns(batch, { model, bounds, seed, dry: (x, z) => dry(x, z) });
  const clear = clearings();
  mill(at(box, millX, head + 0.5, millZ));
  // The river runs toward +z under the wheel, carrying its paddles downstream.
  const turning: Turning[] = [
    {
      part: pivotMesh(millWheel, new THREE.Vector3(millX, head + 0.5, millZ).add(millAxle)),
      axis: new THREE.Vector3(-1, 0, 0),
      perMinute: 1.5,
    },
  ];
  const millDoor = { x: Math.round(millX - 1), z: millZ + 2 };

  // Cross the tidal river where it is narrow and both banks are easy to reach.
  const banks = (z: number) => riverBanks(z, riverX(z), wet, radiusX);
  const coastAtRiver = Math.floor(coastZ(riverX(millZ + 10)));
  // Search whole terrain rows, whatever the density, so the bridge and the
  // cottage beside it stand on cells the trails can reach.
  const firstRow = Math.ceil(weirZ + 6 * density);
  const crossing = findSite(0, 0, firstRow, Math.floor(coastAtRiver - 10 * density), 1, (_, z) => {
    const { west, east } = banks(z);
    if (east - west > 9) return Infinity;
    return (
      east - west + bankApproach(elevation, west, east, z) * 2 + 2 * Math.abs(elevation(west, z) - elevation(east, z))
    );
  });
  const bridgeZ = crossing?.z ?? firstRow;
  const { west, east } = banks(bridgeZ);

  // The cottage takes a level shelf above the beach east of the river.
  const shelf = findSite(
    east + 5,
    Math.min(radiusX - 4, Math.floor(east + 36 * density)),
    bridgeZ,
    Math.floor(coastAtRiver + 8 * density),
    1,
    (x, z) => {
      if (water(x, z) < 4 || water(x, z + 6) > 8 * density + 6) return Infinity;
      return terraceCost(elevation, x, z, 2) + Math.abs(x - east - 9) * 0.2;
    },
  )!;
  const cabinX = shelf.x,
    cabinZ = shelf.z;
  const homeDoor = { x: Math.round(cabinX + cottageDoor(designs.cottage)), z: cabinZ + 2 };
  const floor = elevation(homeDoor.x, homeDoor.z);
  const cabinFootprint = (x: number, z: number) => Math.abs(x - cabinX) <= 2.5 && Math.abs(z - cabinZ) <= 1.5;
  const chimneys = [
    buildCottage(at(box, cabinX, floor, cabinZ), designs.cottage).add(new THREE.Vector3(cabinX, floor, cabinZ)),
  ];

  // The landing runs straight out from the beach below the cottage.
  let beachZ = homeDoor.z;
  while (!wet(homeDoor.x, beachZ + 1) && beachZ < radiusZ) beachZ++;
  const end = { x: homeDoor.x, z: beachZ };
  pier(box, { x: end.x, z: end.z + 0.25 }, 0, 1, elevation);

  // A farmstead stands on a level shelf out on the hillside, well away from
  // the mill and the cottage, so the farmland spreads across the valley.
  const settled = [
    { x: millX, z: millZ },
    { x: cabinX, z: cabinZ },
  ];
  const farm = findSite(-radiusX + 8, radiusX - 8, -radiusZ + 6, radiusZ - 8, 1, (x, z) => {
    const spread = Math.min(...settled.map(p => Math.hypot(x - p.x, z - p.z)));
    const apart = model ? 20 * density : 12 * density;
    if (spread < apart || water(x, z) < 6 || !inView(x, z, 6)) return Infinity;
    const range = footprintRange(elevation, x, z, [-3, 3], [-2, 3], (px, pz) => wet(px, pz) || !inBounds(px, pz));
    if (!range || range.high - range.low > 1) return Infinity;
    return (range.high - range.low) * 8 + Math.abs(spread - apart - 8 * density) * 0.3;
  });
  // The farmhouse is the next design after the cottage's.
  const farmDesign = (designs.cottage + 1) % designNames.cottage.length;
  const farmDoor = farm && { x: Math.round(farm.x + cottageDoor(farmDesign)), z: farm.z + 2 };
  const farmFootprint = (x: number, z: number) => !!farm && Math.abs(x - farm.x) <= 2.5 && Math.abs(z - farm.z) <= 1.5;
  if (farm && farmDoor) {
    const farmFloor = elevation(farmDoor.x, farmDoor.z);
    chimneys.push(
      buildCottage(at(box, farm.x, farmFloor, farm.z), farmDesign).add(new THREE.Vector3(farm.x, farmFloor, farm.z)),
    );
    settled.push(farm);
  }

  // A windmill takes the highest level ground within reach of the farm,
  // where the wind blows clear over the fields.
  const steadingSite = farm ?? { x: cabinX, z: cabinZ };
  const windmillSite = findSite(
    steadingSite.x - 16,
    steadingSite.x + 16,
    steadingSite.z - 16,
    steadingSite.z + 12,
    1,
    (x, z) => {
      if (water(x, z) < 5 || !inView(x, z, 4) || settled.some(p => Math.hypot(x - p.x, z - p.z) < 8)) return Infinity;
      const range = footprintRange(elevation, x, z, [-1, 1], [-1, 2], (px, pz) => wet(px, pz) || !inBounds(px, pz));
      if (!range || range.high - range.low > 0.5) return Infinity;
      return -2 * range.high + Math.hypot(x - steadingSite.x, z - steadingSite.z) * 0.2;
    },
  );
  const windmillFootprint = (x: number, z: number) =>
    !!windmillSite && Math.abs(x - windmillSite.x) <= 1.5 && Math.abs(z - windmillSite.z) <= 1.5;
  const windmillDoor = windmillSite && { x: windmillSite.x, z: windmillSite.z + 2 };
  if (windmillSite) {
    const base = footprintRange(elevation, windmillSite.x, windmillSite.z, [-1, 1], [-1, 1])!.high;
    windmill(at(box, windmillSite.x, base, windmillSite.z));
    // The sails turn clockwise seen from the front.
    turning.push({
      part: pivotMesh(windmillSails, new THREE.Vector3(windmillSite.x, base, windmillSite.z).add(windmillHub)),
      axis: new THREE.Vector3(0, 0, -1),
      perMinute: 1,
    });
    settled.push(windmillSite);
  }

  const trail = terrainTrail(
    elevation,
    (x, z) =>
      dry(x, z) &&
      inBounds(x, z) &&
      !millYard(x, z) &&
      !cabinFootprint(x, z) &&
      !farmFootprint(x, z) &&
      !windmillFootprint(x, z) &&
      !windmillFootprint(x, z),
  );
  trail.route([
    [homeDoor.x, homeDoor.z],
    [end.x, end.z],
  ]);
  trail.route([
    [homeDoor.x, homeDoor.z],
    [east, bridgeZ],
  ]);
  trail.route([
    [west, bridgeZ],
    [millDoor.x, millDoor.z],
  ]);
  // The farm and windmill tracks each join the nearest track on their own
  // side of the river. A building the terrain cuts off simply keeps no track.
  const side = (x: number, z: number) => Math.sign(x - riverX(z));
  for (const door of [farmDoor, windmillDoor]) {
    if (!door) continue;
    const join = trail
      .cells()
      .filter(p => side(p.x, p.z) === side(door.x, door.z))
      .sort((a, b) => Math.hypot(a.x - door.x, a.z - door.z) - Math.hypot(b.x - door.x, b.z - door.z))[0];
    if (join)
      trail.tryRoute([
        [door.x, door.z],
        [join.x, join.z],
      ]);
  }
  // A lane climbs from the mill up the valley beside the river into the hills.
  const lane: [number, number][] = [[millDoor.x, millDoor.z]];
  for (let z = millZ - 12 * density; z > -radiusZ + 3; z -= 8 * density)
    lane.push([Math.round(riverX(z) - riverHalf(z) - 6 * density), Math.round(z)]);
  // Where the hills close in, the valley keeps no lane.
  trail.tryRoute(lane);
  clear.add(trail.near);
  const track = trail.cells();
  footbridge(box, west, east, bridgeZ, elevation);

  // A net loft stands beside the track down to the landing.
  const lofts = placeOutbuildings(
    box,
    ["nets"],
    track.filter(p => p.z > cabinZ + 2),
    1,
    elevation,
    (x, z) => dry(x, z) && inBounds(x, z) && !cabinFootprint(x, z) && Math.hypot(x - cabinX, z - cabinZ) > 4,
  );
  // The farm keeps a stone storehouse beside its track.
  const barns = placeOutbuildings(
    box,
    farm ? ["store"] : [],
    farm ? track.filter(p => Math.hypot(p.x - farm.x, p.z - farm.z) < 8) : [],
    1,
    elevation,
    (x, z) => dry(x, z) && inBounds(x, z) && !farmFootprint(x, z) && !!farm && Math.hypot(x - farm.x, z - farm.z) > 4,
  );
  for (const b of [lofts, barns]) {
    clear.add(b.near);
    clear.add(b.onPath);
  }
  const free = (x: number, z: number) =>
    dry(x, z) &&
    inBounds(x, z) &&
    !millYard(Math.round(x), Math.round(z)) &&
    !cabinFootprint(x, z) &&
    !farmFootprint(x, z) &&
    !trail.has(Math.round(x), Math.round(z)) &&
    [lofts, barns].every(b => !b.near(x, z) && !b.onPath(Math.round(x), Math.round(z)));
  // Trees keep back from the mill and the houses.
  for (const p of settled) clear.circle(p, 5);

  // Fields lie on gentle ground near the tracks: a horse paddock by the
  // cottage, cattle by the mill and sheep above the cottage. Each gate faces
  // the nearest track, and the farmland gathers near the buildings and the
  // other fields.
  const fields = farmland(
    box,
    elevation,
    track,
    seed,
    settled,
    (x, z) =>
      water(x, z) < 2 ||
      !inView(x, z, 1) ||
      !free(x, z) ||
      Math.abs(x) >= radiusX - 1 ||
      Math.abs(z) >= radiusZ - 1 ||
      settled.some(p => Math.hypot(x - p.x, z - p.z) < 4) ||
      trail.near(x, z),
    2,
    { maxRise: 1, rise: 6, target: 0.3, anchor: 0.2 },
  );
  const paddock = (near: { x: number; z: number }, reach: number, half: number, stock: Stock, stream: number) =>
    fields.field(
      { left: near.x - reach, right: near.x + reach, back: near.z - reach, front: near.z + reach },
      half,
      near,
      stock,
      stream,
    );
  const steading = farm ?? { x: cabinX, z: cabinZ - 6 };
  paddock({ x: steading.x - 5, z: steading.z + 4 }, 8, 3, { draw: horse, count: 2, radius: 0.9 }, 0x7f4a7c15);
  paddock({ x: millX - 8, z: millZ + 5 }, 8, 3, { draw: cow, count: 3, radius: 0.8 }, 0x2545f491);
  paddock({ x: steading.x + 6, z: steading.z - 2 }, 10, 2, { draw: sheep, count: 3, radius: 0.65 }, 0x1b873593);
  clear.add((x, z) => fields.inField(x, z, 1.5));

  // An orchard of apple trees in rows beside the mill track.
  const orchardCells = (x: number, z: number) =>
    [0, 1, 2].flatMap(row => [0, 1, 2, 3].map(col => ({ x: x - col * 3, z: z + row * 3 })));
  const plantable = (x: number, z: number, base: number) =>
    free(x, z) && !fields.inField(x, z, 1.5) && !trail.near(x, z) && Math.abs(elevation(x, z) - base) <= 1;
  const orchardSite = findSite(millX - 14, millX - 4, millZ - 6, millZ + 8, 1, (x, z) => {
    const fit = orchardCells(x, z).filter(p => plantable(p.x, p.z, elevation(x, z))).length;
    return fit >= 8 ? 12 - fit + Math.hypot(x - millDoor.x, z - millDoor.z) * 0.1 : Infinity;
  });
  const orchard = orchardSite
    ? orchardCells(orchardSite.x, orchardSite.z).filter(p =>
        plantable(p.x, p.z, elevation(orchardSite.x, orchardSite.z)),
      )
    : [];
  for (const p of orchard) appleTree(at(box, p.x, elevation(p.x, p.z), p.z, random() < 0.5));
  const inOrchard = (x: number, z: number, margin: number) =>
    orchard.some(p => Math.abs(x - p.x) <= 1 + margin && Math.abs(z - p.z) <= 1 + margin);
  clear.add((x, z) => inOrchard(x, z, 1.5));

  const yard = villageYard(
    box,
    (x, z) => elevation(Math.round(x), Math.round(z)),
    (x, z) => free(x, z) && !fields.inField(x, z, 0.5) && !inOrchard(x, z, 0.5),
  );
  clear.add((x, z) => yard.near(x, z, 1.5));
  // Keep the bridge approaches open.
  clear.add((x, z) => Math.abs(z - bridgeZ) < 3 && x >= west - 2 && x <= east + 2);
  // The mill yard keeps a handcart by the door.
  yard.place(cart, millDoor.x - 1, millDoor.z + 2, 1.2, true);

  // Water life: ducks on the millpond, a rowing boat moored at the landing,
  // gulls along a far stretch of beach and over the fields, and a dinghy
  // heading out to sea. Each keeps clear of the cottage and the mill.
  const depth = (x: number, z: number) => {
    const cx = Math.round(x),
      cz = Math.round(z);
    return inBounds(cx, cz) && wet(cx, cz) ? surface(cx, cz) - elevation(cx, cz) : 0;
  };
  const tidal = (x: number, z: number) => (upstream(Math.round(z)) ? 0 : depth(x, z));
  const millpond = (x: number, z: number) => (upstream(Math.round(z)) ? depth(x, z) : 0);
  waterfowl(box, pondX, pondZ, phase, millpond, wildlife, Math.ceil(6 * density), undefined, head);
  const landing = { x: end.x, z: end.z + 1.25 };
  const home = { x: cabinX, z: cabinZ };
  const buildings = settled;
  const awayFromBuildings = (x: number, z: number, distance: number) =>
    buildings.every(b => Math.hypot(x - b.x, z - b.z) > distance);
  const beachfront = reservoir<{ x: number; z: number }>(wildlife);
  for (let x = -radiusX + 4; x <= radiusX - 4; x++) {
    const z = Math.round(coastZ(x)) + 2;
    const open =
      inBounds(x, z + 3) && awayFromBuildings(x, z, 20 * density) && Math.abs(x - riverX(z)) > riverHalf(z) + 6;
    beachfront.offer({ x, z }, open ? 1 : 0);
  }
  const raft = beachfront.chosen ?? landing;
  waterfowl(box, raft.x, raft.z, -0.4, tidal, wildlife, 4, { avoid: [landing, home] });
  const moored = mooredBoat(box, landing, [0, 1], tidal);
  const coastline = coastZ(0);
  dinghyOffshore(
    box,
    {
      left: -radiusX + 6,
      right: radiusX - 6,
      back: coastline,
      front: Math.min(radiusZ - 3, coastline + 28 * density),
    },
    tidal,
    harbour,
    [
      ...buildings.map(b => ({ ...b, radius: 28 * density })),
      { ...landing, radius: 12 * density },
      { ...raft, radius: 16 * density },
      ...(moored ? [{ ...moored, radius: 4 }] : []),
    ],
    () => [0, 1],
    (x, z) => (inView(x, z, 3) ? 1 : 0),
    6 * density,
  );
  // Gulls fly over the land, preferring ground far from the buildings and
  // leaving the floating flock to itself.
  gullsInFlight(
    box,
    { left: -radiusX + 8, right: radiusX - 8, back: -radiusZ + 8, front: radiusZ - 8 },
    elevation,
    (x, z) => {
      if (!dry(x, z) || !awayFromBuildings(x, z, 16 * density) || Math.hypot(x - raft.x, z - raft.z) < 16 * density)
        return 0;
      const distance = Math.min(1, Math.min(...buildings.map(b => Math.hypot(x - b.x, z - b.z))) / (40 * density));
      return distance * distance;
    },
    harbour,
    3,
  );

  // Woods grow in stands on both sides of the valley, thinning toward the
  // river, fields, tracks and beach, with deer at their edges.
  // Sampling the stands by distance from the river balances the two sides.
  const woodland = (x: number, z: number) =>
    relief(Math.abs(x - riverX(z)) + 41, z - 67) +
    0.25 * Math.min(1, Math.max(0, -z / (30 * density))) +
    0.3 * THREE.MathUtils.smoothstep(Math.abs(x - riverX(z)), 12 * density, 32 * density);
  // Shift the field so about two fifths of the dry land carries woodland
  // stands on every seed, however high or low its noise runs.
  const samples: number[] = [];
  for (let z = -radiusZ; z <= radiusZ; z += 3)
    for (let x = -radiusX; x <= radiusX; x += 3) if (dry(x, z)) samples.push(woodland(x, z));
  samples.sort((a, b) => a - b);
  const threshold = samples[Math.floor(samples.length * 0.6)] ?? 0;
  const cover = (x: number, z: number) => woodland(x, z) - threshold + 0.25;
  // The deer keeps to the woods, away from the tracks, where the trees open
  // round it into a small clearing.
  const level3 = (x: number, z: number) =>
    [-1, 0, 1].every(dx => [-1, 0, 1].every(dz => elevation(x + dx, z + dz) === elevation(x, z)));
  const thicket = (x: number, z: number) =>
    cover(x, z) > 0.35 &&
    inView(x, z, 2) &&
    free(x, z) &&
    level3(x, z) &&
    track.every(p => Math.abs(p.x - x) + Math.abs(p.z - z) > 4)
      ? 1
      : 0;
  const haunt = weightedSite(-radiusX + 4, radiusX - 4, -radiusZ + 4, radiusZ - 4, 1, thicket, wildlife);
  if (haunt) {
    // It faces out of the trees, down the slope of the woodland cover, as
    // if watching the open ground. Quarter turns face +x, -z, -x and +z.
    const outX = cover(haunt.x - 2, haunt.z) - cover(haunt.x + 2, haunt.z),
      outZ = cover(haunt.x, haunt.z - 2) - cover(haunt.x, haunt.z + 2);
    const facings = [outX, -outZ, -outX, outZ];
    const turn = facings.indexOf(Math.max(...facings));
    yard.place(deer, haunt.x, haunt.z, 0.7, turn, { random: wildlife, habitat: thicket });
  }

  // The millpond's surface and the face of the weir sit over the water
  // cells above it; the sea surface serves the tidal river and the sea.
  const pond = waterSheets();
  const falling = waterSheets();
  const spray = voxelBatch();
  const plant = treePlanter(box, designs, seed);
  for (let z = -radiusZ; z <= radiusZ; z++)
    for (let x = -radiusX; x <= radiusX; x++) {
      const path = trail.height(x, z);
      const h = path ?? elevation(x, z);
      const isWet = path === undefined && wet(x, z);
      const beach = !isWet && h <= 1 && coastZ(x) - z < 4 && Math.abs(x - riverX(z)) > riverHalf(z) + 1;
      const color =
        path !== undefined || lofts.onPath(x, z)
          ? palette.ground.path
          : isWet
            ? seaward(x, z) <= 0
              ? seabed(h)
              : palette.ground.riverbed
            : beach
              ? palette.ground.sand
              : grassShade((h - lift(z)) / 14 + 0.25 * relief(x - 29, z + 47));
      const top = isWet ? surface(x, z) : h;
      // Reeds grow in the fresh shallows beside the bank, clear of the
      // mill, its weir and the bridge, but not in the sea.
      land.cell(x, z, h, color, {
        water: isWet ? top : undefined,
        reeds:
          seaward(x, z) > 2 &&
          !wheelPit(x, z) &&
          Math.hypot(x - millX, z - millZ) > 5 &&
          Math.abs(z - weirZ) > 1 &&
          Math.abs(z - bridgeZ) > 2,
      });
      if (isWet && top > 0) {
        pond.tile(x, z);
        if (z + 1 === weirZ && wet(x, z + 1)) {
          // The weir: a stone sill under a falling sheet of water, broken into
          // whitewater, with a churned pad at its foot.
          const faceZ = z + 0.5;
          falling.wall(x - 0.5, faceZ, x + 0.5, faceZ, 0, top);
          box(x, top - 0.375, faceZ - 0.125, 1, 0.25, 0.25, palette.ground.stone);
          fallFoam(spray, x, faceZ, top, 0, k => cellNoise(x, z, k, phase), [0.6, 0.35]);
        }
      }
      if (isWet || h <= 0.5 || beach || !insideBounds(bounds, x, z, 1.5) || clear.covers(x, z)) continue;
      plantStand(plant, x, h, z, cover(x, z), random(), 0.45, () => random() < 0.23);
    }

  return {
    mesh: buildMesh(),
    routes: trail.routes,
    chimneys,
    extras: [foamMesh(spray), ...turning.map(({ part }) => part)],
    turning,
    // The millpond above the weir, and the face of the weir.
    water: [{ geometry: pond.geometry(), height: head }, { geometry: falling.geometry() }],
    // The mill stands at the heart of the valley, between the hills and
    // the beach, so a vista centred on it fills the frame with land.
    focus: new THREE.Vector3(millX, head + 0.5, millZ),
    depth: riverDepthMap(
      (x, z) => (wet(x, z) ? surface(x, z) - elevation(x, z) : 0),
      2 * Math.max(radiusX, radiusZ) + 1,
    ),
    bounds,
  };
}
