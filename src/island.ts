import * as THREE from "three";
import { dinghyOffshore, mooredBoat } from "./boats";
import { besideAny, cardinal, cellKey, type Cell } from "./cells";
import { buildCottage, cottageDoor } from "./cottage";
import { designsFor } from "./designs";
import { cameraSide, towardCamera } from "./framing";
import { gullsInFlight, waterfowl } from "./waterbirds";
import { islandShape, type IslandKind } from "./islands";
import type { GenerateOptions, Generated } from "./landscape";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { grassShade, palette, seabedShade } from "./palette";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { findSite, reservoir } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, groundColumns, terrainField } from "./terrain";
import { pier, shoreStairs, stairTreads } from "./trail-details";
import { seawardLean, treePlanter, type Species } from "./trees";
import { quarterVoxel } from "./scale";
import { lighthouse } from "./lighthouse";
import { at, facing, glowBatch, voxelBatch } from "./voxels";
import { cardsFor } from "./variety";
import { depthTexture } from "./water";

// The ground an island needs, in square voxels at a density of 1, to hold more
// than one house.
const hamletArea = 700;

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
  const halfVoxel = 0.5;
  // Let offshore shallows grade into the deep floor before the depth map ends.
  function outlineHeight(worldX: number, worldZ: number) {
    const height = shape.height(worldX, worldZ);
    const radius = Math.hypot(worldX, worldZ) / shape.scale;
    if (model || radius <= 22) return height;
    return Math.min(
      height,
      Math.floor((-oceanDepth * THREE.MathUtils.smoothstep(radius, 22, 31)) / halfVoxel) * halfVoxel,
    );
  }
  // Weathering works on the half-voxel lattice, with heights counted in
  // half voxels, so the land wears as it would on whole cells.
  const weathered = weatheredLand(
    seed,
    Math.ceil(42 * density) / halfVoxel + 2,
    (i, j) => outlineHeight(i * halfVoxel, j * halfVoxel) / halfVoxel,
    (i, j) => outlineHeight(i * halfVoxel, j * halfVoxel) < 0,
  );
  // Heights are sampled many times on the half-voxel lattice while the island
  // is laid out, so remember each lattice point across the depth map.
  const lattice = cachedLattice(
    (i, j) => Math.floor(weathered.height(i, j)) * halfVoxel,
    (depthExtent / 2 + 4) / halfVoxel,
  );
  function naturalHeight(x: number, z: number) {
    return lattice(x / halfVoxel, z / halfVoxel);
  }

  // Survey water cells touching dry land. Ranking the nearest one for each
  // shelf lets the house face a short, visible route into the sheltered cove.
  const shoreline: Cell[] = [];
  for (let z = -Math.ceil(30 * density); z <= 30 * density; z += halfVoxel) {
    for (let x = -Math.ceil(40 * density); x <= 40 * density; x += halfVoxel) {
      if (naturalHeight(x, z) >= 0) continue;
      if (besideAny(x, z, (nx, nz) => naturalHeight(nx, nz) >= 0, halfVoxel)) shoreline.push({ x, z });
    }
  }
  // A landing needs a channel to the open sea, deep enough for a boat, so
  // flood inward from the edge of the survey through water a voxel deep.
  const surveyX = Math.ceil(40 * density),
    surveyZ = Math.ceil(30 * density);
  function navigable(x: number, z: number) {
    return Math.abs(x) <= surveyX && Math.abs(z) <= surveyZ && naturalHeight(x, z) <= -2 * halfVoxel;
  }
  const seaward = new Set<string>();
  const flood: Cell[] = [];
  for (let x = -surveyX; x <= surveyX; x += halfVoxel) for (const z of [-surveyZ, surveyZ]) flood.push({ x, z });
  for (let z = -surveyZ; z <= surveyZ; z += halfVoxel) for (const x of [-surveyX, surveyX]) flood.push({ x, z });
  while (flood.length) {
    const { x, z } = flood.pop()!;
    const key = cellKey(x, z);
    if (seaward.has(key) || !navigable(x, z)) continue;
    seaward.add(key);
    for (const [dx, dz] of cardinal) flood.push({ x: x + dx * halfVoxel, z: z + dz * halfVoxel });
  }
  // The landing's pier reaches a couple of voxels out to the channel.
  const reach = 2;
  const landings = shoreline.filter(cell => {
    for (let dz = -reach; dz <= reach; dz += halfVoxel)
      for (let dx = -reach; dx <= reach; dx += halfVoxel)
        if (seaward.has(cellKey(cell.x + dx, cell.z + dz))) return true;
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
      if (Math.abs(shore.x - x) > Math.abs(shore.z - z)) x += Math.sign(shore.x - x) * halfVoxel;
      else z += Math.sign(shore.z - z) * halfVoxel;
      route.push({ x, z });
    }
    return route;
  }
  const { search, cove } = shape;
  // `away` is the cost of facing other than toward the camera.
  function cottageSite(area: typeof search, lowest: number, away = shape.facesFront ? Infinity : 30) {
    return findSite(
      Math.round(area.left / halfVoxel) * halfVoxel,
      Math.round(area.right / halfVoxel) * halfVoxel,
      Math.round(area.back / halfVoxel) * halfVoxel,
      Math.round(area.front / halfVoxel) * halfVoxel,
      halfVoxel,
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
  }
  // A low island may offer no high terrace, or none on its headland.
  const anywhere = { left: -34 * density, right: 34 * density, back: -24 * density, front: 24 * density };
  const cottage =
    cottageSite(search, 2) ??
    cottageSite(anywhere, 2) ??
    cottageSite(anywhere, halfVoxel) ??
    cottageSite(anywhere, halfVoxel, 30)!;
  const { x: cottageX, z: cottageZ } = cottage;
  const terrace = naturalHeight(cottageX, cottageZ);
  const foundationTop = terrace + halfVoxel;
  const dockTop = halfVoxel;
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
  const risers = Math.round((foundationTop - dockTop) / halfVoxel);
  while (route.length <= risers) {
    x += forwardX * halfVoxel;
    z += forwardZ * halfVoxel;
    route.push({ x, z });
  }
  const treads = stairTreads(route, foundationTop, risers);
  const stairs = new Set(route.map(p => cellKey(p.x, p.z)));
  function onStairs(x: number, z: number) {
    return stairs.has(cellKey(x, z));
  }
  function nearSteps(x: number, z: number, margin: number) {
    return route.some(p => Math.abs(x - p.x) <= margin && Math.abs(z - p.z) <= margin);
  }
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
  const { box, terrainLayer, buildMesh } = batch;
  // Island terrain stands on half-voxel columns over a shallow floor.
  const columns = groundColumns(batch, -halfVoxel, halfVoxel);
  const seabed = terrainLayer();
  // Turf or boards laid over sand.
  const overSand = terrainLayer();
  // Shallows clear enough to see the bed show it as stepped voxels. Deeper
  // water hides a smooth floor beneath.
  const shelfDepth = 3.5;
  const wetSand = new THREE.Color(palette.sand);
  const silt = new THREE.Color(palette.silt);
  const bedColor = new THREE.Color();
  // Silt gathers in irregular patches across the bed.
  function patches(x: number, z: number) {
    return relief(3 * x - 53, 3 * z + 37);
  }
  function bedDepth(x: number, z: number, y: number) {
    return THREE.MathUtils.clamp(-y / 7 + patches(x, z) * 0.25, 0, 1);
  }
  // The smooth deep floor grades between the shallow and deep colours.
  function floorTint(x: number, z: number, y: number) {
    return bedColor.copy(wetSand).lerp(silt, bedDepth(x, z, y));
  }
  const planter = treePlanter(box, designs, seed);
  function atSea(x: number, z: number) {
    return naturalHeight(x, z) < 0;
  }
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
      const top = p.approach.length ? height(p.x, p.z) + halfVoxel : treads[i].y;
      for (const [dx, dz] of cardinal) {
        const x = p.x + dx * halfVoxel,
          z = p.z + dz * halfVoxel,
          key = cellKey(x, z);
        const h = height(x, z);
        if (
          surveyed.has(key) ||
          h < 0 ||
          Math.abs(h + halfVoxel - top) > halfVoxel ||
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
  // The cells of the island around a dry point.
  function islandAround(x: number, z: number) {
    const land = [{ x, z }];
    const found = new Set([cellKey(x, z)]);
    for (const p of land)
      for (const [dx, dz] of cardinal) {
        const next = { x: p.x + dx * halfVoxel, z: p.z + dz * halfVoxel },
          key = cellKey(next.x, next.z);
        if (found.has(key) || atSea(next.x, next.z)) continue;
        found.add(key);
        land.push(next);
      }
    return found;
  }
  const extraChimneys: THREE.Vector3[] = [];
  const lanes = new Set<string>();
  function buildSite(halfX: number, halfZ: number, spread: number, cost: (x: number, z: number, h: number) => number) {
    const site = findSite(-36 * density, 36 * density, -26 * density, 26 * density, halfVoxel, (x, z) => {
      const h = naturalHeight(x, z);
      if (h < halfVoxel || Math.hypot(x - centreX, z - centreZ) < 7 || nearSteps(x, z, 4)) return Infinity;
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
      for (let dx = -halfX; dx <= halfX; dx += halfVoxel)
        for (let dz = -halfZ; dz <= halfZ; dz += halfVoxel) if (lanes.has(cellKey(x + dx, z + dz))) return Infinity;
      return (high - h) * 4 + (h - low) * 2 + cost(x, z, h);
    });
    if (site) pads.push({ ...site, halfX, halfZ, h: naturalHeight(site.x, site.z) });
    return site && { ...site, floor: naturalHeight(site.x, site.z) + halfVoxel };
  }
  if (dealt?.feature === "lighthouse") {
    // On a tip of the bay toward the camera, well away from the cottage.
    const tower = buildSite(1.5, 1.5, 0, (x, z) => -0.25 * Math.hypot(x - centreX, z - centreZ) - 0.4 * z);
    if (tower) lighthouse(at(box, tower.x, tower.floor, tower.z), at(glow.box, tower.x, tower.floor, tower.z));
  } else if (dealt?.feature === "hamlet") {
    // Neighbours along the shore of the bay, facing the camera, each within
    // a walk of the landing. One is a larger house. A small island holds only
    // one house, so there the neighbours are small houses on islets of their own.
    const home = islandAround(cottageX, cottageZ);
    const small = home.size * halfVoxel * halfVoxel < hamletArea * density * density;
    const taken = small ? [home] : [];
    // How far wooded land between a site and the opening camera rises above the
    // line of sight to it.
    const toward = towardCamera(facadeAngle);
    function hidden(x: number, z: number, h: number) {
      let most = 0;
      for (let k = 4; k < 50 * density; k++) {
        const [px, pz] = [x + k * toward.x, z + k * toward.z].map(v => Math.round(v / halfVoxel) * halfVoxel);
        if (!atSea(px, pz)) most = Math.max(most, naturalHeight(px, pz) + 3 - (h + 1 + 0.23 * k));
      }
      return most;
    }
    // Cliffs can cut a landing off, and then the houses stand along the shore
    // without a way between them.
    let cutOff = small;
    const neighbours = smallHouses.filter(d => d !== cottageDesign);
    for (const design of small ? neighbours : [1 + 3 * (seed % 2), ...neighbours]) {
      const reached = new Set(walks(140).map(p => cellKey(p.x, p.z)));
      const doorX = Math.round(cottageDoor(design) / halfVoxel) * halfVoxel;
      function cost(x: number, z: number, h: number) {
        if (taken.some(island => island.has(cellKey(x, z)))) return Infinity;
        const front = naturalHeight(x + doorX, z + 2);
        if ((!cutOff && !reached.has(cellKey(x + doorX, z + 2))) || Math.abs(front - h) > halfVoxel) return Infinity;
        return (
          Math.abs(h - halfVoxel) * 2 +
          Math.hypot(x / shape.scale - cove.x, z / shape.scale - cove.z) * 0.8 +
          Math.hypot(x - centreX, z - centreZ) * 0.2 +
          (small ? 10 * hidden(x, z, h) : 0)
        );
      }
      let house = buildSite(2, 1.5, 7, cost);
      if (!house && !extraChimneys.length) {
        cutOff = true;
        house = buildSite(2, 1.5, 7, cost);
      }
      if (!house) continue;
      if (small) taken.push(islandAround(house.x, house.z));
      const top = buildCottage(facing(box, house.x, house.floor, house.z, 0, 1), design);
      extraChimneys.push(top.add(new THREE.Vector3(house.x, house.floor, house.z)));
      // A path joins the door to the landing.
      const way = walks(200).find(p => p.x === house.x + doorX && p.z === house.z + 2);
      for (const p of way?.approach ?? []) lanes.add(cellKey(p.x, p.z));
    }
  }
  function built(x: number, z: number) {
    return pads.some(
      // Palms leave the front of each house open to the view.
      pad => Math.abs(x - pad.x) <= pad.halfX + 1.5 && z >= pad.z - pad.halfZ - 1.5 && z <= pad.z + pad.halfZ + 6,
    );
  }

  // The selected approach to a loft site becomes the path to its door.
  const approaches = walks(density >= 1.5 ? 28 : 0);
  const yards = placeOutbuildings(
    box,
    // An island has little level ground, so its store waits for a denser landscape.
    outbuildingsFor(density, ["nets", "store"], [1.5, 3]),
    approaches,
    halfVoxel,
    (x, z) => height(x, z) + halfVoxel,
    (x, z) => Math.hypot(x - centreX, z - centreZ) > 2.5 && !onStairs(x, z) && !built(x, z),
  );
  function snap(v: number) {
    return Math.round(v * 2) / 2;
  }
  function rocky(x: number, z: number) {
    return weathered.rocky(x / halfVoxel, z / halfVoxel, (i, j) => height(i * halfVoxel, j * halfVoxel) / halfVoxel);
  }
  const landX = Math.ceil(42 * density),
    landZ = Math.ceil(28 * density);
  // Survey the shallow shelf across the depth map so its steps
  // follow the coast all the way into deep water.
  const bedX = model ? landX : depthExtent / 2;
  const bedZ = model ? landZ : depthExtent / 2;
  for (let z = -bedZ; z <= bedZ; z += halfVoxel) {
    for (let x = -bedX; x <= bedX; x += halfVoxel) {
      const h = height(x, z);
      if (h < 0) {
        const inside =
          !model ||
          (Math.abs(x) + halfVoxel / 2 <= bounds.width / 2 && Math.abs(z) + halfVoxel / 2 <= bounds.depth / 2);
        if (h >= -shelfDepth && inside)
          seabed(x, h - 0.75, z, halfVoxel, 1.5, halfVoxel, seabedShade(bedDepth(x, z, h)));
        continue;
      }
      if (Math.abs(x) > landX || Math.abs(z) > landZ) continue;
      // The landing and stairs replace entire columns in the bank. Their
      // supports fill those columns down to the same base as the terrain.
      if (onStairs(x, z)) continue;
      const top = h + halfVoxel;
      // Rock rises to a surface course of grass or snow; beaches are sand
      // all the way down.
      const lane = lanes.has(cellKey(x, z));
      const path = lane || yards.onPath(x, z);
      const turfOnSand = h >= 1 && shape.sandy?.(x, z);
      if (turfOnSand) {
        const cover = path ? palette.tan : grassShade(h / 8 + 0.25 * relief(x - 29, z + 47));
        columns.solid(x, z, top - halfVoxel, palette.sand);
        overSand(x, top - halfVoxel / 2, z, halfVoxel, halfVoxel, halfVoxel, cover, 0, path ? "path" : undefined);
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
      const site = findSite(x - 3, x + 3, z - 3, z + 3, halfVoxel, (px, pz) =>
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
          side => naturalHeight(end.x + dx * halfVoxel * i + dz * side, end.z + dz * halfVoxel * i - dx * side) < 0,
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
    const y = natural >= -shelfDepth - halfVoxel ? natural - 1.5 : THREE.MathUtils.clamp(natural, -oceanDepth, -0.14);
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
    // Each stone measures up to three quarters of a voxel, on the quarter-voxel
    // grid.
    const size = Math.max(1, Math.round((0.22 + random() * 0.52) / quarterVoxel));
    const [w, h, d] = [size, Math.max(1, Math.round(size * 0.7)), Math.max(1, Math.round(size * 0.8))];
    function snap(v: number, n: number) {
      return (Math.round(v / quarterVoxel - n / 2) + n / 2) * quarterVoxel;
    }
    box(snap(x, w), snap(y, h), snap(z, d), w * quarterVoxel, h * quarterVoxel, d * quarterVoxel, palette.stone);
  }
  const landing = { x: end.x + pierX, z: end.z + pierZ };
  const home = { x: centreX, z: centreZ };
  function awayFromHome(x: number, z: number, distance: number) {
    return Math.hypot(x - home.x, z - home.z) > distance;
  }
  function inFrame(x: number, z: number, margin: number) {
    return Math.abs(x) + margin < bounds.width / 2 && Math.abs(z) + margin < bounds.depth / 2;
  }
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
      if (Math.abs(x) >= bounds.width / 2 || Math.abs(z) >= bounds.depth / 2 || onStairs(snap(x), snap(z))) return 0;
      return -naturalHeight(snap(x), snap(z));
    },
    wildlife,
    4,
    { avoid: [landing, home] },
  );
  // Boats and gulls in flight draw from their own stream so they leave
  // the landscape and the other wildlife in place.
  const harbour = harbourRandom(seed);
  function sounding(x: number, z: number) {
    return model && !inFrame(x, z, 1) ? 0 : -naturalHeight(snap(x), snap(z));
  }
  const moored = mooredBoat(box, landing, [pierX, pierZ], sounding, seed);
  const halfWidth = bounds.width / 2 - 2,
    halfDepth = bounds.depth / 2 - 2;
  const frame = { left: -halfWidth, right: halfWidth, back: -halfDepth, front: halfDepth };
  // The dinghy sails clear of the cottage and landing, heading out to sea.
  const fleet: { x: number; z: number; radius: number }[] = [];
  function sail() {
    return dinghyOffshore(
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
  }
  for (let i = 0; i < (dealt?.feature === "regatta" ? 5 : 1); i++) {
    const boat = sail();
    if (boat) fleet.push({ ...boat, radius: 5 });
  }
  // Gulls in flight keep over the mainland rather than a narrow spit or
  // sand bar, prefer the far side from the cottage, and leave the floating
  // flock to itself.
  function land(x: number, z: number) {
    return naturalHeight(snap(x), snap(z)) >= 1;
  }
  function mainland(x: number, z: number) {
    let around = 0;
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * Math.PI * 2;
      if (land(x + 4 * density * Math.cos(angle), z + 4 * density * Math.sin(angle))) around++;
    }
    return around >= 7;
  }
  gullsInFlight(
    box,
    frame,
    (x, z) => naturalHeight(snap(x), snap(z)),
    (x, z) => {
      if (!awayFromHome(x, z, 10 * density) || Math.hypot(x - raft.x, z - raft.z) < 16 * density) return 0;
      if (!land(x, z)) return 0;
      if (!mainland(x, z)) return 0;
      const distance = Math.min(1, Math.hypot(x - home.x, z - home.z) / (40 * density));
      return (0.3 + facingCamera(x, z)) * distance * distance;
    },
    harbour,
    2,
  );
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
