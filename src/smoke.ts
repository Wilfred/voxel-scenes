import * as THREE from "three";
import { palette } from "./palette";
import { quarterVoxel } from "./scale";

type Smoke = {
  plume: THREE.Group;
  place: (chimneys: readonly THREE.Vector3[]) => void;
  update: (seconds: number) => void;
};

// A small plume of quarter-voxel puffs over each chimney, drifting slowly downwind
// toward +x. One house in four has a fire lit, starting with the main ones,
// so smoke draws the eye to the heart of a scene.
export function createSmoke(): Smoke {
  const plume = new THREE.Group();
  const geometry = new THREE.BoxGeometry(quarterVoxel, quarterVoxel, quarterVoxel);
  const puffsPerPlume = 4;
  let puffs: { mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>; phase: number }[] = [];
  function place(chimneys: readonly THREE.Vector3[]) {
    for (const { mesh } of puffs) mesh.material.dispose();
    plume.clear();
    puffs = [];
    chimneys.slice(0, Math.ceil(chimneys.length / 4)).forEach((chimney, c) => {
      for (let i = 0; i < puffsPerPlume; i++) {
        const material = new THREE.MeshLambertMaterial({
          color: palette.white,
          transparent: true,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.userData.chimney = chimney;
        plume.add(mesh);
        // Neighbouring chimneys puff out of step with each other.
        puffs.push({ mesh, phase: i / puffsPerPlume + c * 0.37 });
      }
    });
    plume.visible = chimneys.length > 0;
  }
  function update(seconds: number) {
    for (const { mesh, phase } of puffs) {
      const age = (seconds / 7 + phase) % 1;
      mesh.position
        .set(1.2 * age * age, 2.2 * age, 0.16 * Math.sin(age * 5))
        .add(mesh.userData.chimney as THREE.Vector3);
      mesh.scale.setScalar(0.7 + 0.8 * age);
      mesh.material.opacity = 0.85 * Math.min(age * 12, 1) * (1 - age * age);
    }
  }
  return { plume, place, update };
}
