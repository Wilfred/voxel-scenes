import * as THREE from "three";
import { blockBounds, blockStride } from "./surface";
import type { VoxelMesh } from "./voxels";

// Whether the segment between two points passes through none of a mesh's
// blocks, ignoring a stretch at its start such as the building being
// looked at.
function clearSight({ blocks }: VoxelMesh, from: THREE.Vector3, to: THREE.Vector3, skip: number) {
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
) {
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
