import * as THREE from "three";
import { roofLayers } from "./textures";

// Blocks are packed as nine numbers each: centre, size, colour, yaw and
// texture layer.
export const blockStride = 9;

// The upright box around a block, wherever it is turned.
export function blockBounds(blocks: ArrayLike<number>, at: number, bounds: THREE.Box3): THREE.Box3 {
  const cos = Math.abs(Math.cos(blocks[at + 7])),
    sin = Math.abs(Math.sin(blocks[at + 7]));
  const x = (blocks[at + 3] * cos + blocks[at + 5] * sin) / 2,
    y = blocks[at + 4] / 2,
    z = (blocks[at + 3] * sin + blocks[at + 5] * cos) / 2;
  bounds.min.set(blocks[at] - x, blocks[at + 1] - y, blocks[at + 2] - z);
  bounds.max.set(blocks[at] + x, blocks[at + 1] + y, blocks[at + 2] + z);
  return bounds;
}

// The upright box around a list of blocks.
export function blocksExtent(blocks: ArrayLike<number>): THREE.Box3 {
  const extent = new THREE.Box3(),
    block = new THREE.Box3();
  for (let at = 0; at < blocks.length; at += blockStride) extent.union(blockBounds(blocks, at, block));
  return extent;
}

// A rectangle on a face, as its extent along the face's two axes.
type Rect = [u0: number, u1: number, v0: number, v1: number];

// Find the parts of each block's faces that show, and pass them to `emit` in
// voxels. A face is hidden where it lies against or inside another
// block. Where blocks overlap and share a plane, the later one shows. Turned blocks show
// every face and hide nothing.
function exposedFaces(
  blocks: ArrayLike<number>,
  emit: (block: number, axis: number, side: number, plane: number, rect: Rect) => void,
): void {
  // Compare positions as whole 1024ths of a voxel, far finer than any block.
  const scale = 1024;
  const count = blocks.length / blockStride;
  const low = [0, 1, 2].map(() => new Int32Array(count));
  const high = [0, 1, 2].map(() => new Int32Array(count));
  const square: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = i * blockStride;
    if (blocks[at + 7] === 0) square.push(i);
    for (let axis = 0; axis < 3; axis++) {
      low[axis][i] = Math.round((blocks[at + axis] - blocks[at + 3 + axis] / 2) * scale);
      high[axis][i] = Math.round((blocks[at + axis] + blocks[at + 3 + axis] / 2) * scale);
    }
  }

  // Index blocks by the cubes of space they reach into, in linked lists from
  // a hash table. Lists can mix cubes, so readers check each block.
  const cube = 2 * scale;
  const heads = new Int32Array(2 ** Math.ceil(Math.log2(4 * count + 1))).fill(-1);
  function slot(x: number, y: number, z: number) {
    const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    return (h ^ (h >>> 15)) & (heads.length - 1);
  }
  const listed: number[] = [],
    next: number[] = [];
  const [x0, y0, z0] = low,
    [x1, y1, z1] = high;
  for (const i of square) {
    for (let x = Math.floor(x0[i] / cube); x * cube < x1[i]; x++) {
      for (let y = Math.floor(y0[i] / cube); y * cube < y1[i]; y++) {
        for (let z = Math.floor(z0[i] / cube); z * cube < z1[i]; z++) {
          const h = slot(x, y, z);
          next.push(heads[h]);
          heads[h] = listed.push(i) - 1;
        }
      }
    }
  }

  // The last face to consider each block, so one listed in several cubes is
  // considered once.
  const seen = new Int32Array(count).fill(-1);
  const cell = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3,
      v = (axis + 2) % 3;
    const [u0, u1, v0, v1] = [low[u], high[u], low[v], high[v]];
    const start = low[axis],
      end = high[axis];
    for (const i of square) {
      for (let side = 0; side < 2; side++) {
        const plane = side ? end[i] : start[i];
        const face = 6 * i + 2 * axis + side;
        let showing: Rect[] = [[u0[i], u1[i], v0[i], v1[i]]];
        // A plane between two cubes touches the blocks in both.
        for (cell[axis] = Math.floor((plane - 1) / cube); cell[axis] * cube <= plane; cell[axis]++) {
          for (cell[u] = Math.floor(u0[i] / cube); cell[u] * cube < u1[i]; cell[u]++) {
            for (cell[v] = Math.floor(v0[i] / cube); cell[v] * cube < v1[i]; cell[v]++) {
              let entry = heads[slot(cell[0], cell[1], cell[2])];
              for (; entry >= 0 && showing.length; entry = next[entry]) {
                const j = listed[entry];
                if (start[j] > plane || end[j] < plane || j === i) continue;
                if (u0[j] >= u1[i] || u1[j] <= u0[i] || v0[j] >= v1[i] || v1[j] <= v0[i]) continue;
                // Ending in the same plane from the same side.
                if ((side ? end[j] : start[j]) === plane && j < i) continue;
                if (seen[j] === face) continue;
                seen[j] = face;
                showing = showing.flatMap(rect => without(rect, u0[j], u1[j], v0[j], v1[j]));
              }
            }
          }
        }
        for (const [a, b, c, d] of showing)
          emit(i, axis, side, plane / scale, [a / scale, b / scale, c / scale, d / scale]);
      }
    }
  }

  for (let i = 0; i < count; i++) {
    const at = i * blockStride;
    if (blocks[at + 7] === 0) continue;
    for (let axis = 0; axis < 3; axis++) {
      const extent = [axis, (axis + 1) % 3, (axis + 2) % 3].map(a => {
        const half = blocks[at + 3 + a] / 2;
        return [blocks[at + a] - half, blocks[at + a] + half];
      });
      for (let side = 0; side < 2; side++) emit(i, axis, side, extent[0][side], [...extent[1], ...extent[2]] as Rect);
    }
  }
}

// What is left of a rectangle outside another, as up to four rectangles.
function without(rect: Rect, u0: number, u1: number, v0: number, v1: number): Rect[] {
  const [a0, a1, b0, b1] = rect;
  const c0 = Math.max(a0, u0),
    c1 = Math.min(a1, u1),
    d0 = Math.max(b0, v0),
    d1 = Math.min(b1, v1);
  if (c0 >= c1 || d0 >= d1) return [rect];
  const left: Rect[] = [];
  if (a0 < c0) left.push([a0, c0, b0, b1]);
  if (c1 < a1) left.push([c1, a1, b0, b1]);
  if (b0 < d0) left.push([c0, c1, b0, d0]);
  if (d1 < b1) left.push([c0, c1, d1, b1]);
  return left;
}

// Extend faces by a hair within their own planes, so they cross at corners and
// overlap elsewhere. Corners snap to a subpixel grid, which would otherwise
// leave pinholes where a long edge meets several short ones. This suits a
// landscape; a model seen closer needs less, or the hair shows.
const landscapeOverlap = 0.008;

// Build the visible surface of a list of blocks. Limit each geometry so even
// a software WebGL driver can draw dense landscapes, and so that they can all
// share one list of 16-bit indices. WebGL reserves the last index, 65535, to
// restart a primitive, so a full geometry stops a quad short of it.
export function surfaceGeometries(blocks: ArrayLike<number>, overlap = landscapeOverlap): THREE.BufferGeometry[] {
  const maxQuads = 16383;
  const geometries: THREE.BufferGeometry[] = [];
  const indices = new Uint16Array(6 * maxQuads);
  for (let i = 0; i < maxQuads; i++) {
    indices.set([4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3], 6 * i);
  }
  const index = new THREE.BufferAttribute(indices, 1);
  const positions = new Float32Array(12 * maxQuads);
  const normals = new Int8Array(16 * maxQuads);
  const colours = new Uint16Array(16 * maxQuads);
  const texturing = new Float32Array(12 * maxQuads);
  let quads = 0;
  // Turn the quads so far into a geometry.
  function flush() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions.slice(0, 12 * quads), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals.slice(0, 16 * quads), 4, true));
    geometry.setAttribute("color", new THREE.BufferAttribute(colours.slice(0, 16 * quads), 4, true));
    geometry.setAttribute("blockTexture", new THREE.BufferAttribute(texturing.slice(0, 12 * quads), 3));
    geometry.setIndex(index);
    geometry.setDrawRange(0, 6 * quads);
    geometries.push(geometry);
    quads = 0;
  }

  const tints = new Map<number, THREE.Color>();
  const corner = [0, 0, 0],
    normal = [0, 0, 0];
  exposedFaces(blocks, (block, axis, side, plane, [u0, u1, v0, v1]) => {
    if (quads === maxQuads) flush();
    const at = block * blockStride;
    const outward = side ? 1 : -1;
    const x = blocks[at],
      z = blocks[at + 2],
      hex = blocks[at + 6],
      yaw = blocks[at + 7];
    const cos = yaw ? Math.cos(yaw) : 1,
      sin = yaw ? Math.sin(yaw) : 0;
    normal[0] = normal[1] = normal[2] = 0;
    normal[axis] = 127 * outward;
    let tint = tints.get(hex);
    if (!tint) tints.set(hex, (tint = new THREE.Color(hex)));
    const layer = blocks[at + 8];
    // Lay textures level across the sides of a block. On the steps of a roof,
    // whose tops are long strips, lay the courses along the step.
    const sideways = axis === 1 && roofLayers.has(layer) && u1 - u0 > v1 - v0;
    const across = axis === 0 || sideways ? 2 : 0,
      up = axis !== 1 ? 1 : sideways ? 0 : 2;
    let vertex = 4 * quads++;
    // Anticlockwise seen from outside.
    for (const [s, t] of side ? anticlockwise : clockwise) {
      corner[axis] = plane;
      corner[(axis + 1) % 3] = s ? u1 + overlap : u0 - overlap;
      corner[(axis + 2) % 3] = t ? v1 + overlap : v0 - overlap;
      const dx = corner[0] - x,
        dz = corner[2] - z;
      positions[3 * vertex] = x + dx * cos + dz * sin;
      positions[3 * vertex + 1] = corner[1];
      positions[3 * vertex + 2] = z + dz * cos - dx * sin;
      normals[4 * vertex] = normal[0] * cos + normal[2] * sin;
      normals[4 * vertex + 1] = normal[1];
      normals[4 * vertex + 2] = normal[2] * cos - normal[0] * sin;
      colours[4 * vertex] = tint.r * 65535;
      colours[4 * vertex + 1] = tint.g * 65535;
      colours[4 * vertex + 2] = tint.b * 65535;
      colours[4 * vertex + 3] = 65535;
      texturing[3 * vertex] = corner[across];
      texturing[3 * vertex + 1] = corner[up];
      texturing[3 * vertex + 2] = layer;
      vertex++;
    }
  });
  // A model with no blocks still has one empty geometry.
  if (quads || !geometries.length) flush();
  return geometries;
}

const anticlockwise = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const clockwise = [...anticlockwise].reverse();
