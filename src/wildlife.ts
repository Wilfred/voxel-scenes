import type { Cell } from "./cells";
import { cameraSide } from "./framing";
import { weightedSite, type Field, type Search } from "./sites";
import type { Box } from "./voxels";
import { waterfowl } from "./waterbirds";
import { toPlot } from "./cells";

// Choose where a group of animals gathers: a site in `area` weighted by its
// `habitat` score, by how squarely it lies on the opening camera's side of
// the focus and by nearness to the focus, falling to half at `reach`, so the
// animals show in the frame. A habitat of zero rules a site out.
export function gatheringSite(
  area: Search,
  focus: Cell,
  facade: number,
  reach: number,
  habitat: Field,
  random: () => number,
): Cell | undefined {
  const side = cameraSide(facade, focus, 0.3);
  return weightedSite(
    toPlot(area.left),
    toPlot(area.right),
    toPlot(area.back),
    toPlot(area.front),
    2,
    (x, z) => {
      const score = habitat(x, z);
      if (score <= 0) return 0;
      const near = Math.hypot(x - focus.x, z - focus.z) / reach;
      return (score * (0.05 + side(x, z))) / (1 + near * near);
    },
    random,
  );
}

// Headings for a herd: the first animal faces any way, and the rest stand
// within a quarter turn of it, as grazing animals drift along together.
export function herdHeadings(random: () => number): () => number {
  let lead: number | undefined;
  return () => {
    const draw = random();
    if (lead === undefined) return (lead = draw * 2 * Math.PI);
    return lead + (draw - 0.5) * Math.PI;
  };
}

// Float `groups` of ducks on open water, each group gathering well apart
// from the others.
export function ducksOnWater(
  box: Box,
  groups: number,
  area: Search,
  focus: Cell,
  facade: number,
  reach: number,
  depth: Field,
  random: () => number,
): void {
  const placed: Cell[] = [];
  for (let i = 0; i < groups; i++) {
    function open(x: number, z: number) {
      return depth(x, z) >= 1 && placed.every(p => Math.hypot(x - p.x, z - p.z) > 16) ? 1 : 0;
    }
    const site = gatheringSite(area, focus, facade, reach, open, random);
    if (!site) return;
    placed.push(site);
    waterfowl(box, site.x, site.z, random() * 2 * Math.PI, depth, random);
  }
}
