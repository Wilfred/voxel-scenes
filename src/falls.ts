import * as THREE from "three";
import { palette } from "./palette";
import { cellNoise } from "./random";
import { voxelBatch, type VoxelBatch, type VoxelMesh } from "./voxels";
import { plot } from "./cells";

type WaterSheets = {
  tile: (x: number, z: number) => void;
  wall: (ax: number, az: number, bx: number, bz: number, bottom: number, top: number) => void;
  geometry: () => THREE.BufferGeometry;
};

// Flat and falling water surfaces built block by block, as triangle lists.
function waterSheets(): WaterSheets {
  const vertices: number[] = [];
  const half = 0.5;
  return {
    // The flat surface over one block, at height zero.
    tile(x: number, z: number) {
      const l = x - half,
        r = x + half,
        b = z - half,
        f = z + half;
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
// a chunky strand per block of uneven width and length, and a broad
// churned pad at the foot, optionally trailing a few loose blocks
// downstream. `noise` gives repeatable per-block values, and `reach` the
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
  const width = noise(1) > 0.5 ? 1 : 0.5;
  const run = (top - foot) * (reach[0] + reach[1] * noise(2));
  spray.box(x, top - run / 2, faceZ + 0.25, width, run, 0.5, palette.water.foam);
  const pad = 1.5 + Math.round(noise(3));
  spray.box(x, foot + 0.25, faceZ + pad / 2, 1, 0.5, pad, palette.water.foam);
  if (!trail || noise(4) < 0.4) return;
  const away = noise(5) < 0.5 ? 0.5 : 1.5;
  spray.box(x + (noise(6) - 0.5) * 0.5, foot + 0.25, faceZ + pad + away, 0.5, 0.5, 0.5, palette.water.foam);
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
// and the whitewater where they land or meet a shore, built block by block.
// `salt` keeps a scene's foam pattern its own, apart from its seeded
// sequences.
export function waterLevels(salt: number): WaterLevels {
  const levels = new Map<number, WaterSheets>();
  const falling = waterSheets();
  const spray = voxelBatch();
  return {
    // Still water over a block at `level`.
    pool(x: number, z: number, level: number) {
      let sheet = levels.get(level);
      if (!sheet) levels.set(level, (sheet = waterSheets()));
      sheet.tile(x, z);
    },
    // Water falling over the face of a block toward (`dx`, `dz`), from `top`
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
        return cellNoise(x / plot, z / plot, k, salt);
      }
      if (landing.crest && noise(0) > 0.25) {
        spray.box(
          faceX - dx * 0.25,
          top + 0.125,
          faceZ - dz * 0.25,
          dz ? 1 : 0.5,
          0.5,
          dx ? 1 : 0.5,
          palette.water.foam,
        );
      }
      if (dz === 1) fallFoam(spray, x, faceZ, top, foot, noise, landing.reach, landing.trail);
    },
    // Surf breaking white over a block of water at `level` beside the shore.
    surf(x: number, z: number, level: number) {
      if (cellNoise(x / plot, z / plot, 1, salt) >= 0.7) return;
      spray.box(
        x + (cellNoise(x / plot, z / plot, 2, salt) - 0.5) * 0.5,
        level + 0.1,
        z,
        1,
        0.2,
        1,
        palette.water.foam,
      );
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
