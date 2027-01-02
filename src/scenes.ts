import * as THREE from "three";
import { buildAntarctic } from "./antarctic";
import { buildCliff } from "./cliff";
import { buildDesert } from "./desert";
import { buildCoast, coastVistaRadius } from "./coast";
import { buildFjord } from "./fjord";
import { buildHillside } from "./hillside";
import { buildIsland } from "./island";
import type { IslandKind } from "./islands";
import type { GenerateOptions, Generated } from "./landscape";
import { buildMillpond } from "./millpond";
import { palette } from "./palette";
import { buildWoods, woodsFraming } from "./woods";
import { buildYuletide, yuletideFraming } from "./yuletide";

// How the opening view frames a generated landscape.
export type Framing = {
  // Vista framing: the point the eye settles on, and whether to place it on
  // a third or centre the whole place.
  focus: THREE.Vector3;
  thirds: boolean;
  // The radius of the land around the focus that a vista fits in its frame,
  // in voxels times the density. A rectangular model fits the whole model.
  focusRadius: number;
  // How a vista taller than it is wide differs: the radius it fits, the
  // furthest it looks down, in degrees, and the focus's height in the frame,
  // in clip space.
  portrait?: { focusRadius: number; maxPitch: number; focusY: number };
  // Model framing: the point to aim at and the frame half-height in voxels
  // times the density, which also sets the vista's distance, and the camera's rise.
  modelTarget: THREE.Vector3;
  modelHeight: number;
  modelRise?: number;
  // How far the vista looks down, in degrees: by default far enough to fill
  // the frame with land and shallowly enough to show the skyline above it.
  pitch?: number;
  // How far below the middle of a vista the focus may sink to make room for
  // sky, as a fraction of the frame's half-height.
  focusDrop?: number;
  // The highest the horizon may sit in a vista, in clip space, where mountains
  // stand above it.
  horizon?: number;
};

export type Scene = {
  description: string;
  generate: (options: GenerateOptions) => Generated;
  framing: (landscape: Generated, model: boolean) => Framing;
  // Whether a flat water plane at sea level fills the scene's channels and sea.
  waterPlane: boolean;
  // Open sea, with a swell and a coastal sky.
  coastal: boolean;
  deepWater: number;
};

function islandScene(description: string, kind: IslandKind): Scene {
  return {
    description,
    generate: options => buildIsland(options, kind),
    framing: (_, model) => ({
      // Take in the whole island rather than settling on the cottage.
      focus: model ? new THREE.Vector3() : new THREE.Vector3(0, 1, 0),
      thirds: false,
      focusRadius: 44,
      modelTarget: new THREE.Vector3(0, -3, 0),
      modelHeight: 28,
      modelRise: 54,
    }),
    waterPlane: true,
    coastal: true,
    deepWater: palette.water.sea,
  };
}

export const scenes: Record<string, Scene> = {
  island: islandScene(
    "Wooded hills inside a shallow lagoon, with palm islets on the reef round it and a cottage above the water",
    "tropical",
  ),
  crescent: islandScene("A palm-fringed crescent bay with a wooded ridge and a cottage above the beach", "crescent"),
  isles: islandScene("A chain of wooded islands along a drowned ridge, with a cottage on the largest", "isles"),
  antarctic: {
    description:
      "An icy sea full of floes and bergs, with penguins on an islet where an expedition may have landed; its glaciers, peaks, ships and camps change from day to day",
    generate: buildAntarctic,
    framing: ({ focus }) => ({
      focus,
      thirds: true,
      focusRadius: 15,
      horizon: 0.5,
      modelTarget: new THREE.Vector3(0, 3, 0),
      modelHeight: 32,
    }),
    waterPlane: true,
    coastal: true,
    deepWater: palette.water.polar,
  },
  fishing: {
    description: "Red cabins on stilts round a harbour, below steep snowy peaks where a fjord runs inland",
    generate: buildFjord,
    framing: ({ focus }) => ({
      focus,
      thirds: false,
      focusRadius: 27,
      horizon: 0.3,
      modelTarget: new THREE.Vector3(0, 4, 0),
      modelHeight: 28,
    }),
    waterPlane: true,
    coastal: true,
    deepWater: palette.water.polar,
  },
  woods: {
    description: "A stream winding through woodland with a timber footbridge",
    generate: buildWoods,
    framing: ({ focus, bounds }) => ({
      focus,
      thirds: true,
      focusRadius: 15,
      modelTarget: new THREE.Vector3(bounds.x, 2, bounds.z),
      ...woodsFraming,
    }),
    waterPlane: true,
    coastal: false,
    deepWater: palette.water.river,
  },
  millpond: {
    description: "An orchard track leading to a watermill beside a duck pond",
    generate: buildMillpond,
    framing: ({ focus }) => ({
      focus,
      thirds: true,
      focusRadius: 24,
      modelTarget: new THREE.Vector3(0, 1, 0),
      modelHeight: 26,
    }),
    waterPlane: true,
    coastal: false,
    deepWater: palette.water.river,
  },
  coast: {
    description:
      "A river from wooded hills past a millpond, watermill and weir, under a footbridge and out to a beach landing, with a windmill above the fields",
    generate: buildCoast,
    framing: ({ focus }) => ({
      focus,
      thirds: false,
      // Come close enough for the valley to fill the frame, with the pond,
      // mill, bridge and cottage in view.
      focusRadius: coastVistaRadius,
      modelTarget: new THREE.Vector3(0, 1, 0),
      modelHeight: 38,
    }),
    waterPlane: true,
    coastal: true,
    deepWater: palette.water.sea,
  },
  hillside: {
    description: "A hillside cottage overlooking a waterfall and its winding river",
    generate: buildHillside,
    framing: ({ focus }) => ({
      focus,
      thirds: true,
      focusRadius: 24,
      modelTarget: new THREE.Vector3(-1, 3, -2),
      modelHeight: 26,
    }),
    waterPlane: false,
    coastal: false,
    deepWater: palette.water.river,
  },
  christmas: {
    description: "A snowbound hamlet at Christmas, round a green with a decorated tree, with Santa's sleigh overhead",
    generate: buildYuletide,
    framing: ({ focus }) => ({
      focus,
      // Centre the hamlet's green and look down into it, leaving a band of
      // sky above the crags.
      thirds: false,
      focusRadius: 22,
      // Fill the width of a phone with the hamlet.
      portrait: { focusRadius: 11, maxPitch: 17, focusY: -0.4 },
      ...yuletideFraming,
      focusDrop: 0.55,
      modelTarget: new THREE.Vector3(-1, 3, 0),
    }),
    waterPlane: false,
    coastal: false,
    deepWater: palette.water.river,
  },
  cliff: {
    description: "A lighthouse above banded sea cliffs, with the keeper's cottage behind it",
    generate: buildCliff,
    framing: ({ focus }) => ({
      focus,
      thirds: true,
      focusRadius: 16,
      modelTarget: new THREE.Vector3(0, 3, 0),
      modelHeight: 32,
    }),
    waterPlane: true,
    coastal: true,
    deepWater: palette.water.sea,
  },
  desert: {
    description: "Banded rock and dunes behind a palm oasis, with an adobe house beside the spring",
    generate: buildDesert,
    framing: ({ focus }) => ({
      focus,
      thirds: false,
      focusRadius: 22,
      pitch: 24,
      modelTarget: new THREE.Vector3(0, 2, 0),
      modelHeight: 30,
    }),
    waterPlane: true,
    coastal: false,
    deepWater: palette.water.river,
  },
};
