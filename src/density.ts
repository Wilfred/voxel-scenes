// Scenes are laid out in voxels at a density of 1, and their land scales up
// with the density. The 1× setting uses a density of 1.25.
export function terrainDensity(multiplier: number): number {
  return multiplier * 1.25;
}
