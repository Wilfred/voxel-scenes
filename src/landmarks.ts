import { masonryCourses } from "./building";
import { palette as p } from "./palette";
import type { Box } from "./voxels";

// Landmarks that a scene builds around: a windmill, a lighthouse, a ruined
// keep, an adobe house and a stone bridge. They share the half-metre
// construction voxel of the cottages, and each faces +z.

// Draw an octagonal drum `half` courses from its centre to each face, its
// corners cut back by `cut` courses.
function drum(course: ReturnType<typeof masonryCourses>, y: number, h: number, half: number, color: number, cut = 1) {
  course(-half, y, -half + cut, 2 * half, h, 2 * half - 2 * cut, color);
  course(-half + cut, y, -half, 2 * half - 2 * cut, h, 2 * half, color);
}

// A whitewashed tower mill about ten metres to the cap, with a timber
// reefing stage round its middle and four sails at rest in a cross.
export function windmill(box: Box) {
  const course = masonryCourses(box);
  course(-5, -4, -5, 10, 4, 10, p.ground.stone);
  drum(course, 0, 7, 4, p.cottage.plaster);
  drum(course, 7, 6, 3.5, p.cottage.plaster);
  drum(course, 13, 5, 3, p.cottage.plaster);
  // The stage the miller walks round to set the sails.
  drum(course, 7, 0.5, 5, p.wood, 2);
  course(-1, 0, 3.5, 2, 4, 0.5, p.wood);
  course(-1.5, 4, 3.5, 3, 0.5, 0.75, p.ground.stone);
  course(-0.5, 10, 3, 1, 2, 0.5, p.cottage.glass);
  // A boat-shaped cap of tile.
  course(-3.5, 18, -3, 7, 1, 6, p.cottage.tile);
  course(-2.5, 19, -3.5, 5, 1, 7, p.cottage.tile);
  course(-1.5, 20, -3, 3, 1, 6, p.cottage.tile);
  // The windshaft carries the hub out in front of the cap. Each sail is a
  // timber stock with a canvas panel on its trailing side, edged in timber.
  const hub = 19;
  course(-1, hub - 1, 3, 2, 2, 2, p.wood);
  for (const [dx, dy] of [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ]) {
    const [sx, sy] = [-dy, dx];
    for (let i = 1; i <= 11; i++) {
      const [x, y] = [dx * i, dy * i];
      course(x - 0.5, hub - 0.5 + y, 5, 1, 1, 0.5, p.wood);
      if (i < 3) continue;
      course(x + sx - 0.5, hub - 0.5 + y + sy, 5, 1, 1, 0.5, p.cloth.canvas);
      course(x + 2 * sx - 0.5, hub - 0.5 + y + 2 * sy, 5, 1, 1, 0.5, i === 3 || i === 11 ? p.wood : p.cloth.canvas);
      course(x + 3 * sx - 0.5, hub - 0.5 + y + 3 * sy, 5, 1, 1, 0.5, p.wood);
    }
  }
}

// A white lighthouse about fourteen metres tall with a red band, a railed
// gallery and a lantern lit at dusk, drawn to `glow`.
export function lighthouse(box: Box, glow: Box) {
  const course = masonryCourses(box);
  course(-4, -4, -4, 8, 4, 8, p.ground.stone);
  drum(course, 0, 8, 3, p.cottage.plaster);
  drum(course, 8, 2, 2.5, p.cottage.plaster);
  drum(course, 10, 4, 2.5, p.christmas.red);
  drum(course, 14, 10, 2, p.cottage.plaster);
  course(-1, 0, 2.5, 2, 4, 0.5, p.wood);
  course(-0.5, 9, 2, 1, 2, 0.5, p.cottage.glass);
  course(-0.5, 17, 1.5, 1, 2, 0.5, p.cottage.glass);
  // The gallery and its rail.
  drum(course, 24, 0.5, 3, p.ruin.opening);
  for (const [x, z, w, d] of [
    [-3, -3, 6, 0.5],
    [-3, 2.5, 6, 0.5],
    [-3, -3, 0.5, 6],
    [2.5, -3, 0.5, 6],
  ])
    course(x, 25.5, z, w, 0.5, d, p.ruin.opening);
  // Glazing round a lamp that shines unlit.
  drum(course, 24.5, 3, 1.5, p.cottage.glass, 0.5);
  masonryCourses(glow)(-1.25, 25, -1.25, 2.5, 2, 2.5, p.christmas.lights[2]);
  drum(course, 27.5, 1, 2, p.ruin.opening);
  course(-1, 28.5, -1, 2, 1, 2, p.ruin.opening);
  course(-0.5, 29.5, -0.5, 1, 0.5, 1, p.ruin.opening);
}

// A ruined square keep, ten metres high where it stands whole. Its walls are
// a metre thick and fall away in whole-course steps toward the collapsed
// front corner, at +x and +z, where the fallen masonry lies. A battlement
// survives on the back corner, and slit windows and a doorway open in the
// walls that face the camera.
export function ruinedKeep(box: Box) {
  const course = masonryCourses(box);
  const size = 14,
    edge = size / 2,
    whole = 20;
  course(-edge - 1, -4, -edge - 1, size + 2, 4, size + 2, p.ground.stone);
  for (let x = -edge; x < edge; x++)
    for (let z = -edge; z < edge; z++) {
      const wall = Math.min(x + edge, edge - 1 - x, z + edge, edge - 1 - z) < 2;
      if (!wall) continue;
      // The distance round from the back corner sets how far a column has
      // crumbled; the steps are two courses high and two wide.
      const along = x + edge + (z + edge);
      const top = Math.max(2, whole - 2 * Math.floor(Math.max(0, along - 10) / 2));
      const merlon = top === whole && (x + z) % 2 === 0 && Math.min(x + edge, z + edge) === 0 ? 1 : 0;
      const weathered = (x * 7 + z * 3 + 40) % 6 === 0;
      course(x, 0, z, 1, top + merlon, 1, weathered ? p.ruin.weathered : p.ground.stone);
    }
  // A doorway in the front wall, and slit windows in the two walls the
  // camera sees, where they still stand.
  course(-4, 0, edge - 0.25, 2, 5, 0.5, p.ruin.opening);
  for (const y of [8, 14]) {
    course(-edge - 0.25, y, 0, 0.5, 3, 1, p.ruin.opening);
    course(-1, y, -edge - 0.25, 1, 3, 0.5, p.ruin.opening);
  }
  course(-4, 8, edge - 0.25, 1, 3, 0.5, p.ruin.opening);
  course(edge - 0.25, 8, -4, 0.5, 3, 1, p.ruin.opening);
  // Fallen blocks outside the broken corner.
  for (const [x, z, w, h] of [
    [edge, edge - 3, 2, 2],
    [edge + 1, edge - 0.5, 2, 1],
    [edge - 2, edge + 0.5, 2, 1],
    [edge + 2, edge + 1.5, 1, 1],
  ])
    course(x, 0, z, w, h, w, p.ground.stone);
}

// A flat-roofed adobe house of two storeys stepped back, with projecting
// roof beams, parapets, a ladder to the roof and a shaded ramada beside the
// door.
export function adobe(box: Box) {
  const course = masonryCourses(box);
  const wall = p.desert.adobe;
  course(-7, -3, -5, 14, 3, 10, p.desert.sandstone);
  course(-6, 0, -4, 10, 6, 8, wall);
  course(-6, 6, -4, 10, 0.5, 8, wall);
  // A parapet round the lower roof.
  for (const [x, z, w, d] of [
    [-6, 3.5, 10, 0.5],
    [3.5, -4, 0.5, 8],
  ])
    course(x, 6.5, z, w, 1, d, wall);
  // The upper storey stands back over the rear rooms.
  course(-6, 6, -4, 6, 5, 4, wall);
  course(-6, 11, -4, 6, 0.5, 4, wall);
  // Beams project from the head of each storey's front wall.
  for (let x = -5; x <= 3; x += 2) course(x, 5, 4, 0.5, 0.5, 1, p.wood);
  for (let x = -5; x <= -1; x += 2) course(x, 10, 0, 0.5, 0.5, 1, p.wood);
  // Door, windows and a ladder to the lower roof.
  course(-3, 0, 3.75, 2, 4, 0.5, p.wood);
  course(-3.25, 4, 3.75, 2.5, 0.5, 0.5, p.wood);
  course(0.5, 2, 3.75, 2, 2, 0.5, p.cottage.glass);
  course(4, 2, 0, 0.5, 2, 2, p.cottage.glass);
  course(-4, 7.5, 0, 2, 2, 0.25, p.cottage.glass);
  for (const z of [-1, 1.5]) course(4.25, 0, z, 0.5, 9, 0.5, p.wood);
  for (let y = 1; y < 9; y += 2) course(4.25, y, -1, 0.5, 0.5, 3, p.wood);
  // The ramada: four posts carrying a roof of poles, beside the door.
  for (const x of [4.5, 8.5]) for (const z of [0.5, 4.5]) course(x, 0, z, 0.5, 5.5, 0.5, p.wood);
  for (let z = 0.5; z <= 5; z += 1) course(4, 5.5, z, 5.5, 0.5, 0.5, p.sawnWood);
}

// A single stone arch: `span` courses between the abutments and the deck
// `rise` courses above the water at y = 0, with low parapets. The passage
// runs along z and the road along x.
export function stoneArch(box: Box, span = 12, rise = 8, width = 6) {
  const course = masonryCourses(box);
  const half = span / 2;
  const reach = half + 5;
  for (let x = -reach; x < reach; x++) {
    const centre = x + 0.5;
    const opening = Math.abs(centre) < half ? Math.round(1 + (rise - 3) * Math.sqrt(1 - (centre / half) ** 2)) : -4;
    course(x, opening, -width / 2, 1, rise - opening, width, p.ground.stone);
    // The voussoirs show as a ring of weathered stone round the opening.
    if (opening > -4) course(x, opening, -width / 2 - 0.25, 1, 1, width + 0.5, p.ruin.weathered);
    for (const z of [-width / 2, width / 2 - 1]) course(x, rise, z, 1, 2, 1, p.ground.stone);
  }
  course(-reach, rise - 0.25, -width / 2 + 1, 2 * reach, 0.25, width - 2, p.ground.path);
}

export const landmarks = [
  { name: "Tower windmill", draw: windmill },
  { name: "Lighthouse", draw: (box: Box) => lighthouse(box, box) },
  { name: "Ruined keep", draw: ruinedKeep },
  { name: "Adobe house", draw: adobe },
  { name: "Stone arch bridge", draw: (box: Box) => stoneArch(box) },
];
