import type { Cell } from "./cells";

export type Clearings = {
  add: (test: (x: number, z: number) => boolean) => void;
  circle: (centre: Cell, radius: number) => void;
  covers: (x: number, z: number) => boolean;
};

// The ground a scene keeps clear of trees and shrubs. Each feature adds its
// footprint, with whatever margin it needs, where it is placed, so a new
// feature only has to register itself to keep the woodland out.
export function clearings(): Clearings {
  const tests: ((x: number, z: number) => boolean)[] = [];
  return {
    add(test: (x: number, z: number) => boolean) {
      tests.push(test);
    },
    // Keep clear within `radius` of a point.
    circle(centre: Cell, radius: number) {
      tests.push((x, z) => Math.hypot(x - centre.x, z - centre.z) < radius);
    },
    covers(x: number, z: number) {
      return tests.some(test => test(x, z));
    },
  };
}
