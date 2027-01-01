import * as THREE from "three";
import type { Generated } from "./landscape";
import { blockBounds, blockStride } from "./surface";

// A subject as the camera sees it, in tangents of the angle from the line of
// sight, with the depth of its centre.
type Seen = { left: number; right: number; bottom: number; top: number; depth: number };

// How much of the span from `a` to `b` lies between `low` and `high`.
function share(a: number, b: number, low: number, high: number): number {
  return Math.max(0, Math.min(b, high) - Math.max(a, low)) / (b - a);
}

type Shot = { direction: THREE.Vector3; x: number; y: number; halfWidth: number; cost: number };

// Compose a close-up of a landscape's subjects: the centrepiece beside one or
// two whole buildings, seen from the side that best keeps the others from
// being cut by the edge of the frame or hidden, with no hill or tree in the
// way. Returns the direction to the camera, and the middle, foot and
// half-width of the frame in tangents of the angle from the line of sight.
export function composeCloseup(
  { mesh: { blocks }, focus, subjects }: Generated,
  azimuth: number,
  pitch: number,
  reach: number,
  aspect: number,
): Shot | undefined {
  if (!subjects || subjects.length < 2) return;
  // The hills and woods, higher than the ground round the focus, that could stand between the camera and the subjects.
  const obstacles: THREE.Box3[] = [];
  const nearby = new THREE.Sphere(focus, reach * 1.05);
  for (let at = 0; at < blocks.length; at += blockStride) {
    const bounds = blockBounds(blocks, at, new THREE.Box3());
    if (bounds.max.y > focus.y + 1.25 && bounds.intersectsSphere(nearby)) obstacles.push(bounds);
  }

  const camera = new THREE.PerspectiveCamera();
  const corner = new THREE.Vector3();
  function see(box: THREE.Box3): Seen {
    const seen = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity, depth: 0 };
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      corner.applyMatrix4(camera.matrixWorldInverse);
      const depth = Math.max(0.1, -corner.z);
      seen.left = Math.min(seen.left, corner.x / depth);
      seen.right = Math.max(seen.right, corner.x / depth);
      seen.bottom = Math.min(seen.bottom, corner.y / depth);
      seen.top = Math.max(seen.top, corner.y / depth);
      seen.depth += depth / 8;
    }
    return seen;
  }

  const shots: Shot[] = [];
  for (let rise = pitch; rise <= pitch + 16; rise += 4)
    for (let turn = -50; turn <= 50; turn += 10) {
      const direction = new THREE.Vector3().setFromSphericalCoords(
        1,
        THREE.MathUtils.degToRad(90 - rise),
        azimuth + THREE.MathUtils.degToRad(turn),
      );
      camera.position.copy(focus).addScaledVector(direction, reach);
      camera.lookAt(focus);
      camera.updateMatrixWorld();
      const seen = subjects.map(see);
      const [centrepiece, ...others] = seen;
      // Subjects standing in front of each other, worst before the centrepiece.
      let hidden = 0;
      for (const [i, a] of seen.entries())
        for (const b of seen.slice(i + 1)) {
          const overlap = Math.max(share(a.left, a.right, b.left, b.right), share(b.left, b.right, a.left, a.right));
          hidden += overlap * (i > 0 ? 0.3 : b.depth < a.depth ? 2 : 0.6);
        }
      // Frame the centrepiece with each building or prop, and each pair.
      for (let i = 0; i < others.length; i++)
        for (let j = i; j < others.length; j++) {
          const chosen = [centrepiece, others[i], others[j]];
          const left = Math.min(...chosen.map(s => s.left)),
            right = Math.max(...chosen.map(s => s.right)),
            y = Math.min(...chosen.map(s => s.bottom));
          // The centrepiece stands at least an eighth of a tall frame high and
          // no more than a third of a wide one.
          const tall = centrepiece.top - centrepiece.bottom;
          const halfWidth = Math.max((right - left) / 2 / 0.86, (tall * aspect) / 2 / 0.33);
          const x = (left + right) / 2;
          const small = Math.max(0, Math.log(halfWidth / ((tall * aspect) / 2 / 0.125)));
          let cut = 0,
            whole = 0;
          for (const s of others) {
            const inside = share(s.left, s.right, x - halfWidth, x + halfWidth);
            cut += 1 - Math.abs(2 * inside - 1);
            if (inside === 1) whole++;
          }
          const cost =
            1.5 * cut +
            hidden +
            2 * small +
            0.5 * Math.abs(((centrepiece.left + centrepiece.right) / 2 - x) / halfWidth) +
            0.4 * Math.abs(turn / 50) +
            (0.5 * (rise - pitch)) / 12 -
            0.25 * Math.min(whole, 4);
          shots.push({ direction, x, y, halfWidth, cost });
        }
    }

  // The share of sightlines through the lower part of the frame that a hill or
  // a tree blocks short of the subjects.
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  function blocked({ direction, x, y, halfWidth }: Shot) {
    camera.position.copy(focus).addScaledVector(direction, reach);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    let count = 0;
    const across = [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9];
    const down = [0.05, -0.15, -0.35].map(v => (v * halfWidth) / aspect);
    for (const [u, v] of across.flatMap(u => down.map(v => [u, v]))) {
      ray.origin.copy(camera.position);
      ray.direction
        .set(x + u * halfWidth, y + v, -1)
        .normalize()
        .transformDirection(camera.matrixWorld);
      if (obstacles.some(box => ray.intersectBox(box, hit) && hit.distanceTo(ray.origin) < reach * 0.75)) count++;
    }
    return count / (across.length * down.length);
  }
  shots.sort((a, b) => a.cost - b.cost);
  let best: Shot | undefined;
  for (const shot of shots) {
    if (best && shot.cost >= best.cost) break;
    const cost = shot.cost + 8 * blocked(shot);
    if (!best || cost < best.cost) best = { ...shot, cost };
  }
  return best;
}
