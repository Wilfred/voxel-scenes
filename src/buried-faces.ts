import type * as THREE from "three";

// Where blocks touch, the renderer can draw slivers of their hidden faces
// along the shared edge, which show as dark seams across a flat wall. Find
// the faces that lie wholly against other blocks, so they can be left out.
// Each block is eight numbers: centre, size, colour and yaw. The result has a
// bit for each face, in the order -x, +x, -y, +y, -z, +z.
export function buriedFaces(blocks: number[]) {
  // Work in whole 64ths of a unit, finer than any block.
  const unit = 64;
  const count = blocks.length / 8;
  const buried = new Uint8Array(count);
  const low = [0, 1, 2].map(() => new Int32Array(count));
  const high = [0, 1, 2].map(() => new Int32Array(count));
  // Turned blocks keep all their faces.
  const square: number[] = [];
  for (let i = 0; i < count; i++) {
    if (blocks[i * 8 + 7] === 0) square.push(i);
    for (let axis = 0; axis < 3; axis++) {
      const centre = blocks[i * 8 + axis],
        half = blocks[i * 8 + 3 + axis] / 2;
      low[axis][i] = Math.round((centre - half) * unit);
      high[axis][i] = Math.round((centre + half) * unit);
    }
  }

  // Index faces by their plane and by square tiles of that plane, in linked
  // lists from a hash table. Lists can mix planes and tiles, so readers check
  // each face.
  const tile = 2 * unit;
  const heads = new Int32Array(2 ** Math.ceil(Math.log2(2 * count + 1)));
  const slot = (plane: number, s: number, t: number) =>
    (Math.imul(plane, 73856093) ^ Math.imul(s, 19349663) ^ Math.imul(t, 83492791)) & (heads.length - 1);

  // Mark the faces at `faces` that blocks starting at `against` cover.
  function mark(axis: number, faces: Int32Array, against: Int32Array, bit: number) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    const [u0, u1, v0, v1] = [low[u], high[u], low[v], high[v]];
    heads.fill(-1);
    const block: number[] = [],
      next: number[] = [];
    for (const j of square) {
      for (let s = Math.floor(u0[j] / tile); s * tile < u1[j]; s++) {
        for (let t = Math.floor(v0[j] / tile); t * tile < v1[j]; t++) {
          const h = slot(against[j], s, t);
          next.push(heads[h]);
          heads[h] = block.push(j) - 1;
        }
      }
    }
    // Whether the faces from `entry` on in a list cover a rectangle. Take
    // the first that overlaps it, then cover what is left on its four sides.
    const covered = (entry: number, plane: number, a0: number, a1: number, b0: number, b1: number): boolean => {
      if (a0 >= a1 || b0 >= b1) return true;
      for (; entry >= 0; entry = next[entry]) {
        const j = block[entry];
        if (against[j] !== plane) continue;
        const c0 = Math.max(a0, u0[j]),
          c1 = Math.min(a1, u1[j]),
          d0 = Math.max(b0, v0[j]),
          d1 = Math.min(b1, v1[j]);
        if (c0 >= c1 || d0 >= d1) continue;
        const rest = next[entry];
        return (
          covered(rest, plane, a0, c0, b0, b1) &&
          covered(rest, plane, c1, a1, b0, b1) &&
          covered(rest, plane, c0, c1, b0, d0) &&
          covered(rest, plane, c0, c1, d1, b1)
        );
      }
      return false;
    };
    const hidden = (i: number) => {
      const plane = faces[i];
      for (let s = Math.floor(u0[i] / tile); s * tile < u1[i]; s++) {
        for (let t = Math.floor(v0[i] / tile); t * tile < v1[i]; t++) {
          const a0 = Math.max(u0[i], s * tile),
            a1 = Math.min(u1[i], (s + 1) * tile);
          const b0 = Math.max(v0[i], t * tile),
            b1 = Math.min(v1[i], (t + 1) * tile);
          if (!covered(heads[slot(plane, s, t)], plane, a0, a1, b0, b1)) return false;
        }
      }
      return true;
    };
    for (const i of square) if (hidden(i)) buried[i] |= bit;
  }
  for (let axis = 0; axis < 3; axis++) {
    mark(axis, low[axis], high[axis], 1 << (2 * axis));
    mark(axis, high[axis], low[axis], 2 << (2 * axis));
  }
  return buried;
}

// Collapse the faces marked in each instance's `buried` attribute. Blocks
// overlap by a hair, as corners snap to a subpixel grid and would otherwise
// leave pinholes where a long edge meets several short ones.
export function hideBuriedFaces(material: THREE.Material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader =
      "attribute float buried;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      vec3 blockSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      transformed += sign(position) * 0.004 / blockSize;
      int face = int(dot(abs(normal), vec3(0.5, 2.5, 4.5)) + 0.5 * dot(normal, vec3(1.0)) + 0.25);
      if (((int(buried) >> face) & 1) == 1) transformed = vec3(0.0);`,
      );
  };
  material.customProgramCacheKey = () => "voxel";
}
