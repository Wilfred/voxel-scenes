import * as THREE from "three";
import { palette } from "./palette";
import { cellNoise } from "./random";
import { voxelBatch, type VoxelBatch, type VoxelMesh } from "./voxels";

type WaterSheets = {
  tile: (x: number, z: number) => void;
  wall: (ax: number, az: number, bx: number, bz: number, bottom: number, top: number) => void;
  geometry: () => THREE.BufferGeometry;
};

// Flat and falling water surfaces built cell by cell, as triangle lists.
function waterSheets(): WaterSheets {
  const vertices: number[] = [];
  return {
    // The flat surface over one cell, at height zero.
    tile(x: number, z: number) {
      const l = x - 0.5,
        r = x + 0.5,
        b = z - 0.5,
        f = z + 0.5;
      // prettier-ignore
      vertices.push(l,0,b, l,0,f, r,0,b, r,0,b, l,0,f, r,0,f);
    },
    // A vertical sheet between two points, from `bottom` up to `top`.
    wall(ax: number, az: number, bx: number, bz: number, bottom: number, top: number) {
      // prettier-ignore
      vertices.push(ax,bottom,az, bx,bottom,bz, ax,top,az, bx,bottom,bz, bx,top,bz, ax,top,az);
    },
    geometry() {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geometry.computeVertexNormals();
      return geometry;
    },
  };
}

// Whitewater floats as translucent blocks over the water surfaces.
function foamMesh(spray: VoxelBatch): VoxelMesh {
  const foam = spray.buildMesh();
  foam.material.transparent = true;
  foam.material.opacity = 0.55;
  foam.material.depthWrite = false;
  foam.castShadow = false;
  foam.renderOrder = 2;
  return foam;
}

// Whitewater where water falls over a lip facing +z, from `top` to `foot`:
// two chunky strands per cell of uneven width and length, and a broad
// churned pad at the foot, optionally trailing a few loose blocks
// downstream. `noise` gives repeatable per-cell values, and `reach` the
// shortest strand and its spread as fractions of the drop.
function fallFoam(
  spray: VoxelBatch,
  x: number,
  faceZ: number,
  top: number,
  foot: number,
  noise: (k: number) => number,
  reach: [number, number],
  trail = false,
): void {
  for (const side of [-0.25, 0.25]) {
    const width = noise(side + 1) > 0.5 ? 0.5 : 0.25;
    const run = (top - foot) * (reach[0] + reach[1] * noise(side + 2));
    spray.box(x + side, top - run / 2, faceZ + 0.125, width, run, 0.25, palette.water.foam);
  }
  const pad = 0.75 + 0.5 * Math.round(noise(3));
  spray.box(x, foot + 0.125, faceZ + pad / 2, 1, 0.25, pad, palette.water.foam);
  if (!trail) return;
  for (let i = 0; i < 2; i++) {
    if (noise(4 + i) < 0.4) continue;
    spray.box(
      x + (noise(6 + i) - 0.5) * 0.75,
      foot + 0.125,
      faceZ + pad + 0.25 + i * 0.5,
      0.25,
      0.25,
      0.25,
      palette.water.foam,
    );
  }
}

type Landing = { reach: [number, number]; crest?: boolean; trail?: boolean };

type WaterLevels = {
  pool: (x: number, z: number, level: number) => void;
  fall: (x: number, z: number, dx: number, dz: number, top: number, foot: number, landing?: Landing) => void;
  surf: (x: number, z: number, level: number) => void;
  water: () => { height?: number; geometry: THREE.BufferGeometry }[];
  foam: () => VoxelMesh;
};

// Still water standing at flat levels, the sheets that fall between them,
// and the whitewater where they land or meet a shore, built cell by cell.
// `salt` keeps a scene's foam pattern its own, apart from its seeded
// sequences.
export function waterLevels(salt: number): WaterLevels {
  const levels = new Map<number, WaterSheets>();
  const falling = waterSheets();
  const spray = voxelBatch();
  return {
    // Still water over a cell at `level`.
    pool(x: number, z: number, level: number) {
      let sheet = levels.get(level);
      if (!sheet) levels.set(level, (sheet = waterSheets()));
      sheet.tile(x, z);
    },
    // Water falling over the face of a cell toward (`dx`, `dz`), from `top`
    // to `foot`. Where it lands in water it breaks white: an aerated
    // `crest` along the lip, broken where water slides over smoothly, and
    // on a fall facing the camera, strands of `reach` and a churned pad,
    // trailing downstream when asked.
    fall(x: number, z: number, dx: number, dz: number, top: number, foot: number, landing?: Landing) {
      const faceX = x + dx * 0.5,
        faceZ = z + dz * 0.5;
      falling.wall(faceX - dz * 0.5, faceZ + dx * 0.5, faceX + dz * 0.5, faceZ - dx * 0.5, foot, top);
      if (!landing) return;
      function noise(k: number) {
        return cellNoise(x, z, k, salt);
      }
      if (landing.crest && noise(0) > 0.25) {
        spray.box(
          faceX - dx * 0.125,
          top + 0.0625,
          faceZ - dz * 0.125,
          dz ? 1 : 0.25,
          0.25,
          dx ? 1 : 0.25,
          palette.water.foam,
        );
      }
      if (dz === 1) fallFoam(spray, x, faceZ, top, foot, noise, landing.reach, landing.trail);
    },
    // Surf breaking white over a cell of water at `level` beside the shore.
    surf(x: number, z: number, level: number) {
      if (cellNoise(x, z, 1, salt) >= 0.7) return;
      spray.box(x + (cellNoise(x, z, 2, salt) - 0.5) * 0.5, level + 0.05, z, 1, 0.1, 1, palette.water.foam);
    },
    // The still levels and falling sheets for a landscape's `water`.
    water() {
      return [
        ...Array.from(levels, ([height, sheet]) => ({ height, geometry: sheet.geometry() })),
        { geometry: falling.geometry() },
      ];
    },
    foam: () => foamMesh(spray),
  };
}
