import { boats } from "./boats";
import { fishingBoat } from "./fishing";
import { sledge } from "./field-hut";
import { beachedInflatable, expeditionShip, expeditionYacht } from "./polar-boats";
import { cart, flyingSleigh, sleigh } from "./village";
import type { Box } from "./voxels";

// Every vehicle, for the asset library and the limit on block size. Where a
// model includes more than the vehicle, such as the sleigh's team and driver,
// `vehicle` draws the part that the limit covers.
type Vehicle = { name: string; draw: (box: Box) => void; vehicle?: (box: Box) => void };
export const vehicles: Vehicle[] = [
  ...boats,
  { name: "Fishing boat", draw: (box: Box) => fishingBoat(box, 0, 0, 0, 0) },
  { name: "Expedition ship", draw: (box: Box) => expeditionShip(box, 0, 0, 0, 0) },
  { name: "Expedition yacht", draw: (box: Box) => expeditionYacht(box, 0, 0, 0, 0) },
  { name: "Inflatable", draw: (box: Box) => beachedInflatable(box, 0, 0, 0, 0) },
  { name: "Sledge", draw: sledge },
  { name: "Handcart", draw: cart },
  { name: "Sleigh and reindeer", draw: flyingSleigh, vehicle: sleigh },
];
