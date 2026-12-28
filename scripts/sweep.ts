// Every scene across a sweep of seeds, densities and dealt cards, for the
// scripts that check them.
import { createServer } from "vite";
import { terrainDensity } from "../src/density.ts";
import type { Generated } from "../src/landscape.ts";

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
  logLevel: "error",
});
export const load = (path: string) => server.ssrLoadModule(path);
const { scenes } = (await load("/src/scenes.ts")) as typeof import("../src/scenes.ts");
const { dailySeed } = (await load("/src/random.ts")) as typeof import("../src/random.ts");
const { decks } = (await load("/src/variety.ts")) as typeof import("../src/variety.ts");

const seeds = [dailySeed(new Date(2026, 10, 22)), ...Array.from({ length: 11 }, (_, i) => 1000 + i * 7919)];
// The default density across every seed, and in-between slider positions,
// where positions scaled by the density fall between terrain cells, on a few.
const sweeps: { density: number; seeds: number[]; dealt?: boolean }[] = [
  { density: 1, seeds },
  { density: 0.6, seeds: seeds.slice(0, 2) },
  { density: 0.8, seeds: seeds.slice(0, 2) },
  { density: 1, seeds: [1], dealt: true },
];

// Every layout with every feature a scene can be dealt, each on its own seed.
function combinations(scene: string) {
  const { plans, features } = decks[scene] ?? { plans: [], features: [] };
  return plans.flatMap(plan => features.map(feature => ({ plan, feature })));
}

// `SCENE=christmas,cliff` checks only the scenes named.
const only = process.env.SCENE?.split(",");
const checked = Object.entries(scenes).filter(([name]) => !only || only.includes(name));

// Generate each landscape and pass it to `inspect`, adding any that fail to
// generate to `failures`.
export async function sweep(failures: string[], inspect: (landscape: Generated, label: string, name: string) => void) {
  for (const { density, seeds, dealt } of sweeps) {
    for (const [name, scene] of checked) {
      const builds = dealt
        ? combinations(name).map((cards, i) => ({ seed: seeds[0] + i * 7919, cards }))
        : seeds.map(seed => ({ seed, cards: undefined }));
      for (const { seed, cards } of builds) {
        for (const model of dealt ? [false] : [false, true]) {
          const variant = `${cards ? ` ${cards.plan} ${cards.feature}` : ""}${density === 1 ? "" : ` density ${density}`}`;
          const label = `${name} seed ${seed} ${model ? "model" : "vista"}${variant}`;
          let landscape: Generated;
          try {
            landscape = scene.generate({ seed, model, density: terrainDensity(density), cards });
          } catch (error) {
            failures.push(`${label}: generation failed: ${error}`);
            continue;
          }
          inspect(landscape, label, name);
        }
      }
    }
  }
  await server.close();
}

// Print the failures and exit, or say what was checked.
export function report(failures: string[], passed: string) {
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
  const densities = [...new Set(sweeps.map(s => s.density))].join(", ");
  console.log(
    `${passed} in ${checked.length} scenes across ${seeds.length} seeds at densities ${densities}, and every layout with every feature.`,
  );
}
