import * as THREE from "three";
import { dinghyOffshore, mooredBoat } from "./boats";
import { snowOnRoofs } from "./building";
import { besideAny, cardinal, cellKey, type Cell } from "./cells";
import { buildCottage, cottageDoor } from "./cottage";
import { designsFor } from "./designs";
import { cameraSide, towardCamera as cameraDirection } from "./framing";
import { gullsInFlight, waterfowl } from "./waterbirds";
import { islandShape, type IslandKind } from "./islands";
import type { GenerateOptions, Generated } from "./landscape";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { grassShade, palette, seabedShade } from "./palette";
import { penguinColony } from "./penguins";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { findSite, reservoir } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, groundColumns, terrainField } from "./terrain";
import { pier, shoreStairs, stairTreads } from "./trail-details";
import { seawardLean, treePlanter, type Species } from "./trees";
import { voxel } from "./scale";
import { lighthouse } from "./lighthouse";
import { at, facing, glowBatch, voxelBatch } from "./voxels";
import { cardsFor } from "./variety";
import { depthTexture } from "./water";

// The stone bothy, net mender's house and crofter's cottage.
const smallHouses = [0, 2, 3];

export function buildIsland(
  { seed, model, density, designs = designsFor(seed), cards }: GenerateOptions,
  kind: IslandKind,
): Generated {
  const bounds = { x: 0, z: 0, width: 76 * density, depth: 56 * density };
  const depthExtent = 128 * density;
  const oceanDepth = 7;
  // Cover the far corners of the vista frustum even at the widest zoom.
  const seaExtent = 3200 * density;
  const random = seededRandom(seed);
  const relief = terrainField(seed);

  const wildlife = wildlifeRandom(seed);
  const dealt = cards ?? cardsFor(kind === "tropical" ? "island" : kind, seed);
  // A house on its own is a small one, as a two-storey house or a farmhouse
  // looks lost on a small island. Larger houses have neighbours.
  const cottageDesign = dealt ? smallHouses[designs.cottage % smallHouses.length] : designs.cottage;
  const shape = islandShape(kind, random, density, relief, dealt);
  const unit = 0.5;
  // Let offshore shallows grade into the deep floor before the depth map ends.
  function outlineHeight(worldX: number, worldZ: number) {
    const height = shape.height(worldX, worldZ);
    const radius = Math.hypot(worldX, worldZ) / shape.scale;
    if (model || radius <= 22) return height;
    return Math.min(height, Math.floor((-oceanDepth * THREE.MathUtils.smoothstep(radius, 22, 31)) / unit) * unit);
  }
  // Weathering works on the half-unit lattice, with heights counted in
  // half units, so the land wears as it would on whole cells.
  const weathered = weatheredLand(
    seed,
    Math.ceil(42 * density) / unit + 2,
    (i, j) => outlineHeight(i * unit, j * unit) / unit,
    (i, j) => outlineHeight(i * unit, j * unit) < 0,
  );
  // Heights are sampled many times on the half-unit lattice while the island
  // is laid out, so remember each lattice point across the depth map.
  const lattice = cachedLattice((i, j) => Math.floor(weathered.height(i, j)) * unit, (depthExtent / 2 + 4) / unit);
  const naturalHeight = (x: number, z: number) => lattice(x / unit, z / unit);

  // Survey water cells touching dry land. Ranking the nearest one for each
  // shelf lets the house face a short, visible route into the sheltered cove.
  const shoreline: Cell[] = [];
  for (let z = -Math.ceil(30 * density); z <= 30 * density; z += unit) {
    for (let x = -Math.ceil(40 * density); x <= 40 * density; x += unit) {
      if (naturalHeight(x, z) >= 0) continue;
      if (besideAny(x, z, (nx, nz) => naturalHeight(nx, nz) >= 0, unit)) shoreline.push({ x, z });
    }
  }
  // A landing needs a channel to the open sea, deep enough for a boat, so
  // flood inward from the edge of the survey through water a unit deep.
  const surveyX = Math.ceil(40 * density),
    surveyZ = Math.ceil(30 * density);
  const navigable = (x: number, z: number) =>
    Math.abs(x) <= surveyX && Math.abs(z) <= surveyZ && naturalHeight(x, z) <= -2 * unit;
  const seaward = new Set<string>();
  const flood: Cell[] = [];
  for (let x = -surveyX; x <= surveyX; x += unit) for (const z of [-surveyZ, surveyZ]) flood.push({ x, z });
  for (let z = -surveyZ; z <= surveyZ; z += unit) for (const x of [-surveyX, surveyX]) flood.push({ x, z });
  while (flood.length) {
    const { x, z } = flood.pop()!;
    const key = cellKey(x, z);
    if (seaward.has(key) || !navigable(x, z)) continue;
    seaward.add(key);
    for (const [dx, dz] of cardinal) flood.push({ x: x + dx * unit, z: z + dz * unit });
  }
  // The landing's pier reaches a couple of units out to the channel.
  const reach = 2;
  const landings = shoreline.filter(cell => {
    for (let dz = -reach; dz <= reach; dz += unit)
      for (let dx = -reach; dx <= reach; dx += unit) if (seaward.has(cellKey(cell.x + dx, cell.z + dz))) return true;
    return false;
  });
  function nearestWater(x: number, z: number) {
    const cells = landings.length ? landings : shoreline;
    let closest = cells[0],
      best = Infinity;
    for (const cell of cells) {
      const distance = (cell.x - x) ** 2 + (cell.z - z) ** 2;
      if (distance < best) {
        best = distance;
        closest = cell;
      }
    }
    return closest;
  }
  // The stairs leave the front of the house and step toward the shore,
  // along whichever axis has further to go.
  function stairRoute(houseX: number, houseZ: number, shore: Cell) {
    const dx = shore.x - houseX,
      dz = shore.z - houseZ;
    const forwardX = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : 0;
    const forwardZ = forwardX === 0 ? Math.sign(dz) : 0;
    let x = houseX + forwardX * 1.5,
      z = houseZ + forwardZ * 1.5;
    const route = [{ x, z }];
    while (x !== shore.x || z !== shore.z) {
      if (Math.abs(shore.x - x) > Math.abs(shore.z - z)) x += Math.sign(shore.x - x) * unit;
      else z += Math.sign(shore.z - z) * unit;
      route.push({ x, z });
    }
    return route;
  }
  const { search, cove } = shape;
  // `away` is the cost of facing other than toward the camera.
  const cottageSite = (area: typeof search, lowest: number, away = shape.facesFront ? Infinity : 30) =>
    findSite(
      Math.round(area.left / unit) * unit,
      Math.round(area.right / unit) * unit,
      Math.round(area.back / unit) * unit,
      Math.round(area.front / unit) * unit,
      unit,
      (x, z) => {
        const h = naturalHeight(x, z);
        if (h < lowest) return Infinity;
        const shore = nearestWater(x, z);
        const dx = shore.x - x,
          dz = shore.z - z;
        const corners = [-1, 1].flatMap(ox => [-0.5, 0.5].map(oz => naturalHeight(x + ox, z + oz)));
        const shelf = Math.max(...corners) - Math.min(...corners);
        const bayDistance = Math.hypot(shore.x / shape.scale - cove.x, shore.z / shape.scale - cove.z);
        // The camera stands off the facade. Facing +z puts the midday sun to
        // the front and left of the view, as in the other scenes; facing -x
        // puts it behind the camera. The other ways look into the sun.
        const facing = Math.abs(dx) > Math.abs(dz) ? (dx < 0 && !shape.facesFront ? 4 : away) : dz < 0 ? away : 0;
        // Keep the stairs on land until they reach the landing.
        const wet = stairRoute(x, z, shore).filter(p => naturalHeight(p.x, p.z) < 0).length - 1;
        return (
          shelf +
          Math.abs(h - 2.5) +
          bayDistance * 0.7 +
          facing +
          wet * 10 +
          shape.siteBias(x, z) +
          Math.hypot(dx, dz) * 0.25
        );
      },
    );
  // A low island may offer no high terrace, or none on its headland.
  const anywhere = { left: -34 * density, right: 34 * density, back: -24 * density, front: 24 * density };
  const cottage =
    cottageSite(search, 2) ??
    cottageSite(anywhere, 2) ??
    cottageSite(anywhere, unit) ??
    cottageSite(anywhere, unit, 30)!;
  const { x: cottageX, z: cottageZ } = cottage;
  const terrace = naturalHeight(cottageX, cottageZ);
  const foundationTop = terrace + unit;
  const dockTop = unit;
  const shore = nearestWater(cottageX, cottageZ);
  const dx = shore.x - cottageX,
    dz = shore.z - cottageZ;
  const forwardX = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : 0;
  const forwardZ = forwardX === 0 ? Math.sign(dz) : 0;
  const sideX = forwardZ,
    sideZ = -forwardX;
  const route = stairRoute(cottageX, cottageZ, shore);
  let { x, z } = route[route.length - 1];
  // Very steep banks need a few more cells of run out over the water.
  const risers = Math.round((foundationTop - dockTop) / unit);
  while (route.length <= risers) {
    x += forwardX * unit;
    z += forwardZ * unit;
    route.push({ x, z });
  }
  const treads = stairTreads(route, foundationTop, risers);
  const stairs = new Set(route.map(p => cellKey(p.x, p.z)));
  const onStairs = (x: number, z: number) => stairs.has(cellKey(x, z));
  const nearSteps = (x: number, z: number, margin: number) =>
    route.some(p => Math.abs(x - p.x) <= margin && Math.abs(z - p.z) <= margin);
  const facadeAngle = Math.atan2(forwardX, forwardZ);
  const doorOffset = cottageDoor(cottageDesign);
  const centreX = cottageX - sideX * doorOffset;
  const centreZ = cottageZ - sideZ * doorOffset;
  // Ground levelled for the buildings a feature adds.
  const pads: { x: number; z: number; halfX: number; halfZ: number; h: number }[] = [];
  function height(x: number, z: number) {
    for (const pad of pads) if (Math.abs(x - pad.x) <= pad.halfX && Math.abs(z - pad.z) <= pad.halfZ) return pad.h;
    const across = (x - centreX) * sideX + (z - centreZ) * sideZ;
    const along = (x - centreX) * forwardX + (z - centreZ) * forwardZ;
    if (Math.abs(across) <= 1.75 && Math.abs(along) <= 1.25) return terrace;
    return naturalHeight(x, z);
  }

  const batch = voxelBatch();
  const { terrainLayer, buildMesh } = batch;
  const box = shape.polar ? snowOnRoofs(batch.box) : batch.box;
  // Island terrain stands on half-unit columns over a shallow floor.
  const columns = groundColumns(batch, -unit, unit);
  const seabed = terrainLayer();
  // Turf or boards laid over sand.
  const overSand = terrainLayer();
  // Shallows clear enough to see the bed show it as stepped voxels. Deeper
  // water hides a smooth floor beneath.
  const shelfDepth = 3.5;
  // Rocky shores shelve through stone rather than sand.
  const wetSand = new THREE.Color(shape.polar ? palette.stone : palette.sand);
  const silt = new THREE.Color(palette.silt);
  const bedColor = new THREE.Color();
  // Silt gathers in irregular patches across the bed.
  const patches = (x: number, z: number) => relief(3 * x - 53, 3 * z + 37);
  const bedDepth = (x: number, z: number, y: number) => THREE.MathUtils.clamp(-y / 7 + patches(x, z) * 0.25, 0, 1);
  // The smooth deep floor grades between the shallow and deep colours.
  const floorTint = (x: number, z: number, y: number) => bedColor.copy(wetSand).lerp(silt, bedDepth(x, z, y));
  const planter = treePlanter(box, designs, seed, shape.polar);
  const atSea = (x: number, z: number) => naturalHeight(x, z) < 0;
  function plantTree(x: number, top: number, z: number, species: Species, young: boolean, design?: number) {
    planter(x, top, z, species, young, design, false, species === "palm" ? seawardLean(x, z, atSea) : undefined);
  }

  // Walk inland from the shore stairs along contours, up to `limit` cells,
  // with the way to each cell reached.
  type Approach = Cell & { approach: Cell[] };
  function walks(limit: number) {
    const approaches: Approach[] = route.map(p => ({ ...p, approach: [] }));
    const surveyed = new Set(stairs);
    for (let i = 0; limit && i < approaches.length; i++) {
      const p = approaches[i];
      if (p.approach.length >= limit) continue;
      const top = p.approach.length ? height(p.x, p.z) + unit : treads[i].y;
      for (const [dx, dz] of cardinal) {
        const x = p.x + dx * unit,
          z = p.z + dz * unit,
          key = cellKey(x, z);
        const h = height(x, z);
        if (
          surveyed.has(key) ||
          h < 0 ||
          Math.abs(h + unit - top) > unit ||
          pads.some(pad => Math.abs(x - pad.x) <= pad.halfX && Math.abs(z - pad.z) <= pad.halfZ) ||
          (Math.abs((x - centreX) * sideX + (z - centreZ) * sideZ) < 2 &&
            Math.abs((x - centreX) * forwardX + (z - centreZ) * forwardZ) < 1.5)
        )
          continue;
        surveyed.add(key);
        approaches.push({ x, z, approach: [...p.approach, { x, z }] });
      }
    }
    return approaches;
  }

  // Build on level, dry ground clear of the stairs and other buildings, at
  // the cheapest site by `cost`, and level its footprint.
  const glow = glowBatch();
  const extraChimneys: THREE.Vector3[] = [];
  const lanes = new Set<string>();
  function buildSite(halfX: number, halfZ: number, spread: number, cost: (x: number, z: number, h: number) => number) {
    const site = findSite(-36 * density, 36 * density, -26 * density, 26 * density, unit, (x, z) => {
      const h = naturalHeight(x, z);
      if (h < unit || Math.hypot(x - centreX, z - centreZ) < 7 || nearSteps(x, z, 4)) return Infinity;
      if (pads.some(pad => Math.hypot(x - pad.x, z - pad.z) < spread)) return Infinity;
      let low = h,
        high = h;
      for (const dx of [-halfX, 0, halfX])
        for (const dz of [-halfZ, 0, halfZ]) {
          const corner = naturalHeight(x + dx, z + dz);
          low = Math.min(low, corner);
          high = Math.max(high, corner);
        }
      if (low < 0 || high - low > 1.5) return Infinity;
      for (let dx = -halfX; dx <= halfX; dx += unit)
        for (let dz = -halfZ; dz <= halfZ; dz += unit) if (lanes.has(cellKey(x + dx, z + dz))) return Infinity;
      return (high - h) * 4 + (h - low) * 2 + cost(x, z, h);
    });
    if (site) pads.push({ ...site, halfX, halfZ, h: naturalHeight(site.x, site.z) });
    return site && { ...site, floor: naturalHeight(site.x, site.z) + unit };
  }
  if (dealt?.feature === "lighthouse") {
    // On a tip of the bay toward the camera, well away from the cottage.
    const tower = buildSite(1.5, 1.5, 0, (x, z) => -0.25 * Math.hypot(x - centreX, z - centreZ) - 0.4 * z);
    if (tower) lighthouse(at(box, tower.x, tower.floor, tower.z), at(glow.box, tower.x, tower.floor, tower.z));
  } else if (dealt?.feature === "hamlet") {
    // Neighbours along the shore of the bay, facing the camera, each within
    // a walk of the landing. One is a larger house.
    // Cliffs can cut a landing off, and then the houses stand along the shore
    // without a way between them.
    let cutOff = false;
    for (const design of [1 + 3 * (seed % 2), ...smallHouses.filter(d => d !== cottageDesign)]) {
      const reached = new Set(walks(140).map(p => cellKey(p.x, p.z)));
      const doorX = Math.round(cottageDoor(design) / unit) * unit;
      const cost = (x: number, z: number, h: number) => {
        const front = naturalHeight(x + doorX, z + 2);
        if ((!cutOff && !reached.has(cellKey(x + doorX, z + 2))) || Math.abs(front - h) > unit) return Infinity;
        return (
          Math.abs(h - unit) * 2 +
          Math.hypot(x / shape.scale - cove.x, z / shape.scale - cove.z) * 0.8 +
          Math.hypot(x - centreX, z - centreZ) * 0.2
        );
      };
      let house = buildSite(2, 1.5, 7, cost);
      if (!house && !extraChimneys.length) {
        cutOff = true;
        house = buildSite(2, 1.5, 7, cost);
      }
      if (!house) continue;
      const top = buildCottage(facing(box, house.x, house.floor, house.z, 0, 1), design);
      extraChimneys.push(top.add(new THREE.Vector3(house.x, house.floor, house.z)));
      // A path joins the door to the landing.
      const way = walks(200).find(p => p.x === house.x + doorX && p.z === house.z + 2);
      for (const p of way?.approach ?? []) lanes.add(cellKey(p.x, p.z));
    }
  }
  const built = (x: number, z: number) =>
    pads.some(
      // Palms leave the front of each house open to the view.
      pad => Math.abs(x - pad.x) <= pad.halfX + 1.5 && z >= pad.z - pad.halfZ - 1.5 && z <= pad.z + pad.halfZ + 6,
    );

  // The selected approach to a loft site becomes the path to its door.
  const approaches = walks(density >= 1.5 ? 28 : 0);
  const yards = placeOutbuildings(
    box,
    // An island has little level ground, so its store waits for a denser landscape.
    outbuildingsFor(density, ["nets", "store"], [1.5, 3]),
    approaches,
    unit,
    (x, z) => height(x, z) + unit,
    (x, z) => Math.hypot(x - centreX, z - centreZ) > 2.5 && !onStairs(x, z) && !built(x, z),
  );
  const snap = (v: number) => Math.round(v * 2) / 2;
  const floeTop = 0.25;
  const rocky = (x: number, z: number) =>
    weathered.rocky(x / unit, z / unit, (i, j) => height(i * unit, j * unit) / unit);
  const isSteep = (x: number, z: number, h: number) =>
    besideAny(x, z, (nx, nz) => Math.abs(height(nx, nz) - h) > unit, unit);
  const landX = Math.ceil(42 * density),
    landZ = Math.ceil(28 * density);
  // Survey the shallow shelf across the depth map so its steps
  // follow the coast all the way into deep water.
  const bedX = model ? landX : depthExtent / 2;
  const bedZ = model ? landZ : depthExtent / 2;
  for (let z = -bedZ; z <= bedZ; z += unit) {
    for (let x = -bedX; x <= bedX; x += unit) {
      const h = height(x, z);
      if (h < 0) {
        const inside =
          !model || (Math.abs(x) + unit / 2 <= bounds.width / 2 && Math.abs(z) + unit / 2 <= bounds.depth / 2);
        if (h >= -shelfDepth && inside)
          seabed(x, h - 0.75, z, unit, 1.5, unit, seabedShade(bedDepth(x, z, h), shape.polar));
        continue;
      }
      if (Math.abs(x) > landX || Math.abs(z) > landZ) continue;
      // The landing and stairs replace entire columns in the bank. Their
      // supports fill those columns down to the same base as the terrain.
      if (onStairs(x, z)) continue;
      const top = h + unit;
      // Rock rises to a surface course of grass or snow; beaches are sand
      // all the way down.
      const lane = lanes.has(cellKey(x, z));
      const path = lane || yards.onPath(x, z);
      const turfOnSand = h >= 1 && shape.sandy?.(x, z);
      if (turfOnSand) {
        const cover = path ? palette.tan : grassShade(h / 8 + 0.25 * relief(x - 29, z + 47));
        columns.solid(x, z, top - unit, palette.sand);
        overSand(x, top - unit / 2, z, unit, unit, unit, cover);
      } else if (shape.polar) {
        // Snow lies on level rock; cliffs and the tideline stay bare.
        const bare = h < unit || isSteep(x, z, h) || rocky(x, z);
        columns.layered(x, z, top, path ? palette.tan : bare ? palette.stone : palette.white, h);
        if (h < 1) continue;
      } else if (h >= 1) {
        columns.layered(
          x,
          z,
          top,
          path ? palette.tan : rocky(x, z) ? palette.stone : grassShade(h / 8 + 0.25 * relief(x - 29, z + 47)),
          h,
        );
      } else {
        // Feet leave no path on a beach.
        columns.solid(x, z, top, palette.sand);
        if (!(shape.beachTrees && h > 0)) continue;
      }
      const density = shape.density(x, z, h);
      if (built(x, z) || lane) continue;
      if (yards.near(x, z) || yards.onPath(x, z) || Math.hypot(x - centreX, z - centreZ) < 3.5 || random() > density)
        continue;
      const { species, design } = shape.tree(x, z, h, Math.hypot(x - centreX, z - centreZ));
      // Leave a verge on the shore stairs without shifting the random
      // sequence for the rest of the woodland.
      const young = random() < 0.25;
      if (!nearSteps(x, z, species === "palm" ? 2 : 1)) {
        plantTree(x, top, z, species, young, design);
        continue;
      }
      // Keep beach palms framing the stairs by moving them along the
      // same contour, only where the crown and trunk have room.
      if (species !== "palm") continue;
      const site = findSite(x - 3, x + 3, z - 3, z + 3, unit, (px, pz) =>
        Math.abs(px) <= landX &&
        Math.abs(pz) <= landZ &&
        height(px, pz) === h &&
        !nearSteps(px, pz, 2) &&
        Math.hypot(px - centreX, pz - centreZ) >= 3.5 &&
        !yards.near(px, pz) &&
        !yards.onPath(px, pz)
          ? Math.hypot(px - x, pz - z)
          : Infinity,
      );
      if (site) plantTree(site.x, top, site.z, species, young, design);
    }
  }

  const outlet = buildCottage(facing(box, centreX, foundationTop, centreZ, forwardX, forwardZ), cottageDesign);
  const chimney = new THREE.Vector3(
    centreX + outlet.x * sideX + outlet.z * forwardX,
    foundationTop + outlet.y,
    centreZ + outlet.x * sideZ + outlet.z * forwardZ,
  );
  shoreStairs(box, treads);
  const end = route[route.length - 1];
  // Prefer a straight pier, provided its entire deck is over open water.
  const previous = route[route.length - 2];
  const incoming = [Math.sign(end.x - previous.x), Math.sign(end.z - previous.z)];
  const headings = [incoming, [incoming[1], -incoming[0]], [-incoming[1], incoming[0]]];
  const [pierX, pierZ] =
    headings.find(([dx, dz]) =>
      [1, 2, 3].every(i =>
        [-0.375, 0.375].every(
          side => naturalHeight(end.x + dx * unit * i + dz * side, end.z + dz * unit * i - dx * side) < 0,
        ),
      ),
    ) ?? incoming;
  pier(box, end, pierX, pierZ, naturalHeight);

  // The floor mesh and the water's absorption map use the same soundings.
  const resolution = 128;
  const floorGeometry = new THREE.PlaneGeometry(
    model ? bounds.width : depthExtent,
    model ? bounds.depth : depthExtent,
    resolution - 1,
    resolution - 1,
  );
  floorGeometry.rotateX(-Math.PI / 2);
  const positions = floorGeometry.getAttribute("position");
  const samples = new Uint8Array(resolution * resolution);
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const natural = naturalHeight(x, z);
    // Sink the smooth floor below the stepped shallows so it never pokes through.
    const y = natural >= -shelfDepth - unit ? natural - 1.5 : THREE.MathUtils.clamp(natural, -oceanDepth, -0.14);
    // The floor and water sample the same world-space footprint at every voxel density.
    const col = i % resolution;
    const row = Math.floor(i / resolution);
    const sampleX = (col / (resolution - 1) - 0.5) * depthExtent;
    const sampleZ = (row / (resolution - 1) - 0.5) * depthExtent;
    samples[i] = Math.round(255 * THREE.MathUtils.clamp(-naturalHeight(sampleX, sampleZ) / 6, 0.14 / 6, 1));
    // The outer ring is deep ocean and continues beneath the full sea surface.
    const outerX = !model && (col === 0 || col === resolution - 1);
    const outerZ = !model && (row === 0 || row === resolution - 1);
    positions.setXYZ(
      i,
      outerX ? (Math.sign(x) * seaExtent) / 2 : x,
      outerX || outerZ ? -oceanDepth : y,
      outerZ ? (Math.sign(z) * seaExtent) / 2 : z,
    );
    (outerX || outerZ ? silt : floorTint(x, z, Math.min(natural, -0.14))).toArray(colors, i * 3);
  }
  floorGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  floorGeometry.computeVertexNormals();
  const floor = new THREE.Mesh(floorGeometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  floor.receiveShadow = true;

  // Submerged stones give the transparent shallows visible depth cues.
  for (let i = 0; i < 550; i++) {
    const x = (random() * 44 - 22) * shape.scale;
    const z = (random() * 32 - 16) * shape.scale;
    const y = naturalHeight(x, z);
    if (y > -0.5 || y < -2.5) continue;
    if (model && (Math.abs(x) + 0.5 >= bounds.width / 2 || Math.abs(z) + 0.5 >= bounds.depth / 2)) continue;
    // Each stone is one to three voxels across, on their grid.
    const size = Math.max(1, Math.round((0.22 + random() * 0.52) / voxel));
    const [w, h, d] = [size, Math.max(1, Math.round(size * 0.7)), Math.max(1, Math.round(size * 0.8))];
    const snap = (v: number, n: number) => (Math.round(v / voxel - n / 2) + n / 2) * voxel;
    box(snap(x, w), snap(y, h), snap(z, d), w * voxel, h * voxel, d * voxel, palette.stone);
  }
  const landing = { x: end.x + pierX, z: end.z + pierZ };
  // Sea ice drifts in floes across the open water, clear of the land and
  // the landing. Each floe is a ragged disc of whole terrain cells.
  const floes = new Set<string>();
  const floeCells: Cell[] = [];
  if (shape.polar) {
    const ice = terrainLayer();
    const spanX = model ? bounds.width / 2 - 1 : 48 * density,
      spanZ = model ? bounds.depth / 2 - 1 : 36 * density;
    const target = Math.round(18 * density);
    for (let attempt = 0, count = 0; attempt < 30 * target && count < target; attempt++) {
      const cx = Math.round(((random() * 2 - 1) * spanX) / unit) * unit;
      const cz = Math.round(((random() * 2 - 1) * spanZ) / unit) * unit;
      const radius = 0.75 + random() * random() * 2.5;
      const turn = random() * Math.PI * 2;
      const cells: Cell[] = [];
      // Keep the cells on the terrain lattice so `onFloe` finds them.
      const span = Math.ceil(radius / unit) * unit;
      for (let z = cz - span; z <= cz + span; z += unit)
        for (let x = cx - span; x <= cx + span; x += unit) {
          const angle = Math.atan2(z - cz, x - cx);
          const edge = radius * (1 + 0.2 * Math.sin(3 * angle + turn) + 0.12 * Math.cos(5 * angle - turn));
          if (Math.hypot(x - cx, z - cz) <= edge) cells.push({ x, z });
        }
      const clear = ({ x, z }: Cell) =>
        Math.abs(x) <= spanX &&
        Math.abs(z) <= spanZ &&
        [-1, 0, 1].every(i =>
          [-1, 0, 1].every(
            j => !floes.has(cellKey(x + i * unit, z + j * unit)) && naturalHeight(x + 2 * i, z + 2 * j) < -1,
          ),
        ) &&
        Math.hypot(x - landing.x, z - landing.z) > 4 &&
        Math.hypot(x - end.x, z - end.z) > 4;
      if (cells.length < 4 || !cells.every(clear)) continue;
      count++;
      for (const cell of cells) {
        floes.add(cellKey(cell.x, cell.z));
        floeCells.push(cell);
        ice(cell.x, floeTop - 0.25, cell.z, unit, 0.5, unit, palette.white);
      }
    }
  }
  const onFloe = (x: number, z: number) => floes.has(cellKey(snap(x), snap(z)));
  const home = { x: centreX, z: centreZ };
  const awayFromHome = (x: number, z: number, distance: number) => Math.hypot(x - home.x, z - home.z) > distance;
  const inFrame = (x: number, z: number, margin: number) =>
    Math.abs(x) + margin < bounds.width / 2 && Math.abs(z) + margin < bounds.depth / 2;
  // Favour the side of the island the camera sees.
  const facingCamera = cameraSide(facadeAngle, { x: 0, z: 0 }, 0.2);
  // Gulls float in the shallows along a stretch of shore away from the
  // cottage and its landing.
  const resting = reservoir<Cell>(wildlife);
  for (const cell of shoreline)
    resting.offer(
      cell,
      inFrame(cell.x, cell.z, 3) && awayFromHome(cell.x, cell.z, 16 * density) ? facingCamera(cell.x, cell.z) : 0,
    );
  const raft = resting.chosen ?? landing;
  waterfowl(
    box,
    raft.x,
    raft.z,
    -0.45,
    (x, z) => {
      if (
        Math.abs(x) >= bounds.width / 2 ||
        Math.abs(z) >= bounds.depth / 2 ||
        onStairs(snap(x), snap(z)) ||
        onFloe(x, z)
      )
        return 0;
      return -naturalHeight(snap(x), snap(z));
    },
    wildlife,
    4,
    { avoid: [landing, home] },
  );
  // Boats and gulls in flight draw from their own stream so they leave
  // the landscape and the other wildlife in place.
  const harbour = harbourRandom(seed);
  const sounding = (x: number, z: number) =>
    (model && !inFrame(x, z, 1)) || onFloe(x, z) ? 0 : -naturalHeight(snap(x), snap(z));
  const moored = mooredBoat(box, landing, [pierX, pierZ], sounding, seed);
  const halfWidth = bounds.width / 2 - 2,
    halfDepth = bounds.depth / 2 - 2;
  const frame = { left: -halfWidth, right: halfWidth, back: -halfDepth, front: halfDepth };
  // The dinghy sails clear of the cottage and landing, heading out to sea.
  const fleet: { x: number; z: number; radius: number }[] = [];
  const sail = () =>
    dinghyOffshore(
      box,
      frame,
      sounding,
      harbour,
      [
        { ...home, radius: (fleet.length ? 12 : 28) * density },
        { ...landing, radius: 10 * density },
        { ...raft, radius: 4 },
        ...(moored ? [{ ...moored, radius: 4 }] : []),
        ...fleet,
      ],
      (x, z) => [x / Math.hypot(x, z), z / Math.hypot(x, z)],
      // Further from the cottage spreads the scene's interest.
      (x, z) =>
        (shape.sailing?.(x, z) ?? 1) *
        facingCamera(x, z) *
        Math.min(2, Math.hypot(x - home.x, z - home.z) / (20 * density)),
      6 * density,
      seed,
      fleet.length,
    );
  for (let i = 0; i < (dealt?.feature === "regatta" ? 5 : 1); i++) {
    const boat = sail();
    if (boat) fleet.push({ ...boat, radius: 5 });
  }
  // Gulls in flight keep over the mainland rather than a narrow spit or
  // sand bar, prefer the far side from the cottage, and leave the floating
  // flock to itself.
  const land = (x: number, z: number) => naturalHeight(snap(x), snap(z)) >= 1;
  const mainland = (x: number, z: number) => {
    let around = 0;
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * Math.PI * 2;
      if (land(x + 4 * density * Math.cos(angle), z + 4 * density * Math.sin(angle))) around++;
    }
    return around >= 7;
  };
  gullsInFlight(
    box,
    frame,
    (x, z) => naturalHeight(snap(x), snap(z)),
    (x, z) => {
      if (!awayFromHome(x, z, 10 * density) || Math.hypot(x - raft.x, z - raft.z) < 16 * density) return 0;
      // Over snow, gulls show better against the dark sea.
      if (shape.polar) return land(x, z) || !inFrame(x, z, 2) ? 0 : 0.3 + facingCamera(x, z);
      if (!land(x, z)) return 0;
      if (!mainland(x, z)) return 0;
      const distance = Math.min(1, Math.hypot(x - home.x, z - home.z) / (40 * density));
      return (0.3 + facingCamera(x, z)) * distance * distance;
    },
    harbour,
    2,
  );
  if (shape.polar) {
    // Penguins gather on level snow by the water and out on the floes,
    // clear of the cottage, its landing and the floating gulls. A second,
    // smaller group stands well away from the first.
    const shelf = (x: number, z: number) => {
      if (onFloe(x, z)) {
        const inner = cardinal.every(([dx, dz]) => onFloe(x + dx * unit, z + dz * unit));
        return inner ? 1.5 : 0;
      }
      const cx = snap(x),
        cz = snap(z),
        h = height(cx, cz);
      if (h < unit || h > 1 || isSteep(cx, cz, h) || onStairs(cx, cz) || yards.onPath(cx, cz)) return 0;
      if (yards.near(x, z)) return 0;
      // Stay within a short waddle of the water.
      let wet = false;
      for (let k = 0; k < 8 && !wet; k++) {
        const angle = (k / 8) * Math.PI * 2;
        wet = height(snap(x + 1.5 * Math.cos(angle)), snap(z + 1.5 * Math.sin(angle))) < 0;
      }
      return wet ? 1 : 0;
    };
    const habitat = (x: number, z: number) =>
      inFrame(x, z, 1) &&
      awayFromHome(x, z, 12 * density) &&
      Math.hypot(x - landing.x, z - landing.z) > 4 &&
      Math.hypot(x - raft.x, z - raft.z) > 3
        ? shelf(x, z) * (0.02 + inView(x, z) ** 2)
        : 0;
    // Favour the side of the cottage the camera sees.
    const inView = cameraSide(facadeAngle, home, 0.3);
    const { x: cameraX, z: cameraZ } = cameraDirection(facadeAngle);
    const standing = (x: number, z: number) => (onFloe(x, z) ? floeTop : height(snap(x), snap(z)) + unit);
    const area = { left: -bounds.width / 2, right: bounds.width / 2, back: -bounds.depth / 2, front: bounds.depth / 2 };
    // Most of the birds turn their white fronts toward the camera.
    const towardCamera = Math.atan2(-cameraZ, cameraX);
    const colony = penguinColony(box, area, habitat, standing, wildlife, 7 + Math.floor(wildlife() * 4), towardCamera);
    const first = colony[0];
    if (first)
      penguinColony(
        box,
        area,
        (x, z) => (Math.hypot(x - first.x, z - first.z) > 16 * density ? habitat(x, z) : 0),
        standing,
        wildlife,
        2 + Math.floor(wildlife() * 3),
        towardCamera,
      );
  }
  const depth = { texture: depthTexture(samples, resolution), extent: depthExtent };

  if (model) {
    // Enclose the bounded seabed and water on the four exposed cut faces.
    const { width, depth } = bounds;
    box(0, -7.5, 0, width, 1, depth, palette.soil);
    for (const side of [-1, 1]) {
      box(side * (width / 2 - 0.01), -3.5, 0, 0.02, 7, depth, palette.water.river);
      box(0, -3.5, side * (depth / 2 - 0.01), width, 7, 0.02, palette.water.river);
    }
  }
  const mesh = buildMesh();
  return {
    mesh,
    chimneys: [chimney, ...extraChimneys],
    routes: [treads],
    extras: dealt?.feature === "lighthouse" ? [floor, glow.buildMesh()] : [floor],
    depth,
    bounds,
    seaExtent,
    facade: facadeAngle,
    focus: new THREE.Vector3(centreX, foundationTop, centreZ),
  };
}
