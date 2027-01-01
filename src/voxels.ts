import * as THREE from "three";
import { surfaceGeometries } from "./surface";
import { textureBlocks, textureLayer, type TextureName } from "./textures";

export type Box = (
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  color: number,
  yaw?: number,
  // The texture, where the colour alone does not settle it.
  texture?: TextureName,
) => void;

// Place a model at a point, turned by `turn` quarter turns (or one for true).
// Each quarter turn takes the model's +x facing to -z.
export function at(box: Box, x: number, y: number, z: number, turn: boolean | number = false): Box {
  const quarter = turn === true ? 1 : turn === false ? 0 : ((turn % 4) + 4) % 4;
  return (a, b, c, w, h, d, color, yaw = 0, texture) => {
    const [px, pz] = [
      [a, c],
      [c, -a],
      [-a, -c],
      [-c, a],
    ][quarter];
    box(x + px, y + b, z + pz, w, h, d, color, yaw + (quarter * Math.PI) / 2, texture);
  };
}

// Place a model at a point, turned by any `heading` about the vertical, with
// its +x facing toward (cos heading, -sin heading).
export function turned(box: Box, x: number, y: number, z: number, heading: number): Box {
  const cos = Math.cos(heading),
    sin = Math.sin(heading);
  return (a, b, c, w, h, d, color, _, texture) =>
    box(x + a * cos + c * sin, y + b, z + c * cos - a * sin, w, h, d, color, heading, texture);
}

// Place a model whose front faces +z so that it faces along an axis-aligned
// direction instead, swapping block widths and depths rather than turning
// them, so every block stays on the terrain grid.
export function facing(box: Box, x: number, y: number, z: number, forwardX: number, forwardZ: number): Box {
  const sideX = forwardZ,
    sideZ = -forwardX;
  return (a, b, c, w, h, d, color, _, texture) =>
    box(
      x + (a * sideX + c * forwardX),
      y + b,
      z + (a * sideZ + c * forwardZ),
      forwardX ? d : w,
      h,
      forwardX ? w : d,
      color,
      0,
      texture,
    );
}

export type Lattice = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number) => void;

// Lay out a small model on its own lattice of `size`-sized cells, giving the
// opposite corners of each block in cells. One lattice keeps one detail scale.
export function lattice(box: Box, size: number): Lattice {
  return (x0, y0, z0, x1, y1, z1, color) =>
    box(
      ((x0 + x1) / 2) * size,
      ((y0 + y1) / 2) * size,
      ((z0 + z1) / 2) * size,
      (x1 - x0) * size,
      (y1 - y0) * size,
      (z1 - z0) * size,
      color,
    );
}

// The visible surface of a list of blocks, drawn in one or more parts, the
// first of which is the mesh itself. Disposing its geometry disposes them all.
export class VoxelMesh extends THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
  // The blocks as drawn, nine numbers each (see surface.ts).
  readonly blocks: readonly number[];
  constructor(blocks: readonly number[], overlap?: number) {
    const [first, ...rest] = surfaceGeometries(blocks, overlap);
    // Cast shadows from the sides facing the sun. Cast from the far sides, a
    // step's shadow starts a little way off, leaving a bright line at its foot.
    super(first, new THREE.MeshLambertMaterial({ vertexColors: true, shadowSide: THREE.FrontSide }));
    textureBlocks(this.material);
    this.blocks = blocks;
    this.castShadow = this.receiveShadow = true;
    for (const geometry of rest) {
      const part = new THREE.Mesh(geometry, this.material);
      part.castShadow = part.receiveShadow = true;
      this.add(part);
      first.addEventListener("dispose", () => geometry.dispose());
    }
  }
}

export type VoxelBatch = {
  box: Box;
  terrainLayer: () => Box;
  buildMesh: (overlap?: number) => VoxelMesh;
  blocks: number[];
};

export function voxelBatch(): VoxelBatch {
  // Store nine numbers per box; build the surface only once.
  const blocks: number[] = [];
  function box(...[x, y, z, w, h, d, color, yaw = 0, texture]: Parameters<Box>) {
    blocks.push(x, y, z, w, h, d, color, yaw, textureLayer(color, w, h, d, texture));
  }
  // A contiguous run of identical columns has the same silhouette and shading.
  // Each colour keeps one texture within a layer.
  function terrainLayer(): Box {
    let last = -1;
    return (x, y, z, w, h, d, color, _, texture) => {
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
        box(x, y, z, w, h, d, color, 0, texture);
      }
    };
  }
  function buildMesh(overlap?: number) {
    return new VoxelMesh(blocks, overlap);
  }
  return { box, terrainLayer, buildMesh, blocks };
}

// Boxes drawn unlit and casting no shadow, so lamps and fairy lights shine
// at dusk whatever the lighting.
export function glowBatch(): { box: Box; buildMesh: () => VoxelMesh } {
  const { box, buildMesh } = voxelBatch();
  return {
    box,
    buildMesh() {
      const mesh = buildMesh();
      const shine = new THREE.MeshBasicMaterial({ vertexColors: true });
      mesh.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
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
