// Generate each scene across a sweep of seeds and check that it builds and
// that its paths can be walked. Run with `npm run check:scenes` (add `--hash`
// to print a fingerprint of every landscape, for confirming a refactor changes
// nothing). `check-limits.ts` checks colours and block sizes.
import { createHash } from "node:crypto";
import { load, report, sweep } from "./sweep.ts";

const { blockStride } = (await load("/src/surface.ts")) as typeof import("../src/surface.ts");
const { VoxelMesh } = (await load("/src/voxels.ts")) as typeof import("../src/voxels.ts");

const hashOnly = process.argv.includes("--hash");
const failures: string[] = [];

await sweep(failures, (landscape, label) => {
  const { blocks } = landscape.mesh;
  if (hashOnly) {
    // Fingerprint the foam, lights and water surfaces too.
    const hash = createHash("sha256").update(new Float64Array(blocks));
    for (const extra of landscape.extras ?? [])
      if (extra instanceof VoxelMesh) hash.update(new Float64Array(extra.blocks));
    for (const { geometry, height } of landscape.water ?? []) {
      hash.update(new Float64Array([height ?? 0]));
      hash.update(new Float64Array(geometry.getAttribute("position").array));
    }
    console.log(label, blocks.length / blockStride, hash.digest("hex").slice(0, 16));
    return;
  }
  const broken = blocks.findIndex(measure => !Number.isFinite(measure));
  if (broken >= 0) failures.push(`${label}: block ${Math.floor(broken / blockStride)} has a non-finite measure`);
  // Walkers climb at most one terrain layer between neighbouring treads.
  for (const route of landscape.routes) {
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1],
        b = route[i];
      const step = Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
      if (step > 1 || Math.abs(a.y - b.y) > 0.5) {
        failures.push(`${label}: route jumps from (${a.x}, ${a.y}, ${a.z}) to (${b.x}, ${b.y}, ${b.z})`);
        break;
      }
    }
  }
});
if (!hashOnly || failures.length) report(failures, "Paths can be walked");
