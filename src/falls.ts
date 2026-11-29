import * as THREE from "three";
import { palette } from "./palette";
import type { voxelBatch } from "./voxels";

// Flat and falling water surfaces built cell by cell, as triangle lists.
export function waterSheets() {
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
export function foamMesh(spray: ReturnType<typeof voxelBatch>) {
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
export function fallFoam(
  spray: ReturnType<typeof voxelBatch>,
  x: number,
  faceZ: number,
  top: number,
  foot: number,
  noise: (k: number) => number,
  reach: [number, number],
  trail = false,
) {
  for (const side of [-0.25, 0.25]) {
    const width = noise(side + 1) > 0.5 ? 0.5 : 0.25;
    const run = (top - foot) * (reach[0] + reach[1] * noise(side + 2));
    spray.box(x + side, top - run / 2, faceZ + 0.125, width, run, 0.25, palette.water.foam);
  }
  const pad = 0.75 + 0.5 * Math.round(noise(3));
  spray.box(x, foot + 0.125, faceZ + pad / 2, 1, 0.25, pad, palette.water.froth);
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
      palette.water.froth,
    );
  }
}
