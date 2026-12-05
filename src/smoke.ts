import * as THREE from "three";
import { palette } from "./palette";
import { constructionVoxel as masonry } from "./scale";

// A small plume of voxel puffs over each chimney, drifting slowly downwind
// toward +x.
export function createSmoke() {
  const plume = new THREE.Group();
  const geometry = new THREE.BoxGeometry(masonry, masonry, masonry);
  const puffsPerPlume = 4;
  let puffs: { mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>; phase: number }[] = [];
  function place(chimneys: readonly THREE.Vector3[]) {
    for (const { mesh } of puffs) mesh.material.dispose();
    plume.clear();
    puffs = [];
    chimneys.forEach((chimney, c) => {
      for (let i = 0; i < puffsPerPlume; i++) {
        const material = new THREE.MeshLambertMaterial({
          color: palette.cottage.smoke,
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
