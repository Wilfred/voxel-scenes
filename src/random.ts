import { uniformFloat64 } from "pure-rand/distribution/uniformFloat64";
import { xoroshiro128plus } from "pure-rand/generator/xoroshiro128plus";

// Values in [0, 1) from a seeded xoroshiro128+ generator.
export function seededRandom(seed: number) {
  const generator = xoroshiro128plus(seed);
  return () => uniformFloat64(generator);
}

// Separate streams keep wildlife, boats and gulls in flight from disturbing
// the landscape, and each other, when one of them changes.
export const wildlifeRandom = (seed: number) => seededRandom(seed ^ 0x67ab39);
export const harbourRandom = (seed: number) => seededRandom(seed ^ 0x3c6ef372);

// A repeatable value in [0, 1) for one cell, for per-cell variation such as
// foam that should leave the seeded sequences alone. `k` picks one of
// several independent values for the same cell.
export function cellNoise(x: number, z: number, k: number, salt: number) {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719 + salt) * 43758.5453;
  return v - Math.floor(v);
}
