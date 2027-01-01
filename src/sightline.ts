import * as THREE from "three";
import { cellKey } from "./cells";
import type { Field } from "./sites";
import { blockBounds, blockStride } from "./surface";
import type { VoxelMesh } from "./voxels";

// Whether the segment between two points passes through none of a mesh's
// blocks, ignoring a stretch at its start such as the building being
// looked at.
function clearSight({ blocks }: VoxelMesh, from: THREE.Vector3, to: THREE.Vector3, skip: number): boolean {
  const direction = to.clone().sub(from).normalize();
  const ray = new THREE.Ray(from.clone().addScaledVector(direction, skip), direction);
  const reach = ray.origin.distanceTo(to);
  const bounds = new THREE.Box3(),
    hit = new THREE.Vector3();
  for (let at = 0; at < blocks.length; at += blockStride) {
    if (ray.intersectBox(blockBounds(blocks, at, bounds), hit) && hit.distanceTo(ray.origin) <= reach) return false;
  }
  return true;
}

// Turn and raise a camera from its preferred direction until it sees the
// focus over the land and woods in between, preferring a low view. The
// pitch is in degrees and the azimuth in radians from +z.
export function clearView(
  mesh: VoxelMesh,
  focus: THREE.Vector3,
  azimuth: number,
  pitch: number,
  reach: number,
  density: number,
): THREE.Vector3 {
  const from = focus.clone().add(new THREE.Vector3(0, 3 * density, 0));
  const camera = new THREE.Vector3();
  for (let rise = pitch; rise <= 60; rise += 4) {
    for (const turn of [0, 20, -20, 40, -40]) {
      const direction = new THREE.Vector3().setFromSphericalCoords(
        1,
        THREE.MathUtils.degToRad(90 - rise),
        azimuth + THREE.MathUtils.degToRad(turn),
      );
      camera.copy(focus).addScaledVector(direction, reach);
      if (clearSight(mesh, from, camera, 6 * density)) return direction;
    }
  }
  return new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(30), azimuth);
}

type Sightlines = {
  hidden: (x: number, y: number, z: number) => number;
  keepOpen: (x: number, y: number, z: number) => void;
  headroom: Field;
};

// The lines of sight from a camera at `eye` down to points on the `ground`,
// for siting features where the land leaves them in view and keeping the
// woodland below the lines to them.
export function sightlines(ground: Field, eye: THREE.Vector3): Sightlines {
  // Higher than any land or tree could reach above its surroundings.
  const clearance = 30;
  const limits = new Map<string, number>();
  // Follow the line from a point toward the camera, over each cell beyond the
  // point's own, until it is clear of the land.
  function follow(x: number, y: number, z: number, visit: (x: number, z: number, height: number) => void) {
    const far = Math.hypot(eye.x - x, eye.z - z);
    const slope = (eye.y - y) / far;
    for (let along = 1; along < far && along * slope < clearance; along += 0.5)
      visit(
        Math.round(x + ((eye.x - x) * along) / far),
        Math.round(z + ((eye.z - z) * along) / far),
        y + along * slope,
      );
  }
  return {
    // How far the land between a point and the camera rises above the line.
    hidden(x: number, y: number, z: number) {
      let most = 0;
      follow(x, y, z, (px, pz, height) => (most = Math.max(most, ground(px, pz) - height)));
      return most;
    },
    // Keep trees below the line to a point, wherever their crowns reach it.
    keepOpen(x: number, y: number, z: number) {
      follow(x, y, z, (px, pz, height) => {
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            const key = cellKey(px + dx, pz + dz);
            limits.set(key, Math.min(limits.get(key) ?? Infinity, height));
          }
      });
    },
    // How tall a tree can stand on a cell below every line kept open.
    headroom: (x: number, z: number) => (limits.get(cellKey(x, z)) ?? Infinity) - ground(x, z),
  };
}
