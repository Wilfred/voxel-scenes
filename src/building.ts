import { palette } from "./palette";
import { voxel } from "./scale";
import type { Box } from "./voxels";

export function voxelBlocks(box: Box) {
  return (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
    box((x + w / 2) * voxel, (y + h / 2) * voxel, (z + d / 2) * voxel, w * voxel, h * voxel, d * voxel, color);
  };
}

// An octagonal drum `half` voxels from its centre to each face, its
// corners cut back by `cut` voxels.
export function drum(
  block: ReturnType<typeof voxelBlocks>,
  y: number,
  h: number,
  half: number,
  color: number,
  cut = 1,
) {
  block(-half, y, -half + cut, 2 * half, h, 2 * half - 2 * cut, color);
  block(-half + cut, y, -half, 2 * half - 2 * cut, h, 2 * half, color);
}

// The opening replaces the outer wall voxel. A half-voxel reveal catches
// light under the head and along the jambs, even in a small facade.
export function casement(
  block: ReturnType<typeof voxelBlocks>,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  surround: number,
) {
  const trim = 0.5;
  block(x, y, z, width, trim, 1, surround);
  block(x, y + height - trim, z, width, trim, 1, surround);
  const bottom = y + trim,
    clear = height - 2 * trim;
  block(x, bottom, z, trim, clear, 1, surround);
  block(x + width - trim, bottom, z, trim, clear, 1, surround);
  block(x + trim, bottom, z, width - 2 * trim, clear, trim, palette.cottage.glass);
  if (width >= 4) block(x + Math.floor(width - trim) / 2, bottom, z + trim, trim, clear, trim, surround);
}

export type Roof = "gable" | "hip" | "saltbox";

export function pitchedRoof(
  block: ReturnType<typeof voxelBlocks>,
  shape: Roof,
  halfWidth: number,
  halfDepth: number,
  eaves: number,
  tiers: number,
  endWall: number,
) {
  for (let i = 0; i < tiers; i++) {
    const inset = shape === "hip" ? i : 0;
    const back = -halfDepth + (shape === "saltbox" ? Math.floor(i / 2) : i);
    const length = halfDepth - i - back;
    const width = 2 * (halfWidth - inset);
    // Leave the gable ends in the wall material beneath the top layer.
    if (shape === "hip" || length <= 2 || i + 1 === tiers) {
      block(-halfWidth + inset, eaves + i, back, width, 1, length, palette.cottage.tile);
    } else {
      block(-halfWidth, eaves + i, back, width, 1, 1, palette.cottage.tile);
      block(-halfWidth, eaves + i, back + length - 1, width, 1, 1, palette.cottage.tile);
      block(-halfWidth + 1, eaves + i, back + 1, width - 2, 1, length - 2, endWall);
    }
  }
}
