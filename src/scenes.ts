import * as THREE from "three";
import { buildCoast, coastVistaRadius } from "./coast";
import { buildHillside } from "./hillside";
import { buildIsland } from "./island";
import type { IslandKind } from "./islands";
import type { GenerateOptions, Generated } from "./landscape";
import { buildMillpond } from "./millpond";
import { palette } from "./palette";
import { buildWoods } from "./woods";
import { buildYuletide } from "./yuletide";
import * as sketches from "./sketch-scenes";

// How the opening view frames a generated landscape.
export type Framing = {
  // Vista framing: the point the eye settles on, and whether to place it on
  // a third or centre the whole place.
  focus: THREE.Vector3;
  thirds: boolean;
  // The radius of the land around the focus that a vista fits in its frame,
  // per unit of voxel density. A rectangular model fits the whole model.
  focusRadius: number;
  // Model framing: the point to aim at and the frame half-height per unit of
  // voxel density, which also sets the vista's distance, and the camera's rise.
  modelTarget: THREE.Vector3;
  modelHeight: number;
  modelRise?: number;
};

export type Scene = {
  name: string;
  description: string;
  generate: (options: GenerateOptions) => Generated;
  framing: (landscape: Generated, model: boolean) => Framing;
  // Whether a flat water plane at sea level fills the scene's channels and sea.
  waterPlane: boolean;
  // Open sea, with a swell and a coastal sky.
  coastal: boolean;
  deepWater: number;
};

function islandScene(
  name: string,
  description: string,
  kind: IslandKind,
  deepWater: number = palette.water.sea,
): Scene {
  return {
    name,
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
    deepWater,
  };
}

export const scenes: Record<string, Scene> = {
  island: islandScene(
    "Island",
    "A wooded island of ridges and drowned valleys inside a palm-fringed reef and shallow lagoon, with a cottage above its bay",
    "tropical",
  ),
  isles: islandScene("Isles", "A chain of wooded islets joined by a sand spit, with a cottage on the largest", "isles"),
  skerries: islandScene(
    "Skerries",
    "A snowy, rocky island among skerries and drifting sea ice, with penguins on the shore and a cottage above the landing",
    "skerries",
    palette.water.polar,
  ),
  woods: {
    name: "Woods",
    description: "A stream winding through woodland with a timber footbridge",
    generate: buildWoods,
    framing: ({ focus, bounds }) => ({
      focus,
      thirds: true,
      focusRadius: 24,
      modelTarget: new THREE.Vector3(bounds.x, 2, bounds.z),
      modelHeight: 38,
    }),
    waterPlane: true,
    coastal: false,
    deepWater: palette.water.river,
  },
  millpond: {
    name: "Millpond",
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
    name: "Coast",
    description:
      "A river from wooded hills past a millpond, watermill and weir, under a footbridge and out to a beach landing",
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
    name: "Hillside",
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
    name: "Christmas",
    description: "A snowbound cottage at Christmas, with a decorated tree, a snowman and a frozen pond",
    generate: buildYuletide,
    framing: ({ focus }) => ({
      focus,
      thirds: true,
      focusRadius: 16,
      modelTarget: new THREE.Vector3(-1, 3, 0),
      modelHeight: 26,
    }),
    waterPlane: false,
    coastal: false,
    deepWater: palette.water.river,
  },
  ...sketchScenes(),
};

// Rough sketch scenes for comparing new directions before they are refined.
function sketchScenes(): Record<string, Scene> {
  const entry = (
    name: string,
    description: string,
    sketch: sketches.Sketch,
    options: { water?: boolean; coastal?: boolean; height?: number; deep?: number } = {},
  ): Scene => ({
    name,
    description,
    generate: sketches.build(sketch),
    framing: ({ focus, bounds }) => ({
      focus,
      thirds: true,
      focusRadius: 28,
      modelTarget: new THREE.Vector3(bounds.x, 2, bounds.z),
      modelHeight: options.height ?? 30,
    }),
    waterPlane: options.water ?? true,
    coastal: options.coastal ?? false,
    deepWater: options.deep ?? palette.water.river,
  });
  return {
    lochside: entry(
      "Lochside",
      "A loch between steep ridges, with a crannog, a boathouse and morning mist",
      sketches.lochside,
    ),
    canal: entry(
      "Canal",
      "A flight of locks climbing a hillside, with a lock-keeper's cottage and narrowboats",
      sketches.canal,
    ),
    pass: entry(
      "Mountain pass",
      "A zigzag trail to a stone refuge on a high saddle, with cairns and walkers",
      sketches.mountainPass,
      {
        height: 36,
      },
    ),
    terraces: entry(
      "Terraces",
      "Vine terraces round a hill with a windmill on top and a farm below",
      sketches.terraces,
    ),
    floating: entry(
      "Floating isles",
      "A chain of floating islands joined by rope bridges above the clouds",
      sketches.floatingChain,
      {
        water: false,
        height: 40,
      },
    ),
    skyorchard: entry(
      "Sky orchard",
      "A floating orchard island with a windmill, a lily pond and trailing roots",
      sketches.floatingOrchard,
      {
        water: false,
        height: 34,
      },
    ),
    headland: entry(
      "Headland",
      "A lighthouse on a headland, with the keeper's cottage, a walled garden and a cove",
      sketches.headland,
      {
        coastal: true,
        deep: palette.water.sea,
      },
    ),
    castle: entry(
      "Castle",
      "A ruined keep on a crag above a river bend, with a stone bridge, a chapel and willows",
      sketches.castle,
    ),
    autumn: entry(
      "Autumn",
      "Autumn woods with pumpkin lanterns at the cottage door and stepping stones over a stream",
      sketches.autumnWoods,
    ),
    desert: entry("Desert", "Banded mesas around an oasis of palms, with an adobe house", sketches.desert),
  };
}
