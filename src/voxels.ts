import * as THREE from "three";
import { buriedFaces, hideBuriedFaces } from "./buried-faces";

export type Box = (
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  color: number,
  yaw?: number,
) => void;

// Place a model at a point, turned by `turn` quarter turns (or one for true).
// Each quarter turn takes the model's +x facing to -z.
export function at(box: Box, x: number, y: number, z: number, turn: boolean | number = false): Box {
  const quarter = turn === true ? 1 : turn === false ? 0 : ((turn % 4) + 4) % 4;
  return (a, b, c, w, h, d, color, yaw = 0) => {
    const [px, pz] = [
      [a, c],
      [c, -a],
      [-a, -c],
      [-c, a],
    ][quarter];
    box(x + px, y + b, z + pz, w, h, d, color, yaw + (quarter * Math.PI) / 2);
  };
}

// Place a model at a point, turned by any `heading` about the vertical, with
// its +x facing toward (cos heading, -sin heading).
export function turned(box: Box, x: number, y: number, z: number, heading: number): Box {
  const cos = Math.cos(heading),
    sin = Math.sin(heading);
  return (a, b, c, w, h, d, color) => box(x + a * cos + c * sin, y + b, z + c * cos - a * sin, w, h, d, color, heading);
}

// Place a model whose front faces +z so that it faces along an axis-aligned
// direction instead, swapping block widths and depths rather than turning
// them, so every block stays on the terrain grid.
export function facing(box: Box, x: number, y: number, z: number, forwardX: number, forwardZ: number): Box {
  const sideX = forwardZ,
    sideZ = -forwardX;
  return (a, b, c, w, h, d, color) =>
    box(
      x + (a * sideX + c * forwardX),
      y + b,
      z + (a * sideZ + c * forwardZ),
      forwardX ? d : w,
      h,
      forwardX ? w : d,
      color,
    );
}

// Lay out a small model on its own lattice of `unit`-sized cells, giving the
// opposite corners of each block in cells. One lattice keeps one detail scale.
export function lattice(box: Box, unit: number) {
  return (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number) =>
    box(
      ((x0 + x1) / 2) * unit,
      ((y0 + y1) / 2) * unit,
      ((z0 + z1) / 2) * unit,
      (x1 - x0) * unit,
      (y1 - y0) * unit,
      (z1 - z0) * unit,
      color,
    );
}

export type VoxelMesh = THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>;

export function voxelBatch() {
  // Store eight numbers per box; build GPU transforms only once at upload.
  const blocks: number[] = [];
  const box: Box = (x, y, z, w, h, d, color, yaw = 0) => {
    blocks.push(x, y, z, w, h, d, color, yaw);
  };
  // A contiguous run of identical columns has the same silhouette and shading.
  function terrainLayer(): Box {
    let last = -1;
    return (x, y, z, w, h, d, color) => {
      if (
        last >= 0 &&
        blocks[last + 1] === y &&
        blocks[last + 2] === z &&
        blocks[last + 4] === h &&
        blocks[last + 5] === d &&
        blocks[last + 6] === color &&
        blocks[last] + blocks[last + 3] / 2 === x - w / 2
      ) {
        blocks[last] += w / 2;
        blocks[last + 3] += w;
      } else {
        last = blocks.length;
        box(x, y, z, w, h, d, color);
      }
    };
  }
  function buildMesh(): VoxelMesh {
    const material = new THREE.MeshLambertMaterial();
    hideBuriedFaces(material);
    const buried = buriedFaces(blocks);
    // Limit each draw so even a software WebGL driver can render dense landscapes.
    const batchSize = 8192;
    const count = blocks.length / 8;
    const batchFrom = (start: number) => {
      const size = Math.min(batchSize, count - start);
      const geometry = new THREE.BoxGeometry();
      geometry.setAttribute("buried", new THREE.InstancedBufferAttribute(buried.subarray(start, start + size), 1));
      return new THREE.InstancedMesh(geometry, material, size);
    };
    const mesh = batchFrom(0);
    let batch = mesh;
    const tint = new THREE.Color(),
      matrix = new THREE.Matrix4(),
      rotation = new THREE.Matrix4();
    for (let i = 0; i < blocks.length; i += 8) {
      const index = (i / 8) % batchSize;
      if (index === 0 && i > 0) {
        const next = batchFrom(i / 8);
        next.castShadow = next.receiveShadow = true;
        mesh.add(next);
        mesh.addEventListener("dispose", () => next.dispose());
        batch = next;
      }
      matrix.makeScale(blocks[i + 3], blocks[i + 4], blocks[i + 5]);
      if (blocks[i + 7]) matrix.premultiply(rotation.makeRotationY(blocks[i + 7]));
      batch.setMatrixAt(index, matrix.setPosition(blocks[i], blocks[i + 1], blocks[i + 2]));
      batch.setColorAt(index, tint.setHex(blocks[i + 6]));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
  return { box, terrainLayer, buildMesh };
}

// Boxes drawn unlit and casting no shadow, so lamps and fairy lights shine
// at dusk whatever the lighting.
export function glowBatch() {
  const { box, buildMesh } = voxelBatch();
  return {
    box,
    buildMesh() {
      const mesh = buildMesh();
      const shine = new THREE.MeshBasicMaterial();
      mesh.traverse(part => {
        if (!(part instanceof THREE.InstancedMesh)) return;
        part.material = shine;
        part.castShadow = part.receiveShadow = false;
      });
      return mesh;
    },
  };
}

// Build a model as its own mesh about a pivot, so it can turn there.
export function pivotMesh(draw: (box: Box) => void, pivot: THREE.Vector3): VoxelMesh {
  const { box, buildMesh } = voxelBatch();
  draw(box);
  const mesh = buildMesh();
  mesh.position.copy(pivot);
  return mesh;
}
