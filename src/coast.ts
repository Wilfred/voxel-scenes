import * as THREE from "three";
import type { Cell } from "./cells";
import { dinghyOffshore, mooredBoat } from "./boats";
import { clearings } from "./clearings";
import { placeCottage } from "./cottage";
import { designNames, designsFor } from "./designs";
import { gullsInFlight, waterfowl } from "./waterbirds";
import { waterLevels } from "./falls";
import { farmland, livestock, type Stock } from "./fences";
import type { GenerateOptions, Generated } from "./landscape";
import { placeOutbuildings } from "./outbuildings";
import { grassShade, palette, seabedShade } from "./palette";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { bankApproach, findSite, footprintRange, levelGround, reservoir, riverBanks, weightedSite } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, eachCell, insideBounds, landColumns, sceneExtent, terrainField } from "./terrain";
import { footbridge, pier } from "./trail-details";
import { terrainTrail } from "./trails";
import { coverShare, plantStand, treePlanter } from "./trees";
import { cart, deer, villageYard } from "./village";
import { orchard, orchardCells, watermill } from "./watermill";
import { at, pivotMesh, voxelBatch } from "./voxels";
import { windmill, windmillHub, windmillSails } from "./windmill";
import { riverDepthMap } from "./water";
import { blockHeights, eachBlock, nearestPlot, rootHeight } from "./plots";
import { plot, toPlot } from "./cells";

// A vista centres on the mill and fits the land within this many voxels
// of it to the frame.
export const coastVistaRadius = 65;

// A whole valley in one diorama: a river leaves the wooded hills through a
// millpond, turns a watermill, drops over a weir to the tidal reach, passes
// under a footbridge between the fields and reaches the sea at a beach,
// where a cottage keeps a landing.
export function buildCoast({
  seed,
  model,
  designs = designsFor(seed),
  season = "harvest",
}: GenerateOptions): Generated {
  const random = seededRandom(seed),
    relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const harbour = harbourRandom(seed);
  const phase = random() * Math.PI * 2;
  const extent = sceneExtent(model, 184, [120, 80]);
  const { radius, radiusX, radiusZ, bounds } = extent;
  function inBounds(x: number, z: number) {
    return Math.abs(x) <= radiusX && Math.abs(z) <= radiusZ;
  }

  // The coast runs across the front of the model; the sea lies toward +z.
  function coastZ(x: number) {
    return 40 + 12.5 * Math.sin(x / 45 + phase) + 4 * relief(x, 182);
  }
  // The river runs straight past the mill and winds above and below it.
  const pondZ = -36,
    millZ = pondZ + 16 + 6;
  const millRiverX = -20;
  function riverX(z: number) {
    const straight = THREE.MathUtils.smoothstep(Math.abs(z - millZ), 4, 20 + 4);
    const wander = 25 * Math.sin(z / 40 + phase) + 15 * relief(66, z);
    return millRiverX + straight * (wander - 25 * Math.sin(millZ / 40 + phase));
  }
  // The river widens toward its mouth.
  function riverHalf(z: number) {
    return 3.2 + Math.max(0, (z - coastZ(riverX(z)) + 50) / 25) * 5;
  }
  const pondX = millRiverX + 6;
  // A weir below the mill holds the millpond and the river above it at
  // `head` above the tidal reach. Upstream of the weir the land stands as
  // much higher, and it eases back down over the next few rows, where the
  // river runs in a short gorge.
  const head = 4;
  const watermillSite = watermill(toPlot(millRiverX - riverHalf(millZ)) - 5, head + 1, millZ);
  const { x: millX, footprint: millYard, door: millDoor } = watermillSite;
  // The wheel turns in a pit cut from the bank to the river.
  function wheelPit(x: number, z: number) {
    return watermillSite.pit(x, z, riverX(z));
  }
  const weirZ = millZ + 6;
  function upstream(z: number) {
    return toPlot(z) < weirZ;
  }
  function lift(z: number) {
    return head * (1 - THREE.MathUtils.smoothstep(z, weirZ, weirZ + 25));
  }

  // Distance to the sea, negative in it. In a vista the land also falls to
  // a distant shore near the edge, rather than ending in a cliff.
  function seaward(x: number, z: number) {
    const edge = model ? Infinity : radiusX - Math.max(Math.abs(x), Math.abs(z)) - 8;
    return Math.min(coastZ(x) - z, edge);
  }
  // Distance to the nearest water, negative in it.
  function water(x: number, z: number) {
    // The river ends at the shore, where the sea takes over.
    const river = z > coastZ(x) ? Infinity : Math.abs(x - riverX(z)) - riverHalf(z);
    const pond = (Math.hypot((x - pondX) / 1.5, z - pondZ) - (16 + 2.5 * relief(x, z))) * 1.2;
    return Math.min(seaward(x, z), river, pond);
  }
  function wet(x: number, z: number) {
    return wheelPit(x, z) || water(x, z) <= 0;
  }
  // The water surface over a wet cell: the millpond above the weir, and the
  // tidal river and the sea below it.
  function surface(x: number, z: number) {
    return upstream(z) && seaward(x, z) > 0 ? head : 0;
  }
  function natural(x: number, z: number): number {
    if (wheelPit(x, z)) return watermillSite.pitBed;
    return millYard(x, z) ? head + 1 : layer(x, z, () => weathered.height(x, z));
  }
  // The bed or the surface of the ground, given the height of the
  // `land` where it is dry.
  function layer(x: number, z: number, land: () => number) {
    const bank = water(x, z);
    if (bank <= 0) {
      const sea = seaward(x, z);
      // Water wears the land in proportion to its force. Surf cuts the beach
      // into a short step, so the sea is two voxels deep off the sand and then
      // shelves away. The river's current deepens its channel toward the
      // mouth, where more water flows, and carries on out to sea, scouring a
      // channel through the bar it would otherwise leave, fading offshore.
      const current = Math.max(0, riverHalf(z) + 2 - Math.abs(x - riverX(z)));
      if (sea <= 0) {
        const shelf = 2 + (plot * Math.floor(-sea / plot)) / 2;
        const scour = current > 0 ? (5 + 0.3 * current) * Math.exp(sea / 30) : 0;
        return -1 - Math.min(9, Math.floor(Math.max(shelf, scour)));
      }
      // Above the weir the bed stays above sea level, so the pond hides the
      // sea surface beneath it.
      const mouth = THREE.MathUtils.clamp(1 - sea / 60, 0, 1);
      // The channel deepens toward the mouth in whole terrain layers.
      const deepest = upstream(z) ? 2 : Math.round(5 + 2 * mouth);
      const bed = -1 - Math.min(deepest, Math.floor(-bank));
      return surface(x, z) + bed;
    }
    return 1 + Math.round(lift(z)) + Math.max(0, Math.round(land()));
  }
  // Hills rise toward the back of the valley.
  function hills(x: number, z: number) {
    const back = THREE.MathUtils.clamp((-z + 20) / 100, 0, 1);
    return (6 + 18 * back + 12 * relief(x, z)) * (1 - Math.exp(-Math.max(0, water(x, z) - 6) / 50));
  }
  function held(x: number, z: number) {
    return wet(x, z) || millYard(x, z);
  }
  const weathered = weatheredLand(seed, radius + 4, (x, z) => (held(x, z) ? natural(x, z) - 1 : hills(x, z)), held);
  let elevation = nearestPlot(cachedLattice(natural, radius + 20));
  function dry(x: number, z: number) {
    return !wet(toPlot(x), toPlot(z));
  }
  // A vista frames the land around the mill. There the farm, the fields and
  // the dinghy stay wholly inside the frame, rather than cut by its edge; a
  // rectangular model shows the whole landscape.
  function inView(x: number, z: number, margin: number) {
    return model || Math.hypot(x - millX, z - millZ) <= coastVistaRadius - margin;
  }
  // The sea bed darkens from sand toward silt with depth.
  function seabed(h: number) {
    return seabedShade(Math.min(1, -h / 12));
  }

  const batch = voxelBatch();
  const { box, buildMesh } = batch;
  const land = landColumns(batch, { model, bounds });
  const clear = clearings();
  // The river runs toward +z under the wheel, carrying its paddles downstream.
  const turning = [watermillSite.build(box, clear)];

  // Cross the tidal river where it is narrow and both banks are easy to reach.
  function banks(z: number) {
    return riverBanks(z, riverX(z), wet, radiusX);
  }
  const coastAtRiver = plot * Math.floor(coastZ(riverX(millZ + 20)) / plot);
  // Search whole terrain rows, so the bridge and the
  // cottage beside it stand on cells the trails can reach.
  const firstRow = plot * Math.ceil((weirZ + 15) / plot);
  const crossing = findSite(0, 0, firstRow, plot * Math.floor((coastAtRiver - 25) / plot), 2, (_, z) => {
    const { west, east } = banks(z);
    if (east - west > 18) return Infinity;
    return (
      east - west + bankApproach(elevation, west, east, z) * 2 + 2 * Math.abs(elevation(west, z) - elevation(east, z))
    );
  });
  const bridgeZ = crossing?.z ?? firstRow;
  const { west, east } = banks(bridgeZ);

  // The cottage takes a level shelf above the beach east of the river.
  const cottage = placeCottage(
    box,
    elevation,
    {
      left: east + 10,
      right: Math.min(radiusX - 8, plot * Math.floor((east + 90) / plot)),
      back: bridgeZ,
      front: plot * Math.floor((coastAtRiver + 20) / plot),
    },
    designs.cottage,
    (x, z) => (water(x, z) < 8 || water(x, z + 12) > 20 + 12 ? Infinity : Math.abs(x - east - 18) * 0.2),
    clear,
    4,
  )!;
  const { x: cabinX, z: cabinZ, door: homeDoor, footprint: cabinFootprint } = cottage;
  elevation = cottage.level(elevation);
  const chimneys = [cottage.chimney];

  // The landing runs straight out from the beach below the cottage.
  let beachZ = homeDoor.z;
  while (!wet(homeDoor.x, beachZ + 2) && beachZ < radiusZ) beachZ += plot;
  const end = { x: homeDoor.x, z: beachZ };
  pier(box, { x: end.x, z: end.z + 0.5 }, 0, 1, elevation);

  // A farmstead stands on a level shelf out on the hillside, well away from
  // the mill and the cottage, so the farmland spreads across the valley.
  const settled = [
    { x: millX, z: millZ },
    { x: cabinX, z: cabinZ },
  ];
  // The farmhouse is the next design after the cottage's.
  const farm = placeCottage(
    box,
    elevation,
    { left: -radiusX + 16, right: radiusX - 16, back: -radiusZ + 12, front: radiusZ - 16 },
    (designs.cottage + 1) % designNames.cottage.length,
    (x, z) => {
      const spread = Math.min(...settled.map(p => Math.hypot(x - p.x, z - p.z)));
      const apart = model ? 50 : 30;
      if (spread < apart || water(x, z) < 12 || !inView(x, z, 12)) return Infinity;
      const range = footprintRange(elevation, x, z, [-6, 6], [-4, 6], (px, pz) => wet(px, pz) || !inBounds(px, pz));
      if (!range || range.high - range.low > 2) return Infinity;
      return Math.abs(spread - apart - 20) * 0.3;
    },
    clear,
    4,
  );
  const farmDoor = farm?.door;
  function farmFootprint(x: number, z: number) {
    return !!farm?.footprint(x, z);
  }
  if (farm) {
    elevation = farm.level(elevation);
    chimneys.push(farm.chimney);
    settled.push({ x: farm.x, z: farm.z });
  }

  // A windmill takes the highest level ground within reach of the farm,
  // where the wind blows clear over the fields.
  const steadingSite = farm ?? { x: cabinX, z: cabinZ };
  const windmillSite = findSite(
    steadingSite.x - 32,
    steadingSite.x + 32,
    steadingSite.z - 32,
    steadingSite.z + 24,
    2,
    (x, z) => {
      if (water(x, z) < 10 || !inView(x, z, 8) || settled.some(p => Math.hypot(x - p.x, z - p.z) < 16)) return Infinity;
      const range = footprintRange(elevation, x, z, [-2, 2], [-2, 4], (px, pz) => wet(px, pz) || !inBounds(px, pz));
      if (!range || range.high - range.low > 1) return Infinity;
      return -2 * range.high + Math.hypot(x - steadingSite.x, z - steadingSite.z) * 0.2;
    },
  );
  function windmillFootprint(x: number, z: number) {
    return !!windmillSite && Math.abs(x - windmillSite.x) <= 3 && Math.abs(z - windmillSite.z) <= 3;
  }
  const windmillDoor = windmillSite && { x: windmillSite.x, z: windmillSite.z + 4 };
  if (windmillSite) {
    const base = footprintRange(elevation, windmillSite.x, windmillSite.z, [-2, 2], [-2, 2])!.high;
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
  function side(x: number, z: number) {
    return Math.sign(x - riverX(z));
  }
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
  for (let z = millZ - 30; z > -radiusZ + 6; z -= 20) lane.push([toPlot(riverX(z) - riverHalf(z) - 15), toPlot(z)]);
  // Where the hills close in, the valley keeps no lane.
  trail.tryRoute(lane);
  clear.add(trail.near);
  const track = trail.cells();
  footbridge(box, west, east, bridgeZ, elevation);

  // Keep the entire outbuilding and its approach off existing tracks
  // and building sites. The loft serves the landing, the store the farm.
  function openGround(x: number, z: number) {
    return (
      dry(x, z) &&
      inBounds(x, z) &&
      !millYard(x, z) &&
      !cabinFootprint(x, z) &&
      !farmFootprint(x, z) &&
      !windmillFootprint(x, z) &&
      !trail.has(toPlot(x), toPlot(z))
    );
  }
  const lofts = placeOutbuildings(
    box,
    ["nets"],
    track.filter(p => p.z > cabinZ + 4 && Math.abs(p.x - end.x) <= 6),
    elevation,
    (x, z) => openGround(x, z) && Math.hypot(x - cabinX, z - cabinZ) > 8,
  );
  // The farm keeps a stone storehouse beside its track.
  const barns = placeOutbuildings(
    box,
    farm ? ["store"] : [],
    farm ? track.filter(p => Math.hypot(p.x - farm.x, p.z - farm.z) < 16) : [],
    elevation,
    (x, z) =>
      openGround(x, z) &&
      !!farm &&
      Math.hypot(x - farm.x, z - farm.z) > 8 &&
      !lofts.near(x, z) &&
      !lofts.onPath(toPlot(x), toPlot(z)),
  );
  for (const b of [lofts, barns]) {
    clear.add(b.near);
    clear.add(b.onPath);
  }
  function free(x: number, z: number) {
    return openGround(x, z) && [lofts, barns].every(b => !b.near(x, z) && !b.onPath(toPlot(x), toPlot(z)));
  }
  // Trees keep back from the mill and the houses.
  for (const p of settled) clear.circle(p, 10);

  // Fields lie on gentle ground near the tracks: horses and sheep by the
  // farm, or by the cottage where there is no farm, and cattle by the mill.
  // Each gate faces the nearest track, and the farmland gathers near the
  // buildings and the other fields.
  const fields = farmland(
    box,
    elevation,
    track,
    seed,
    settled,
    (x, z) =>
      water(x, z) < 4 ||
      !inView(x, z, 2) ||
      !free(x, z) ||
      Math.abs(x) >= radiusX - 2 ||
      Math.abs(z) >= radiusZ - 2 ||
      settled.some(p => Math.hypot(x - p.x, z - p.z) < 8) ||
      trail.near(x, z),
    4,
    { maxRise: 2, rise: 6, target: 0.3, anchor: 0.2 },
  );
  function paddock(near: Cell, reach: number, half: number, stock: Stock) {
    return fields.field(
      { left: near.x - reach, right: near.x + reach, back: near.z - reach, front: near.z + reach },
      half,
      near,
      stock,
    );
  }
  const steading = farm ?? { x: cabinX, z: cabinZ - 12 };
  paddock({ x: steading.x - 10, z: steading.z + 8 }, 16, 6, livestock.horses(2));
  paddock({ x: millX - 16, z: millZ + 10 }, 16, 6, livestock.cattle(3));
  paddock({ x: steading.x + 12, z: steading.z - 4 }, 20, 6, livestock.sheep(6));
  clear.add((x, z) => fields.inField(x, z, 3));

  // An orchard of apple trees in rows beside the mill track.
  function plantable(x: number, z: number, base: number) {
    return free(x, z) && !fields.inField(x, z, 3) && !trail.near(x, z) && Math.abs(elevation(x, z) - base) <= 2;
  }
  const orchardSite = findSite(millX - 28, millX - 8, millZ - 12, millZ + 16, 2, (x, z) => {
    const fit = orchardCells({ x, z }, 3, 4).filter(p => plantable(p.x, p.z, elevation(x, z))).length;
    return fit >= 8 ? 12 - fit + Math.hypot(x - millDoor.x, z - millDoor.z) * 0.05 : Infinity;
  });
  const inOrchard = orchard(
    box,
    elevation,
    orchardSite ? orchardCells(orchardSite, 3, 4) : [],
    (x, z) => !!orchardSite && plantable(x, z, elevation(orchardSite.x, orchardSite.z)),
    season === "blossom",
    random,
  );
  clear.add((x, z) => inOrchard(x, z, 3));

  const yard = villageYard(
    box,
    (x, z) => elevation(toPlot(x), toPlot(z)),
    (x, z) => free(x, z) && !fields.inField(x, z, 1) && !inOrchard(x, z, 1),
  );
  clear.add((x, z) => yard.near(x, z, 3));
  // Keep the bridge approaches open.
  clear.add((x, z) => Math.abs(z - bridgeZ) < 6 && x >= west - 4 && x <= east + 4);
  // The mill yard keeps a handcart by the door.
  yard.place(cart, millDoor.x - 2, millDoor.z + 2, 2.4, true);

  // Water life: ducks on the millpond, a rowing boat moored at the landing,
  // gulls along a far stretch of beach and over the fields, and a dinghy
  // heading out to sea. Each keeps clear of the cottage and the mill.
  function depth(x: number, z: number) {
    const cx = toPlot(x),
      cz = toPlot(z);
    return inBounds(cx, cz) && wet(cx, cz) ? surface(cx, cz) - elevation(cx, cz) : 0;
  }
  function tidal(x: number, z: number) {
    return upstream(toPlot(z)) ? 0 : depth(x, z);
  }
  function millpond(x: number, z: number) {
    return upstream(toPlot(z)) ? depth(x, z) : 0;
  }
  waterfowl(box, pondX, pondZ, phase, millpond, wildlife, 16, undefined, head);
  const landing = { x: end.x, z: end.z + 2.5 };
  const home = { x: cabinX, z: cabinZ };
  function awayFromBuildings(x: number, z: number, distance: number) {
    return settled.every(b => Math.hypot(x - b.x, z - b.z) > distance);
  }
  const beachfront = reservoir<Cell>(wildlife);
  for (let x = -radiusX + 8; x <= radiusX - 8; x += plot) {
    const z = toPlot(coastZ(x)) + 4;
    const open = inBounds(x, z + 6) && awayFromBuildings(x, z, 50) && Math.abs(x - riverX(z)) > riverHalf(z) + 12;
    beachfront.offer({ x, z }, open ? 1 : 0);
  }
  const raft = beachfront.chosen ?? landing;
  waterfowl(box, raft.x, raft.z, -0.4, tidal, wildlife, 8, { avoid: [landing, home] });
  const moored = mooredBoat(box, landing, [0, 1], tidal, seed);
  const coastline = coastZ(0);
  dinghyOffshore(
    box,
    {
      left: -radiusX + 12,
      right: radiusX - 12,
      back: coastline,
      front: Math.min(radiusZ - 6, coastline + 70),
    },
    tidal,
    harbour,
    [
      ...settled.map(b => ({ ...b, radius: 70 })),
      { ...landing, radius: 30 },
      { ...raft, radius: 40 },
      ...(moored ? [{ ...moored, radius: 8 }] : []),
    ],
    () => [0, 1],
    (x, z) => (inView(x, z, 6) ? 1 : 0),
    15,
    seed,
  );
  // Gulls fly over the land, preferring ground far from the buildings and
  // leaving the floating flock to itself.
  gullsInFlight(
    box,
    { left: -radiusX + 16, right: radiusX - 16, back: -radiusZ + 16, front: radiusZ - 16 },
    elevation,
    (x, z) => {
      if (!dry(x, z) || !awayFromBuildings(x, z, 40) || Math.hypot(x - raft.x, z - raft.z) < 40) return 0;
      const distance = Math.min(1, Math.min(...settled.map(b => Math.hypot(x - b.x, z - b.z))) / 100);
      return distance * distance;
    },
    harbour,
    3,
  );

  // Woods grow in stands on both sides of the valley, thinning toward the
  // river, fields, tracks and beach, with deer at their edges.
  // Sampling the stands by distance from the river balances the two sides.
  function woodland(x: number, z: number) {
    return (
      relief(Math.abs(x - riverX(z)) + 82, z - 134) +
      0.25 * Math.min(1, Math.max(0, -z / 75)) +
      0.3 * THREE.MathUtils.smoothstep(Math.abs(x - riverX(z)), 30, 80)
    );
  }
  // About two fifths of the dry land carries woodland stands.
  const cover = coverShare(woodland, radius, dry, 0.4);
  // The deer keeps to the woods, away from the tracks, where the trees open
  // round it into a small clearing.
  function thicket(x: number, z: number) {
    return cover(x, z) > 0.35 &&
      inView(x, z, 4) &&
      free(x, z) &&
      levelGround(elevation, x, z) &&
      track.every(p => Math.abs(p.x - x) + Math.abs(p.z - z) > 8)
      ? 1
      : 0;
  }
  const haunt = weightedSite(-radiusX + 8, radiusX - 8, -radiusZ + 8, radiusZ - 8, 2, thicket, wildlife);
  if (haunt) {
    // It faces out of the trees, down the slope of the woodland cover, as
    // if watching the open ground.
    const outX = cover(haunt.x - 4, haunt.z) - cover(haunt.x + 4, haunt.z),
      outZ = cover(haunt.x, haunt.z - 4) - cover(haunt.x, haunt.z + 4);
    yard.graze(deer, haunt.x, haunt.z, 1.4, Math.atan2(-outZ, outX), { random: wildlife, habitat: thicket });
  }

  // The millpond's surface and the face of the weir sit over the water
  // cells above it; the sea surface serves the tidal river and the sea.
  const river = waterLevels(phase);
  const plant = treePlanter(box, designs, seed);
  // The water's edge winds between blocks, except beside plots in use.
  function fixed(x: number, z: number) {
    return wheelPit(x, z) || clear.occupied(x, z);
  }
  const ground = blockHeights(
    (x, z) => trail.height(x, z) ?? fields.height(x, z) ?? elevation(x, z),
    fixed,
    (x, z) => layer(x, z, () => weathered.between(x, z)),
    radius + 4,
  );
  function wetBlock(x: number, z: number) {
    return ground(x, z) < surface(x, z);
  }
  function onBeach(x: number, z: number, h: number) {
    return h > 0 && h <= 2 && coastZ(x) - z < 8 && Math.abs(x - riverX(z)) > riverHalf(z) + 2;
  }
  function drawBlock(x: number, z: number, trodden: boolean) {
    const h = ground(x, z),
      isWet = wetBlock(x, z),
      top = surface(x, z);
    const color =
      // Feet leave no path on a beach.
      onBeach(x, z, h)
        ? palette.sand
        : trodden
          ? palette.tan
          : isWet
            ? seaward(x, z) <= 0
              ? seabed(h)
              : palette.mud
            : weathered.rocky(x, z, ground)
              ? palette.stone
              : grassShade((h - lift(z)) / 28 + 0.25 * relief(x - 58, z + 94));
    land.block(x, z, h, color, { water: isWet ? top : undefined });
    if (!isWet || top === 0) return;
    river.pool(x, z, top);
    if (surface(x, z + 1) === top || !wetBlock(x, z + 1)) return;
    // The weir: a stone sill under a falling sheet of water, broken into
    // whitewater, with a churned pad at its foot.
    river.fall(x, z, 0, 1, top, 0, { reach: [0.6, 0.35] });
    box(x, top - 0.75, z + 0.25, 1, 0.5, 0.5, palette.stone);
  }
  eachCell(extent, random, (x, z, chance, sapling) => {
    const path = trail.height(x, z);
    const trodden = path !== undefined || lofts.onPath(x, z) || barns.onPath(x, z);
    eachBlock(x, z, (bx, bz) => drawBlock(bx, bz, trodden));
    const h = path ?? fields.height(x, z) ?? elevation(x, z);
    const isWet = path === undefined && wet(x, z);
    if (isWet || h <= 1 || onBeach(x, z, h) || !insideBounds(bounds, x, z, 3) || clear.covers(x, z)) return;
    plantStand(plant, x, rootHeight(ground, x, z), z, cover(x, z), chance, () => sapling < 0.23);
  });

  return {
    mesh: buildMesh(),
    routes: trail.routes,
    chimneys,
    extras: [river.foam(), ...turning.map(({ part }) => part)],
    turning,
    // The millpond above the weir, and the face of the weir.
    water: river.water(),
    // The mill stands at the heart of the valley, between the hills and
    // the beach, so a vista centred on it fills the frame with land.
    focus: new THREE.Vector3(millX, head + 1, millZ),
    depth: riverDepthMap((x, z) => (wet(x, z) ? surface(x, z) - elevation(x, z) : 0), 2 * radius + 2),
    bounds,
  };
}
