import * as THREE from "three";

// Whether points lie inside any of a mesh's voxel boxes, for checking that a
// camera has a clear line of sight to what it frames.
export function solidity(mesh: THREE.InstancedMesh) {
  const cell = 4;
  const buckets = new Map<string, THREE.Box3[]>();
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const matrix = new THREE.Matrix4();
  const key = (x: number, z: number) => `${x},${z}`;
  mesh.traverse(batch => {
    if (!(batch instanceof THREE.InstancedMesh)) return;
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      const box = unit.clone().applyMatrix4(matrix);
      for (let x = Math.floor(box.min.x / cell); x <= Math.floor(box.max.x / cell); x++) {
        for (let z = Math.floor(box.min.z / cell); z <= Math.floor(box.max.z / cell); z++) {
          const bucket = buckets.get(key(x, z));
          if (bucket) bucket.push(box);
          else buckets.set(key(x, z), [box]);
        }
      }
    }
  });
  return (point: THREE.Vector3) =>
    (buckets.get(key(Math.floor(point.x / cell), Math.floor(point.z / cell))) ?? []).some(box =>
      box.containsPoint(point),
    );
}

// Whether the segment between two points passes through nothing solid,
// ignoring a stretch at its start such as the building being looked at.
export function clearSight(
  solid: (point: THREE.Vector3) => boolean,
  from: THREE.Vector3,
  to: THREE.Vector3,
  skip: number,
  step: number,
) {
  const length = from.distanceTo(to);
  const point = new THREE.Vector3();
  for (let t = skip; t <= length; t += step) {
    if (solid(point.lerpVectors(from, to, t / length))) return false;
  }
  return true;
}

// Turn and raise a camera from its preferred direction until it sees the
// focus over the land and woods in between, preferring a low view. The
// pitch is in degrees and the azimuth in radians from +z.
export function clearView(
  mesh: THREE.InstancedMesh,
  focus: THREE.Vector3,
  azimuth: number,
  pitch: number,
  reach: number,
  density: number,
) {
  const solid = solidity(mesh);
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
      if (clearSight(solid, from, camera, 6 * density, 0.25 * density)) return direction;
    }
  }
  return new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(30), azimuth);
}
