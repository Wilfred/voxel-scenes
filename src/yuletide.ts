import * as THREE from "three";
import { snowOnRoofs } from "./building";
import { christmasTree, snowman } from "./christmas";
import { placeCottage } from "./cottage";
import { designNames, designsFor } from "./designs";
import { cellKey } from "./cells";
import type { GenerateOptions, Generated } from "./landscape";
import { clearings } from "./clearings";
import { outbuildingsFor, placeOutbuildings } from "./outbuildings";
import { palette } from "./palette";
import { cellNoise, seededRandom, wildlifeRandom } from "./random";
import { findSite, footprintRange, terraceCost, weightedSite } from "./sites";
import { cachedLattice, eachCell, landColumns, nearestCell, sceneExtent, terrainField } from "./terrain";
import { gableFirewood } from "./trail-details";
import { terrainTrail } from "./trails";
import { coverShare, standDensity, treePlanter } from "./trees";
import { flyingSleigh, reindeer, villageYard } from "./village";
import { at, glowBatch, voxelBatch } from "./voxels";
import { riverDepthMap } from "./water";

// A hamlet in a snowbound dell at Christmas: deep snow over the fields,
// the roofs and the firs, three houses round a ringed green with a
// decorated tree at its centre, a snowman by a door, a frozen pond, and a
// reindeer grazing at the edge of the woods, with Santa's sleigh flying over.
export function buildYuletide({ seed, model, density, designs = designsFor(seed) }: GenerateOptions): Generated {
  const random = seededRandom(seed);
  const relief = terrainField(seed);
  const wildlife = wildlifeRandom(seed);
  const extent = sceneExtent(density, model, 108, [30, 20]);
  const { radius, radiusX, radiusZ, bounds } = extent;

  // The pond lies in front of the cottage, toward the camera.
  const pond = { x: 3 + random() * 4, z: 4 + random() * 2, rx: 6 + random() * 2, rz: 3.5 + random() };
  const phase = random() * Math.PI * 2;
  const pondEdge = (x: number, z: number) => {
    const angle = Math.atan2((z - pond.z) / pond.rz, (x - pond.x) / pond.rx);
    const edge = 1 + 0.12 * Math.sin(3 * angle + phase) + 0.08 * Math.cos(5 * angle - phase);
    return Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) - edge;
  };
  const frozen = (x: number, z: number) => pondEdge(x, z) < 0;
  // Rocky crags break out of the hillsides: knolls and ridges standing a few
  // layers proud of the slope, with sheer stone faces.
  const crag = (x: number, z: number) => {
    // Thin, broken ridges of rock, kept off the slopes facing the camera so
    // the crags stand behind the dell.
    const ridge = 1 - Math.abs(relief(2.2 * x - 53, 2.2 * z + 89));
    const broken = relief(5 * x + 17, 5 * z - 23);
    const height = ridge > 0.92 && broken > -0.1 ? 1 + 20 * (ridge - 0.92) : 0;
    return height * THREE.MathUtils.smoothstep(-z, -10, 6);
  };
  // A level dell, with snowy hills rising higher behind the cottage than in
  // front of it.
  const natural = cachedLattice((x, z) => {
    if (frozen(x, z)) return 0.5;
    const d = Math.hypot(x / 1.4, z + 4);
    const behind = 0.7 + 0.6 * THREE.MathUtils.smoothstep(-z, -12, 12);
    const rise = THREE.MathUtils.smoothstep(d, 6, 22);
    const hills = (6 + 9 * relief(x, z)) * behind * rise;
    // Low drifts and hummocks roll across the dell itself.
    const drifts = 1.5 * Math.max(0, relief(1.7 * x + 31, 1.7 * z - 17)) * THREE.MathUtils.smoothstep(d, 4, 10);
    return 1 + Math.round(2 * Math.max(0, hills + drifts + crag(x, z) * rise)) / 2;
  }, radius + 2);

  const batch = voxelBatch();
  const { buildMesh } = batch;
  const land = landColumns(batch, { model, bounds });
  const box = snowOnRoofs(batch.box);
  const glow = glowBatch();
  const plantTree = treePlanter(box, designs, seed, true);
  const spruce = designNames.pine.indexOf("Norway spruce");
  const clear = clearings();

  const cottage = placeCottage(
    box,
    natural,
    { left: -12, right: -2, back: -10, front: -3 },
    designs.cottage,
    (x, z) => (pondEdge(x, z) < 1.5 ? Infinity : Math.hypot(x + 6, z + 5) * 0.3),
    clear,
  )!;
  const { x: cabinX, z: cabinZ } = cottage;
  // Pads levelled for the green and the snowman.
  const pads = new Map<string, number>();
  const houses = [cottage];
  const elevation = (x: number, z: number) =>
    houses.find(house => house.footprint(x, z))?.floor ??
    pads.get(cellKey(Math.round(x), Math.round(z))) ??
    natural(x, z);
  const inBounds = (x: number, z: number) => Math.abs(x) <= radiusX - 6 && Math.abs(z) <= radiusZ - 6;

  let shoreX = Math.round(pond.x);
  while (frozen(shoreX, Math.round(pond.z))) shoreX--;
  // The hamlet's centre is a round green ringed by a cobbled path, with the
  // Christmas tree in the middle, a few steps out from the cottage door
  // toward the pond. It takes the dry ground there that needs the least
  // moved, and is levelled.
  const ring = 3;
  // How far the ground toward the camera rises above the sightline to a
  // spot, `reach` cells either side. The vista looks down about 24 degrees.
  const hidden = (x: number, z: number, h: number, reach: number, field = natural) => {
    let excess = 0;
    for (let k = 1; k <= 12; k++)
      for (let dx = -reach; dx <= reach; dx++) excess = Math.max(excess, field(x + dx, z + reach + k) - h - 0.44 * k);
    return excess;
  };
  const target = { x: Math.round((cottage.door.x + shoreX) / 2), z: cottage.door.z + ring + 2 };
  const centre = findSite(target.x - 8, target.x + 8, target.z - 2, target.z + 6, 1, (x, z) => {
    let moved = 0;
    const h = natural(x, z);
    for (let dz = -ring - 1; dz <= ring + 1; dz++)
      for (let dx = -ring - 1; dx <= ring + 1; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > ring + 1) continue;
        const px = x + dx,
          pz = z + dz;
        if (!inBounds(px, pz) || cottage.footprint(px, pz) || (cottage.door.x === px && cottage.door.z === pz))
          return Infinity;
        if (frozen(px, pz) || (d <= ring + 0.5 && pondEdge(px, pz) < 0.5)) return Infinity;
        moved += Math.abs(natural(px, pz) - h);
      }
    return moved + Math.hypot(x - target.x, z - target.z) + hidden(x, z, h, ring) * 6;
  });
  if (!centre) throw new Error("No site for the green");
  const centreHeight = natural(centre.x, centre.z);
  const onCircle = (x: number, z: number) => Math.hypot(x - centre.x, z - centre.z) <= ring + 0.5;
  for (let dz = -ring; dz <= ring; dz++)
    for (let dx = -ring; dx <= ring; dx++)
      if (onCircle(centre.x + dx, centre.z + dz)) pads.set(cellKey(centre.x + dx, centre.z + dz), centreHeight);
  // Low drifts between the green and the camera are cut down in whole
  // layers below the sightline, so they hide none of it.
  for (let k = 1; k <= 14; k++)
    for (let dx = -ring - 2 - k / 3; dx <= ring + 2 + k / 3; dx++) {
      const x = Math.round(centre.x + dx),
        z = centre.z + ring + k;
      const sightline = centreHeight + Math.floor(0.88 * k) / 2;
      const drift = natural(x, z) - sightline;
      if (drift > 0 && drift <= 0.5 && !frozen(x, z)) pads.set(cellKey(x, z), sightline);
    }

  // Two neighbours face the green: one in a row beside the cottage, the
  // other turned to face across it from the far side, none in front of the
  // ice, so every house shows from the camera.
  const green = centre;
  const facings: [number, number][] = [
    [0, 1],
    [1, 0],
    [-1, 0],
  ];
  for (const offset of [1, 2]) {
    const design = (designs.cottage + offset) % designNames.cottage.length;
    const first = houses[1];
    let best: { x: number; z: number; forward: [number, number]; cost: number } | undefined;
    for (const forward of facings) {
      const [fx, fz] = forward;
      const cost = (x: number, z: number) => {
        const dx = x - green.x,
          dz = z - green.z;
        // The front faces the green: from its side, or from beside the
        // cottage in a row along its back.
        if (fz ? Math.abs(z - cabinZ) > 3 || Math.abs(dx) < 5 : fx * dx > -Math.abs(dz) || Math.abs(dz) > 5)
          return Infinity;
        if (!inBounds(x, z) || houses.some(house => Math.hypot(x - house.x, z - house.z) < 7)) return Infinity;
        if (Math.hypot(dx, dz) < ring + 4) return Infinity;
        // The house stands clear of the ice, its footprint spanning at most
        // two terrain layers.
        const [halfX, halfZ] = fx ? [1, 2] : [2, 1];
        const range = footprintRange(
          elevation,
          x,
          z,
          [-halfX, halfX],
          [-halfZ, halfZ],
          (px, pz) => pondEdge(px, pz) < 1 || onCircle(px, pz),
        );
        if (!range || range.high - range.low > 1) return Infinity;
        return (
          terraceCost(elevation, x, z, 1, forward) +
          Math.abs(Math.hypot(dx, dz) - 7) * 0.6 +
          Math.abs(elevation(x, z) - cottage.floor) * 2 +
          (!first === !fz ? 0 : 5) +
          (first && Math.sign(x - cabinX) === Math.sign(first.x - cabinX) ? 8 : 0)
        );
      };
      const site = findSite(
        green.x - 14,
        green.x + 14,
        green.z - 12,
        Math.max(green.z + 2, Math.round(pond.z)),
        1,
        cost,
      );
      const score = site ? cost(site.x, site.z) : Infinity;
      if (site && score < (best?.cost ?? Infinity)) best = { ...site, forward, cost: score };
    }
    if (!best) continue;
    const { x, z, forward } = best;
    const house = placeCottage(
      box,
      elevation,
      { left: x, right: x, back: z, front: z },
      design,
      () => 0,
      clear,
      1,
      forward,
    );
    if (house) houses.push(house);
  }

  const doors = houses.map(house => house.door);
  const level = nearestCell(elevation);

  // The ring runs round the green in two halves, and paths radiate from it
  // to each door, down to the ice and out along a lane. All are swept down
  // to the rock, so they read from afar.
  const inside = (x: number, z: number) => Math.hypot(x - centre.x, z - centre.z) < ring - 0.6;
  const trail = terrainTrail(
    elevation,
    (x, z) => !frozen(x, z) && !inside(x, z) && !houses.some(house => house.footprint(x, z)),
  );
  const rim: [number, number][] = [];
  for (let i = 0; i <= 16; i++) {
    const angle = (i / 16) * 2 * Math.PI;
    const cell: [number, number] = [
      centre.x + Math.round(ring * Math.cos(angle)),
      centre.z + Math.round(ring * Math.sin(angle)),
    ];
    if (!rim.length || rim[rim.length - 1].join() !== cell.join()) rim.push(cell);
  }
  const half = rim.findIndex(([x]) => x === centre.x - ring);
  trail.route(rim.slice(0, half + 1));
  trail.route(rim.slice(half));
  const nearestRim = (x: number, z: number) =>
    rim.reduce((best, cell) =>
      Math.hypot(cell[0] - x, cell[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? cell : best,
    );
  for (const door of doors) trail.tryRoute([[door.x, door.z], nearestRim(door.x, door.z)]);
  const shore: [number, number] = [shoreX, Math.round(pond.z)];
  trail.route([nearestRim(...shore), shore]);
  const laneEnd: [number, number] = [-Math.min(radiusX - 1, 40), Math.round(cabinZ + 4 + 6 * relief(19, 7))];
  trail.route([nearestRim(...laneEnd), laneEnd]);
  clear.add(trail.near);
  const dry = (x: number, z: number) =>
    Math.abs(x) <= radiusX - 1 && Math.abs(z) <= radiusZ - 1 && !frozen(x, z) && pondEdge(x, z) > 0.5;
  const inDell = (x: number, z: number) => dry(x, z) && !trail.near(Math.round(x), Math.round(z));
  const free = (x: number, z: number) =>
    inDell(x, z) && !onCircle(x, z) && houses.every(house => Math.hypot(x - house.x, z - house.z) > 3);

  christmasTree(at(box, centre.x, centreHeight, centre.z), at(glow.box, centre.x, centreHeight, centre.z));
  clear.circle(centre, ring + 1);

  const stack = gableFirewood(box, elevation, cottage, inDell);
  if (stack) clear.circle(stack, 2);
  const yards = placeOutbuildings(
    box,
    outbuildingsFor(density, ["shelter", "store"]),
    trail.cells(),
    1,
    level,
    (x, z) => free(x, z) && (!stack || Math.hypot(x - stack.x, z - stack.z) > 2),
  );
  clear.add(yards.near);
  clear.add(yards.onPath);
  // The snowman may stand at the edge of a path.
  const open = (x: number, z: number) =>
    dry(x, z) &&
    !trail.has(Math.round(x), Math.round(z)) &&
    !onCircle(x, z) &&
    houses.every(house => !house.footprint(x, z) && Math.hypot(x - house.door.x, z - house.door.z) >= 1.5) &&
    !yards.near(x, z) &&
    (!stack || Math.hypot(x - stack.x, z - stack.z) > 1.5);
  const yard = villageYard(box, level, open, glow.box);
  clear.add((x, z) => yard.near(x, z, 1.5));

  // The snowman stands in a front garden beside a door, facing the camera,
  // on the level cells nearest a spot two cells to one side of the step.
  let snowmanSite: { x: number; z: number; cost: number } | undefined;
  for (const house of houses) {
    const [fx, fz] = house.forward;
    for (const side of [-1, 1]) {
      const tx = house.door.x + fx + side * 2 * fz,
        tz = house.door.z + fz - side * 2 * fx;
      const site = findSite(tx - 2, tx + 2, tz - 2, tz + 2, 1, (x, z) => {
        let moved = 0;
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!open(x + dx, z + dz)) return Infinity;
            moved += Math.abs(elevation(x + dx, z + dz) - elevation(x, z));
          }
        return moved * 2 + Math.hypot(x - tx, z - tz) + Math.abs(elevation(x, z) - house.floor);
      });
      if (!site) continue;
      // Prefer the doors nearest the camera, where the snowman shows.
      const cost = Math.hypot(site.x - tx, site.z - tz) - 0.2 * site.z;
      if (!snowmanSite || cost < snowmanSite.cost) snowmanSite = { ...site, cost };
    }
  }
  if (!snowmanSite) throw new Error("No site for the snowman");
  const snowmanHeight = elevation(snowmanSite.x, snowmanSite.z);
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++) pads.set(cellKey(snowmanSite.x + dx, snowmanSite.z + dz), snowmanHeight);
  if (!yard.place(snowman, snowmanSite.x, snowmanSite.z, 0.6, 3)) throw new Error("No site for the snowman");

  // Father Christmas's sleigh flies over the dell. It is its own mesh, so
  // the camera frames the land alone.
  const sky = voxelBatch();
  {
    // It crosses the sky just above the skyline as the vista camera sees
    // it, a little behind the hamlet. The camera stands back from the green
    // and looks down on it, as the scene's framing sets.
    const pitch = THREE.MathUtils.degToRad(24);
    const reach = 3.1 * 26 * density;
    const camera = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(reach);
    camera.add(new THREE.Vector3(centre.x, centreHeight, centre.z));
    const [sin, cos] = [Math.sin(pitch), Math.cos(pitch)];
    // The tangent of a point's angle above the line of sight.
    const above = (y: number, z: number) => {
      const dy = y - camera.y,
        dz = z - camera.z;
      return (dy * cos - dz * sin) / (-dy * sin - dz * cos);
    };
    const [x, z] = [centre.x - 4, centre.z - 14];
    // Firs stand a few units above the ground along the skyline.
    let skyline = -Infinity;
    for (let cz = -radiusZ; cz < z; cz++)
      for (let cx = x - 12; cx <= x + 8; cx++) skyline = Math.max(skyline, above(natural(cx, cz) + 4, cz));
    // Where the land rises to the top of the frame, keep the sleigh low
    // enough to stay in it, crossing in front of the far hills.
    const t = Math.min(skyline + 0.035, 0.27);
    const y = model
      ? centreHeight + 12
      : Math.round(4 * (camera.y + ((z - camera.z) * (sin - t * cos)) / (cos + t * sin))) / 4;
    const over = model ? centre.z - 6 : z;
    flyingSleigh(at(sky.box, x, y, over), at(glow.box, x, y, over));
  }

  // Keep the green between the doors and the ring open, and the ground in
  // front of the houses and the snowman, so no tree hides them.
  const gathered = [
    ...doors,
    snowmanSite,
    { x: centre.x - ring, z: centre.z + ring },
    { x: centre.x + ring, z: centre.z - ring },
  ];
  const [west, east] = [Math.min(...gathered.map(p => p.x)) - 2, Math.max(...gathered.map(p => p.x)) + 2];
  const [north, south] = [Math.min(...gathered.map(p => p.z)) - 1, Math.max(...gathered.map(p => p.z)) + 2];
  clear.add((x, z) => x >= west && x <= east && z >= north && z <= south);
  for (const site of [...houses, snowmanSite])
    clear.add((x, z) => Math.abs(x - site.x) <= 3 && z > site.z && z - site.z <= 10);
  // Snowy spruces cover about two fifths of the hills round the dell,
  // thinning toward the hamlet, with an open snowfield running down past
  // the pond toward the camera.
  const cover = coverShare(
    (x, z) =>
      relief(x + 41, z - 67) +
      0.35 * THREE.MathUtils.smoothstep(Math.hypot(x - centre.x, z - centre.z), 10, 30) -
      0.5 * Math.exp(-((x - pond.x) ** 2 / 200 + (z - pond.z - 8) ** 2 / 120)),
    radius,
    (x, z) => pondEdge(x, z) >= 0.5,
    0.4,
  );
  // A reindeer grazes in the open at the edge of the woods, well away from
  // the houses, with the trees cleared between it and the camera.
  const edge = (x: number, z: number) => {
    // Depth foreshortens toward the camera, so separation counts mostly
    // across the view. The site stays within the framed land.
    const apart = (p: { x: number; z: number }) => Math.hypot(x - p.x, 0.5 * (z - p.z));
    if (Math.abs(x - centre.x) > 24 || z < centre.z - 12 || z > centre.z + 14) return 0;
    if (Math.abs(x) > radiusX - 4 || Math.abs(z) > radiusZ - 4) return 0;
    if ([...houses, centre].some(p => apart(p) < 12)) return 0;
    if (pondEdge(x, z) < 1.5 || trail.near(x, z) || yards.near(x, z) || yard.near(x, z, 2)) return 0;
    const h = elevation(x, z);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) if (elevation(x + dx, z + dz) !== h || frozen(x + dx, z + dz)) return 0;
    if (hidden(x, z, h, 1, elevation) > 0.5) return 0;
    // Best beside established woods, at the edge of open snow, and nearer
    // the hamlet rather than further.
    let woods = 0;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) woods = Math.max(woods, cover(x + dx, z + dz));
    return (
      (0.02 + THREE.MathUtils.smoothstep(woods, 0.25, 0.4)) *
      (1 - THREE.MathUtils.smoothstep(Math.max(cover(x, z), cover(x, z + 3), cover(x, z + 6)), 0.1, 0.3)) *
      (1 - THREE.MathUtils.smoothstep(apart(centre), 14, 24))
    );
  };
  const grazer = weightedSite(-radiusX, radiusX, -radiusZ, radiusZ, 1, edge, wildlife);
  if (grazer) {
    const h = elevation(grazer.x, grazer.z);
    // Side on to the camera, so its antlers and red nose show.
    const turn = wildlife() < 0.5 ? 0 : 2;
    reindeer(at(box, grazer.x, h, grazer.z, turn), at(glow.box, grazer.x, h, grazer.z, turn));
    clear.circle(grazer, 1.5);
    clear.add((x, z) => Math.abs(x - grazer.x) <= 1.5 && z > grazer.z && z - grazer.z <= 10);
  } else {
    const openSnow = (x: number, z: number) => 0.05 + Math.max(0, 0.2 - cover(x, z));
    const grazing = { random: wildlife, habitat: openSnow, spread: 10 };
    if (
      !yard.place(reindeer, pond.x - 3, Math.min(pond.z + 6, radiusZ - 3), 0.7, false, grazing) &&
      !yard.place(reindeer, cabinX - 6, cabinZ + 5, 0.7, false, grazing)
    )
      throw new Error("No site for the reindeer");
  }

  eachCell(extent, random, (x, z, chance, sapling) => {
    const path = trail.height(x, z);
    const h = path ?? elevation(x, z);
    if (frozen(x, z)) {
      land.solid(x, z, h, palette.mud);
      // Snow drifts across the ice in patches, thicker near the bank.
      const drift = cellNoise(x, z, 1, phase) < 0.05 + 0.5 * Math.max(0, 1 + 4 * pondEdge(x, z));
      box(x, h + 0.125, z, 1, 0.25, 1, drift ? palette.white : palette.water.frozen);
      return;
    }
    const slope = Math.max(...[-1, 1].flatMap(d => [elevation(x + d, z), elevation(x, z + d)]).map(n => h - n));
    const trodden = path !== undefined || yards.onPath(x, z);
    const color = trodden || slope > 2.5 || (crag(x, z) > 0 && slope >= 1) ? palette.stone : palette.white;
    // Snow lies a half-unit deep over soil and the rock beneath, which a
    // rectangular model shows on its cut faces. Where the ground drops a
    // whole unit or more, the snow caps bare rock.
    const steep = !trodden && slope >= 1;
    land.cell(x, z, h, color, { bedrock: steep ? h - 0.5 : h - 2.5 + 2 * relief(x + 76, z - 43), solid: !steep });
    if (Math.abs(x) >= radiusX - 1 || Math.abs(z) >= radiusZ - 1 || clear.covers(x, z) || frozen(x, z)) return;
    // Keep the banks open so the ice shows from the cottage.
    if (pondEdge(x, z) < 0.5) return;
    // Clusters of spruces stand laden with snow, more of them up the hills.
    const laden = relief(3 * x - 7, 3 * z + 61) + h / 40 > 0.3;
    if (chance < standDensity(cover(x, z))) plantTree(x, h, z, "pine", sapling < 0.25, spruce, laden);
  });

  return {
    mesh: buildMesh(),
    chimneys: houses.map(house => house.chimney),
    routes: trail.routes,
    focus: new THREE.Vector3(centre.x, centreHeight, centre.z),
    bounds,
    extras: [glow.buildMesh(), flying(sky.buildMesh(), model ? 0 : 0.3)],
    depth: riverDepthMap(() => 0, 2 * radius + 1),
  };
}

// A flying sleigh catches the scene's haze, a share of the way to the
// fog colour, so it reads as out in the misty air above the dell.
function flying(mesh: THREE.Mesh, mist = 0.3) {
  mesh.castShadow = mesh.receiveShadow = true;
  if (!mist) return mesh;
  for (const material of [mesh.material].flat()) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "-mist";
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <fog_fragment>",
        `#include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, ${mist.toFixed(2)});
        #endif`,
      );
    };
  }
  return mesh;
}
