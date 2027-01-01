import * as THREE from "three";
import { blockBounds, blocksExtent, blockStride } from "./surface";
import type { VoxelMesh } from "./voxels";

const voxelTrace = `
      uniform highp sampler3D occupancy;
      uniform vec3 volumeOrigin;
      uniform float cellSize;
      float voxelHitDistance(vec3 start, vec3 dir, float reach) {
        vec3 pos = (start - volumeOrigin) / cellSize;
        ivec3 tile = ivec3(floor(pos)), size = textureSize(occupancy, 0);
        ivec3 stepDir = ivec3(sign(dir));
        vec3 delta = 1.0 / max(abs(dir), vec3(0.00001));
        vec3 edge = mix(fract(pos), 1.0-fract(pos), step(vec3(0.0), dir)) * delta;
        float t = 0.0;
        // Cells round surfaces to the nearest cell, so a ray can start just
        // inside one. Let it out within a cell's length before it can hit.
        bool outside = false;
        for (int i = 0; i < 80; i++) {
          if (any(lessThan(tile,ivec3(0))) || any(greaterThanEqual(tile,size)) || t*cellSize > reach) break;
          if (texelFetch(occupancy,tile,0).r == 0.0) outside = true;
          else if (outside) return t*cellSize;
          else if (t > 1.0) return 0.0;
          if (edge.x <= edge.y && edge.x <= edge.z) { t=edge.x; edge.x+=delta.x; tile.x+=stepDir.x; }
          else if (edge.y <= edge.z) { t=edge.y; edge.y+=delta.y; tile.y+=stepDir.y; }
          else { t=edge.z; edge.z+=delta.z; tile.z+=stepDir.z; }
        }
        return reach;
      }
`;

// Cover every block with one occupancy volume. Landscapes keep a
// cell no finer than half their density, coarsening further when
// the landscape would exceed the largest volume the GPU accepts. Thin details
// smaller than a cell keep their ordinary raster lighting.
export function contactRays({ blocks, material }: VoxelMesh, density?: number, maxCells = 256): () => void {
  const bounds = blocksExtent(blocks),
    block = new THREE.Box3();
  const extent = bounds.getSize(new THREE.Vector3());
  const cell =
    density === undefined
      ? Math.max(1 / 32, extent.length() / 48)
      : Math.max(0.25, density / 2, (Math.max(extent.x, extent.y, extent.z) + 4) / (maxCells - 4));
  const width = Math.ceil(extent.x / cell) + 4;
  const height = Math.ceil(extent.y / cell) + 4;
  const depth = Math.ceil(extent.z / cell) + 4;
  const origin = bounds.min.clone().addScalar(-2 * cell);
  const mask = new Uint8Array(width * height * depth);
  // The first cell whose centre lies at or past a coordinate.
  function cellFrom(value: number, start: number) {
    return Math.max(0, Math.ceil((value - start) / cell - 0.5));
  }
  for (let at = 0; at < blocks.length; at += blockStride) {
    const { min, max } = blockBounds(blocks, at, block);
    const left = cellFrom(min.x, origin.x),
      right = cellFrom(max.x, origin.x);
    const back = cellFrom(min.z, origin.z),
      front = cellFrom(max.z, origin.z),
      top = cellFrom(max.y, origin.y);
    for (let row = cellFrom(min.y, origin.y); row < top; row++) {
      for (let slice = back; slice < front; slice++) {
        const offset = width * (row + height * slice);
        mask.fill(255, offset + left, offset + right);
      }
    }
  }
  const volume = new THREE.Data3DTexture(mask, width, height, depth);
  volume.format = THREE.RedFormat;
  volume.needsUpdate = true;
  const uniforms = {
    occupancy: { value: volume },
    volumeOrigin: { value: origin },
    cellSize: { value: cell },
  };
  const { onBeforeCompile, customProgramCacheKey } = material;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const varyings = "varying vec3 rayPos; varying vec3 rayNormal;\n";
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      rayPos = (modelMatrix * vec4(position, 1.0)).xyz;
      rayNormal = normalize(mat3(modelMatrix) * normal);`,
      );
    shader.fragmentShader =
      varyings +
      voxelTrace +
      `
      float visibility(vec3 start, vec3 dir) {
        return smoothstep(0.0, 3.5, voxelHitDistance(start, dir, 3.5));
      }
    ` +
      shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `
      #include <lights_fragment_end>
      vec3 n = normalize(rayNormal);
      vec3 u = normalize(cross(n, abs(n.y)<0.8 ? vec3(0,1,0) : vec3(1,0,0)));
      vec3 v = cross(n,u);
      vec3 start = rayPos + n * (0.52 * cellSize);
      float open = visibility(start, normalize(n+1.3*u+0.4*v)) + visibility(start, normalize(n-1.3*u-0.4*v))
                 + visibility(start, normalize(n+1.3*v-0.4*u)) + visibility(start, normalize(n-1.3*v+0.4*u));
      reflectedLight.indirectDiffuse *= mix(0.38, 1.0, open*0.25);`,
      );
  };
  material.customProgramCacheKey = () => key + "-contact-rays";
  material.needsUpdate = true;
  return () => {
    material.onBeforeCompile = onBeforeCompile;
    material.customProgramCacheKey = customProgramCacheKey;
    material.needsUpdate = true;
    volume.dispose();
  };
}
