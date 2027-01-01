import * as THREE from "three";
import { drum, quarterBlocks } from "./building";
import { assetColours as a, palette as p } from "./palette";
import { quarterVoxel } from "./scale";
import { at, type Box } from "./voxels";

// Where the windshaft meets the sails, in front of the hub.
const hub = 29;
export const windmillHub = new THREE.Vector3(0, hub * quarterVoxel, 6.5 * quarterVoxel);

// A whitewashed tower mill fourteen metres to the cap, standing clear of the
// woods, with a timber reefing stage above the door. It faces +z, with the
// door and the sails on that side. The sails are drawn apart by
// windmillSails, so they can turn.
export function windmill(box: Box): void {
  const block = quarterBlocks(box);
  block(-6, -4, -6, 12, 4, 12, p.stone);
  const wall = p.white;
  drum(block, 0, 10, 5.5, wall, 1, [{ pattern: "...DDD...", y: 0 }]);
  drum(block, 10, 9, 5, wall, 1, [{ pattern: "...WW...", y: 3.5 }]);
  drum(block, 19, 9, 4.5, wall, 1, [{ pattern: "...W...", y: 2.5 }]);
  // The stage the miller walks round to set the sails.
  drum(block, 10, 0.5, 7.5, p.wood, 2);
  // A stone hood over the door.
  block(-2, 4, 5.5, 4, 0.5, 0.5, p.stone);
  // A boat-shaped cap of tile.
  block(-4.5, 28, -4, 9, 1, 8, p.terracotta, "tiles");
  block(-3.5, 29, -4.5, 7, 1, 9, p.terracotta, "tiles");
  block(-2.5, 30, -4, 5, 1, 8, p.terracotta, "tiles");
  block(-1.5, 31, -3, 3, 1, 6, p.terracotta, "tiles");
  // The windshaft carries the hub out in front of the cap.
  block(-1, hub - 1, 4.5, 2, 2, 2, p.wood);
}

// Four sails in a cross about the windshaft at the origin, in front of the
// hub. Each sail is a timber stock with a canvas panel on its trailing side,
// edged in timber, as the sails turn clockwise seen from the front. They
// sweep about eighteen metres, clear of the stage.
export function windmillSails(box: Box): void {
  const block = quarterBlocks(box);
  const length = 17,
    width = 4;
  for (const [dx, dy] of [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ]) {
    const [sx, sy] = [-dy, dx];
    for (let i = 1; i <= length; i++) {
      const [x, y] = [dx * i, dy * i];
      block(x - 0.5, y - 0.5, 0, 1, 1, 0.5, p.wood);
      if (i < 3) continue;
      for (let j = 1; j <= width; j++) {
        const edge = j === width || ((i === 3 || i === length) && j > 1);
        block(x + j * sx - 0.5, y + j * sy - 0.5, 0, 1, 1, 0.5, edge ? p.wood : a.cloth.canvas);
      }
    }
  }
}

// The mill with its sails at rest in a cross.
export function windmillAtRest(box: Box): void {
  windmill(box);
  windmillSails(at(box, windmillHub.x, windmillHub.y, windmillHub.z));
}
