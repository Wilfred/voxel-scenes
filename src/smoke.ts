import * as THREE from "three";
import { palette } from "./palette";
import { constructionVoxel as masonry } from "./scale";

// How high a plume rises before it fades, in world units at its natural size.
export const plumeRise = 2.6;

// One smoke plume per chimney, each the same stream of puffs drifting
// downwind toward +x. `place` sets the chimneys and scales every plume
// alike, so the smoke reads the same from any camera distance.
export function createSmoke() {
  const plume = new THREE.Group();
  const geometry = new THREE.BoxGeometry(masonry, masonry, masonry);
  const puffsPerPlume = 6;
  let puffs: { mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>; phase: number }[] = [];
  function place(chimneys: readonly THREE.Vector3[], size: number) {
    for (const { mesh } of puffs) mesh.material.dispose();
    plume.clear();
    puffs = [];
    chimneys.forEach((chimney, c) => {
      const stream = new THREE.Group();
      stream.position.copy(chimney);
      stream.scale.setScalar(size);
      for (let i = 0; i < puffsPerPlume; i++) {
        const material = new THREE.MeshLambertMaterial({
          color: palette.cottage.smoke,
          transparent: true,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geometry, material);
        stream.add(mesh);
        // Neighbouring chimneys puff out of step with each other.
        puffs.push({ mesh, phase: i / puffsPerPlume + c * 0.37 });
      }
      plume.add(stream);
    });
    plume.visible = chimneys.length > 0;
  }
  function update(seconds: number) {
    for (const { mesh, phase } of puffs) {
      const age = (seconds / 8 + phase) % 1;
      mesh.position.set(1.3 * age * age, plumeRise * age, 0.16 * Math.sin(age * 5 + phase * 9));
      mesh.scale.setScalar(0.9 + 1.4 * age);
      mesh.material.opacity = 0.9 * Math.min(age * 10, 1) * (1 - age * age);
    }
  }
  return { plume, place, update };
}
