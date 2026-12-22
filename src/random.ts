import murmurhash from "murmurhash";
import { uniformFloat64 } from "pure-rand/distribution/uniformFloat64";
import { mersenne } from "pure-rand/generator/mersenne";

// Values in [0, 1) from a Mersenne Twister, whose initialisation mixes the
// seed so that nearby seeds start far apart.
export function seededRandom(seed: number) {
  const generator = mersenne(seed);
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
  return murmurhash.v3(`${x},${z},${k},${salt}`) / 2 ** 32;
}
