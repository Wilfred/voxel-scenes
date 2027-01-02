import * as THREE from "three";
import { dinghyOffshore, mooredBoat } from "./boats";
import { besideAny, cardinal, cellKey, type Cell, plot } from "./cells";
import { buildCottage, cottageDoor } from "./cottage";
import { designsFor } from "./designs";
import { cameraSide, towardCamera } from "./framing";
import { gullsInFlight, waterfowl } from "./waterbirds";
import { islandShape, type IslandKind } from "./islands";
import type { GenerateOptions, Generated } from "./landscape";
import { grassShade, palette, seabedShade } from "./palette";
import { harbourRandom, seededRandom, wildlifeRandom } from "./random";
import { findSite, reservoir } from "./sites";
import { weatheredLand } from "./erosion";
import { cachedLattice, groundColumns, terrainField } from "./terrain";
import { pier, shoreStairs, stairTreads } from "./trail-details";
import { seawardLean, treePlanter, type Species } from "./trees";
import { halfVoxel, voxel } from "./scale";
import { lighthouse } from "./lighthouse";
import { at, facing, glowBatch, voxelBatch } from "./voxels";
import { cardsFor } from "./variety";
import { depthTexture } from "./water";

// The ground an island needs, in square voxels, to hold more than one house.
const hamletArea = 4375;

// The stone bothy, net mender's house and crofter's cottage.
const smallHouses = [0, 2, 3];

export function buildIsland(
  { seed, model, designs = designsFor(seed), cards }: GenerateOptions,
  kind: IslandKind,
): Generated {
  const bounds = { x: 0, z: 0, width: 190, depth: 140 };
  const depthExtent = 320;
  const oceanDepth = 14;
  // Cover the far corners of the vista frustum even at the widest zoom.
  const seaExtent = 8000;
  const random = seededRandom(seed);
  const relief = terrainField(seed);

  const wildlife = wildlifeRandom(seed);
  const dealt = cards ?? cardsFor(kind === "tropical" ? "island" : kind, seed);
  // A house on its own is a small one, as a two-storey house or a farmhouse
  // looks lost on a small island. Larger houses have neighbours.
  const cottageDesign = dealt ? smallHouses[designs.cottage % smallHouses.length] : designs.cottage;
  const shape = islandShape(kind, random, relief, dealt);
  // Let offshore shallows grade into the deep floor before the depth map ends.
  function outlineHeight(worldX: number, worldZ: number) {
    const height = shape.height(worldX, worldZ);
    const radius = Math.hypot(worldX, worldZ) / shape.scale;
    if (model || radius <= 44) return height;
    return Math.min(height, Math.floor(-oceanDepth * THREE.MathUtils.smoothstep(radius, 44, 62)));
  }
  // An island is small, so it weathers block by block rather than by plots.
  const weathered = weatheredLand(seed, 108, outlineHeight, (x, z) => outlineHeight(x, z) < 0, voxel);
  // Heights are sampled many times on the one-voxel lattice while the island
  // is laid out, so remember each lattice point across the depth map.
  const naturalHeight = cachedLattice((x, z) => Math.floor(weathered.height(x, z)), depthExtent / 2 + 8, voxel);

  // Survey water cells touching dry land. Ranking the nearest one for each
  // shelf lets the house face a short, visible route into the sheltered cove.
  const shoreline: Cell[] = [];
  for (let z = -76; z <= 75; z += voxel) {
    for (let x = -100; x <= 100; x += voxel) {
      if (naturalHeight(x, z) >= 0) continue;
      if (besideAny(x, z, (nx, nz) => naturalHeight(nx, nz) >= 0, voxel)) shoreline.push({ x, z });
    }
  }
  // A landing needs a channel to the open sea, deep enough for a boat, so
  // flood inward from the edge of the survey through water two voxels deep.
  const surveyX = 100,
    surveyZ = 76;
  function navigable(x: number, z: number) {
    return Math.abs(x) <= surveyX && Math.abs(z) <= surveyZ && naturalHeight(x, z) <= -2 * voxel;
  }
  const seaward = new Set<string>();
  const flood: Cell[] = [];
  for (let x = -surveyX; x <= surveyX; x += voxel) for (const z of [-surveyZ, surveyZ]) flood.push({ x, z });
  for (let z = -surveyZ; z <= surveyZ; z += voxel) for (const x of [-surveyX, surveyX]) flood.push({ x, z });
  while (flood.length) {
    const { x, z } = flood.pop()!;
    const key = cellKey(x, z);
    if (seaward.has(key) || !navigable(x, z)) continue;
    seaward.add(key);
    for (const [dx, dz] of cardinal) flood.push({ x: x + dx * voxel, z: z + dz * voxel });
  }
  // The landing's pier reaches a couple of voxels out to the channel.
  const reach = 4;
  const landings = shoreline.filter(cell => {
    for (let dz = -reach; dz <= reach; dz += voxel)
      for (let dx = -reach; dx <= reach; dx += voxel) if (seaward.has(cellKey(cell.x + dx, cell.z + dz))) return true;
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
    let x = houseX + forwardX * 3,
      z = houseZ + forwardZ * 3;
    const route = [{ x, z }];
    while (x !== shore.x || z !== shore.z) {
      if (Math.abs(shore.x - x) > Math.abs(shore.z - z)) x += Math.sign(shore.x - x) * voxel;
      else z += Math.sign(shore.z - z) * voxel;
      route.push({ x, z });
    }
    return route;
  }
  const { search, cove } = shape;
  // `away` is the cost of facing other than toward the camera.
  function cottageSite(area: typeof search, lowest: number, away = shape.facesFront ? Infinity : 60) {
    return findSite(
      Math.round(area.left),
      Math.round(area.right),
      Math.round(area.back),
      Math.round(area.front),
      voxel,
      (x, z) => {
        const h = naturalHeight(x, z);
        if (h < lowest) return Infinity;
        const shore = nearestWater(x, z);
        const dx = shore.x - x,
          dz = shore.z - z;
        const corners = [-2, 2].flatMap(ox => [-1, 1].map(oz => naturalHeight(x + ox, z + oz)));
        const shelf = Math.max(...corners) - Math.min(...corners);
        const bayDistance = Math.hypot(shore.x / shape.scale - cove.x, shore.z / shape.scale - cove.z);
        // The camera stands off the facade. Facing +z puts the midday sun to
        // the front and left of the view, as in the other scenes; facing -x
        // puts it behind the camera. The other ways look into the sun.
        const facing = Math.abs(dx) > Math.abs(dz) ? (dx < 0 && !shape.facesFront ? 8 : away) : dz < 0 ? away : 0;
        // Keep the stairs on land until they reach the landing.
        const wet = stairRoute(x, z, shore).filter(p => naturalHeight(p.x, p.z) < 0).length - 1;
        return (
          shelf +
          Math.abs(h - 5) +
          bayDistance * 0.7 +
          facing +
          wet * 20 +
          shape.siteBias(x, z) +
          Math.hypot(dx, dz) * 0.25
        );
      },
    );
  }
  // A low island may offer no high terrace, or none on its headland.
  const anywhere = { left: -85, right: 85, back: -60, front: 60 };
  const cottage =
    cottageSite(search, 4) ??
    cottageSite(anywhere, 4) ??
    cottageSite(anywhere, voxel) ??
    cottageSite(anywhere, voxel, 60)!;
  const { x: cottageX, z: cottageZ } = cottage;
  const terrace = naturalHeight(cottageX, cottageZ);
  const foundationTop = terrace + voxel;
  const dockTop = voxel;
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
  const risers = Math.round(foundationTop - dockTop);
  while (route.length <= risers) {
    x += forwardX * voxel;
    z += forwardZ * voxel;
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
    if (Math.abs(across) <= 3.5 && Math.abs(along) <= 2.5) return terrace;
    return naturalHeight(x, z);
  }

  const batch = voxelBatch();
  const { box, terrainLayer, buildMesh } = batch;
  // Island terrain stands on one-voxel columns over a shallow floor.
  const columns = groundColumns(batch, -voxel);
  const seabed = terrainLayer();
  // Turf or boards laid over sand.
  const overSand = terrainLayer();
  // Shallows clear enough to see the bed show it as stepped voxels. Deeper
  // water hides a smooth floor beneath.
  const shelfDepth = 7;
  const wetSand = new THREE.Color(palette.sand);
  const silt = new THREE.Color(palette.silt);
  const bedColor = new THREE.Color();
  // Silt gathers in irregular patches across the bed.
  function patches(x: number, z: number) {
    return relief(3 * x - 106, 3 * z + 74);
  }
  function bedDepth(x: number, z: number, y: number) {
    return THREE.MathUtils.clamp(-y / 14 + patches(x, z) * 0.25, 0, 1);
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
    for (let i = 0; i < approaches.length; i++) {
      const p = approaches[i];
      if (p.approach.length >= limit) continue;
      const top = p.approach.length ? height(p.x, p.z) + voxel : treads[i].y;
      for (const [dx, dz] of cardinal) {
        const x = p.x + dx * voxel,
          z = p.z + dz * voxel,
          key = cellKey(x, z);
        const h = height(x, z);
        if (
          surveyed.has(key) ||
          h < 0 ||
          Math.abs(h + voxel - top) > voxel ||
          pads.some(pad => Math.abs(x - pad.x) <= pad.halfX && Math.abs(z - pad.z) <= pad.halfZ) ||
          (Math.abs((x - centreX) * sideX + (z - centreZ) * sideZ) < 4 &&
            Math.abs((x - centreX) * forwardX + (z - centreZ) * forwardZ) < 3)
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
        const next = { x: p.x + dx * voxel, z: p.z + dz * voxel },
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
    const site = findSite(-90, 90, -65, 65, voxel, (x, z) => {
      const h = naturalHeight(x, z);
      if (h < voxel || Math.hypot(x - centreX, z - centreZ) < 14 || nearSteps(x, z, 8)) return Infinity;
      if (pads.some(pad => Math.hypot(x - pad.x, z - pad.z) < spread)) return Infinity;
      let low = h,
        high = h;
      for (const dx of [-halfX, 0, halfX])
        for (const dz of [-halfZ, 0, halfZ]) {
          const corner = naturalHeight(x + dx, z + dz);
          low = Math.min(low, corner);
          high = Math.max(high, corner);
        }
      if (low < 0 || high - low > 3) return Infinity;
      for (let dx = -halfX; dx <= halfX; dx += voxel)
        for (let dz = -halfZ; dz <= halfZ; dz += voxel) if (lanes.has(cellKey(x + dx, z + dz))) return Infinity;
      return (high - h) * 4 + (h - low) * 2 + cost(x, z, h);
    });
    if (site) pads.push({ ...site, halfX, halfZ, h: naturalHeight(site.x, site.z) });
    return site && { ...site, floor: naturalHeight(site.x, site.z) + voxel };
  }
  if (dealt?.feature === "lighthouse") {
    // On a tip of the bay toward the camera, well away from the cottage.
    const tower = buildSite(3, 3, 0, (x, z) => -0.25 * Math.hypot(x - centreX, z - centreZ) - 0.4 * z);
    if (tower) lighthouse(at(box, tower.x, tower.floor, tower.z), at(glow.box, tower.x, tower.floor, tower.z));
  } else if (dealt?.feature === "hamlet") {
    // Neighbours along the shore of the bay, facing the camera, each within
    // a walk of the landing. One is a larger house. A small island holds only
    // one house, so there the neighbours are small houses on islets of their own.
    const home = islandAround(cottageX, cottageZ);
    const small = home.size < hamletArea;
    const taken = small ? [home] : [];
    // How far wooded land between a site and the opening camera rises above the
    // line of sight to it.
    const toward = towardCamera(facadeAngle);
    function hidden(x: number, z: number, h: number) {
      let most = 0;
      for (let k = 8; k < 125; k += plot) {
        const [px, pz] = [x + k * toward.x, z + k * toward.z].map(Math.round);
        if (!atSea(px, pz)) most = Math.max(most, naturalHeight(px, pz) + 6 - (h + 2 + 0.23 * k));
      }
      return most;
    }
    // Cliffs can cut a landing off, and then the houses stand along the shore
    // without a way between them.
    let cutOff = small;
    const neighbours = smallHouses.filter(d => d !== cottageDesign);
    for (const design of small ? neighbours : [1 + 3 * (seed % 2), ...neighbours]) {
      const reached = new Set(walks(140).map(p => cellKey(p.x, p.z)));
      const doorX = Math.round(cottageDoor(design));
      function cost(x: number, z: number, h: number) {
        if (taken.some(island => island.has(cellKey(x, z)))) return Infinity;
        const front = naturalHeight(x + doorX, z + 4);
        if ((!cutOff && !reached.has(cellKey(x + doorX, z + 4))) || Math.abs(front - h) > voxel) return Infinity;
        return (
          Math.abs(h - voxel) * 2 +
          Math.hypot(x / shape.scale - cove.x, z / shape.scale - cove.z) * 0.8 +
          Math.hypot(x - centreX, z - centreZ) * 0.2 +
          (small ? 10 * hidden(x, z, h) : 0)
        );
      }
      let house = buildSite(4, 3, 14, cost);
      if (!house && !extraChimneys.length) {
        cutOff = true;
        house = buildSite(4, 3, 14, cost);
      }
      if (!house) continue;
      if (small) taken.push(islandAround(house.x, house.z));
      const top = buildCottage(facing(box, house.x, house.floor, house.z, 0, 1), design);
      extraChimneys.push(top.add(new THREE.Vector3(house.x, house.floor, house.z)));
      // A path joins the door to the landing.
      const way = walks(200).find(p => p.x === house.x + doorX && p.z === house.z + 4);
      for (const p of way?.approach ?? []) lanes.add(cellKey(p.x, p.z));
    }
  }
  function built(x: number, z: number) {
    return pads.some(
      // Palms leave the front of each house open to the view.
      pad => Math.abs(x - pad.x) <= pad.halfX + 3 && z >= pad.z - pad.halfZ - 3 && z <= pad.z + pad.halfZ + 12,
    );
  }

  function snap(v: number) {
    return Math.round(v);
  }
  function rocky(x: number, z: number) {
    return weathered.rocky(x, z, height);
  }
  const landX = 106,
    landZ = 70;
  // Survey the shallow shelf across the depth map so its steps
  // follow the coast all the way into deep water.
  const bedX = model ? landX : depthExtent / 2;
  const bedZ = model ? landZ : depthExtent / 2;
  for (let z = -bedZ; z <= bedZ; z += voxel) {
    for (let x = -bedX; x <= bedX; x += voxel) {
      const h = height(x, z);
      if (h < 0) {
        const inside =
          !model || (Math.abs(x) + voxel / 2 <= bounds.width / 2 && Math.abs(z) + voxel / 2 <= bounds.depth / 2);
        if (h >= -shelfDepth && inside) seabed(x, h - 1.5, z, voxel, 3, voxel, seabedShade(bedDepth(x, z, h)));
        continue;
      }
      if (Math.abs(x) > landX || Math.abs(z) > landZ) continue;
      // The landing and stairs replace entire columns in the bank. Their
      // supports fill those columns down to the same base as the terrain.
      if (onStairs(x, z)) continue;
      const top = h + voxel;
      // Rock rises to a surface course of grass or snow; beaches are sand
      // all the way down.
      const lane = lanes.has(cellKey(x, z));
      const turfOnSand = h >= 2 && shape.sandy?.(x, z);
      if (turfOnSand) {
        const cover = lane ? palette.tan : grassShade(h / 16 + 0.25 * relief(x - 58, z + 94));
        columns.solid(x, z, top - voxel, palette.sand);
        overSand(x, top - voxel / 2, z, voxel, voxel, voxel, cover, 0, lane ? "path" : undefined);
      } else if (h >= 2) {
        columns.layered(
          x,
          z,
          top,
          lane ? palette.tan : rocky(x, z) ? palette.stone : grassShade(h / 16 + 0.25 * relief(x - 58, z + 94)),
          h,
        );
      } else {
        // Feet leave no path on a beach.
        columns.solid(x, z, top, palette.sand);
        if (!(shape.beachTrees && h > 0)) continue;
      }
      const density = shape.density(x, z, h);
      if (built(x, z) || lane) continue;
      if (Math.hypot(x - centreX, z - centreZ) < 7 || random() > density) continue;
      const { species, design } = shape.tree(x, z, h, Math.hypot(x - centreX, z - centreZ));
      // Leave a verge on the shore stairs without shifting the random
      // sequence for the rest of the woodland.
      const young = random() < 0.25;
      if (!nearSteps(x, z, species === "palm" ? 4 : 2)) {
        plantTree(x, top, z, species, young, design);
        continue;
      }
      // Keep beach palms framing the stairs by moving them along the
      // same contour, only where the crown and trunk have room.
      if (species !== "palm") continue;
      const site = findSite(x - 6, x + 6, z - 6, z + 6, voxel, (px, pz) =>
        Math.abs(px) <= landX &&
        Math.abs(pz) <= landZ &&
        height(px, pz) === h &&
        !nearSteps(px, pz, 4) &&
        Math.hypot(px - centreX, pz - centreZ) >= 7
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
        [-0.75, 0.75].every(
          side => naturalHeight(end.x + dx * voxel * i + dz * side, end.z + dz * voxel * i - dx * side) < 0,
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
    const y = natural >= -shelfDepth - voxel ? natural - 3 : THREE.MathUtils.clamp(natural, -oceanDepth, -0.28);
    // The floor and water sample the same world-space footprint.
    const col = i % resolution;
    const row = Math.floor(i / resolution);
    const sampleX = (col / (resolution - 1) - 0.5) * depthExtent;
    const sampleZ = (row / (resolution - 1) - 0.5) * depthExtent;
    samples[i] = Math.round(255 * THREE.MathUtils.clamp(-naturalHeight(sampleX, sampleZ) / 12, 0.14 / 6, 1));
    // The outer ring is deep ocean and continues beneath the full sea surface.
    const outerX = !model && (col === 0 || col === resolution - 1);
    const outerZ = !model && (row === 0 || row === resolution - 1);
    positions.setXYZ(
      i,
      outerX ? (Math.sign(x) * seaExtent) / 2 : x,
      outerX || outerZ ? -oceanDepth : y,
      outerZ ? (Math.sign(z) * seaExtent) / 2 : z,
    );
    (outerX || outerZ ? silt : floorTint(x, z, Math.min(natural, -0.28))).toArray(colors, i * 3);
  }
  floorGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  floorGeometry.computeVertexNormals();
  const floor = new THREE.Mesh(floorGeometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  floor.receiveShadow = true;

  // Submerged stones give the transparent shallows visible depth cues.
  for (let i = 0; i < 550; i++) {
    const x = (random() * 88 - 44) * shape.scale;
    const z = (random() * 64 - 32) * shape.scale;
    const y = naturalHeight(x, z);
    if (y > -1 || y < -5) continue;
    if (model && (Math.abs(x) + 1 >= bounds.width / 2 || Math.abs(z) + 1 >= bounds.depth / 2)) continue;
    // Each stone measures up to one and a half voxels, on the half-voxel
    // grid.
    const size = Math.max(1, Math.round((0.44 + random() * 1.04) / halfVoxel));
    const [w, h, d] = [size, Math.max(1, Math.round(size * 0.7)), Math.max(1, Math.round(size * 0.8))];
    function snap(v: number, n: number) {
      return (Math.round(v / halfVoxel - n / 2) + n / 2) * halfVoxel;
    }
    box(snap(x, w), snap(y, h), snap(z, d), w * halfVoxel, h * halfVoxel, d * halfVoxel, palette.stone);
  }
  const landing = { x: end.x + 2 * pierX, z: end.z + 2 * pierZ };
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
      inFrame(cell.x, cell.z, 6) && awayFromHome(cell.x, cell.z, 40) ? facingCamera(cell.x, cell.z) : 0,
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
    8,
    { avoid: [landing, home] },
  );
  // Boats and gulls in flight draw from their own stream so they leave
  // the landscape and the other wildlife in place.
  const harbour = harbourRandom(seed);
  function sounding(x: number, z: number) {
    return model && !inFrame(x, z, 2) ? 0 : -naturalHeight(snap(x), snap(z));
  }
  const moored = mooredBoat(box, landing, [pierX, pierZ], sounding, seed);
  const halfWidth = bounds.width / 2 - 4,
    halfDepth = bounds.depth / 2 - 4;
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
        { ...home, radius: fleet.length ? 30 : 70 },
        { ...landing, radius: 25 },
        { ...raft, radius: 8 },
        ...(moored ? [{ ...moored, radius: 8 }] : []),
        ...fleet,
      ],
      (x, z) => [x / Math.hypot(x, z), z / Math.hypot(x, z)],
      // Further from the cottage spreads the scene's interest.
      (x, z) =>
        (shape.sailing?.(x, z) ?? 1) * facingCamera(x, z) * Math.min(2, Math.hypot(x - home.x, z - home.z) / 50),
      15,
      seed,
      fleet.length,
    );
  }
  for (let i = 0; i < (dealt?.feature === "regatta" ? 5 : 1); i++) {
    const boat = sail();
    if (boat) fleet.push({ ...boat, radius: 10 });
  }
  // Gulls in flight keep over the mainland rather than a narrow spit or
  // sand bar, prefer the far side from the cottage, and leave the floating
  // flock to itself.
  function land(x: number, z: number) {
    return naturalHeight(snap(x), snap(z)) >= 2;
  }
  function mainland(x: number, z: number) {
    let around = 0;
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * Math.PI * 2;
      if (land(x + 10 * Math.cos(angle), z + 10 * Math.sin(angle))) around++;
    }
    return around >= 7;
  }
  gullsInFlight(
    box,
    frame,
    (x, z) => naturalHeight(snap(x), snap(z)),
    (x, z) => {
      if (!awayFromHome(x, z, 25) || Math.hypot(x - raft.x, z - raft.z) < 40) return 0;
      if (!land(x, z)) return 0;
      if (!mainland(x, z)) return 0;
      const distance = Math.min(1, Math.hypot(x - home.x, z - home.z) / 100);
      return (0.3 + facingCamera(x, z)) * distance * distance;
    },
    harbour,
    2,
  );
  const depth = { texture: depthTexture(samples, resolution), extent: depthExtent };

  if (model) {
    // Enclose the bounded seabed and water on the four exposed cut faces.
    const { width, depth } = bounds;
    box(0, -15, 0, width, 2, depth, palette.soil);
    for (const side of [-1, 1]) {
      box(side * (width / 2 - 0.02), -7, 0, 0.04, 14, depth, palette.water.river);
      box(0, -7, side * (depth / 2 - 0.02), width, 14, 0.04, palette.water.river);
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
