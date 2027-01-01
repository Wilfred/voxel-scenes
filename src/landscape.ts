import type * as THREE from "three";
import type { Season } from "./day";
import type { Designs } from "./designs";
import type { Bounds } from "./terrain";
import type { Cards } from "./variety";
import type { VoxelMesh } from "./voxels";
import type { DepthMap } from "./water";

export type GenerateOptions = {
  seed: number;
  // A rectangular model rather than a vista.
  model: boolean;
  // How far the land scales up from its layout (see terrainDensity).
  density: number;
  season?: Season;
  designs?: Designs;
  // The layout and feature to build in place of those the seed names.
  cards?: Cards;
};

export type Turning = { part: THREE.Mesh; axis: THREE.Vector3; perMinute: number };

// A walked route as surface points, for checking rises between treads.
export type Route = { x: number; z: number; y: number }[];

// What every scene generator returns: plain geometry and the places a camera
// and the page need, independent of how the page renders water or frames
// the view.
export type Generated = {
  mesh: VoxelMesh;
  depth: DepthMap;
  routes: Route[];
  // The building or crossing the eye should settle on.
  focus: THREE.Vector3;
  // What a close-up composes its frame from: the centrepiece at the focus,
  // then the buildings and props round it.
  subjects?: THREE.Box3[];
  // What a vista taller than it is wide keeps whole from side to side.
  across?: THREE.Box3[];
  // Extras in the air, sharing one position, which the page moves into frame.
  flying?: THREE.Mesh[];
  // The direction the focus faces, as an azimuth from +z.
  facade?: number;
  // Whether the scene is laid out as its own mirror image, left to right, so
  // the opening camera stands to the other side.
  mirrored?: boolean;
  // How far the vista looks down on this landscape's layout, in degrees,
  // over the scene's usual framing.
  view?: { pitch: number };
  // Chimney tops, those of the scene's main houses first.
  chimneys?: THREE.Vector3[];
  // The rectangle of terrain a rectangular model shows.
  bounds: Bounds;
  // Further meshes shown with the voxels and disposed with them, such as
  // a seabed or translucent foam.
  extras?: THREE.Mesh[];
  // Extras that turn slowly about an axis through their origin, such as
  // windmill sails, at a speed in turns a minute.
  turning?: Turning[];
  // Water surfaces besides the sea plane: flat levels at a height, and
  // falling sheets with their own heights.
  water?: { geometry: THREE.BufferGeometry; height?: number }[];
  // How far the sea plane reaches in a vista, when the scene needs more
  // than the default.
  seaExtent?: number;
};
