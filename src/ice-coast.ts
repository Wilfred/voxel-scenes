import { MathUtils } from "three";

const { smoothstep } = MathUtils;

// A hill, by its summit, the reach of its slopes and its height.
type Peak = { x: number; z: number; r: number; top: number; phase: number };

// The left, right, back and front of a stretch of water, in voxels.
export type Area = [number, number, number, number];

// The lie of an Antarctic coast, in voxels with the open sea toward +v.
export type IceCoast = {
  // Distance inland, negative at sea.
  coast: (u: number, v: number) => number;
  // Ice that flows to the sea and breaks off there, by the distance outside
  // its margin, negative on the ice, the way upstream from its front, and how
  // far across it a point lies, from 0 in the middle to 1 at the sides. `rise`
  // scales how it climbs inland from the height of its front.
  ice?: {
    beside: (u: number, v: number) => number;
    upstream: (v: number) => number;
    across: (u: number, v: number) => number;
    front: number;
    rise: number;
    crevassed: boolean;
  };
  peaks: Peak[];
  // Scales the hills down toward the open sea.
  taper: (u: number) => number;
  // Whether the sea has frozen into plates of pack ice, rather than carrying
  // loose floes.
  packed?: boolean;
  // The islet in front of the coast: its half-length, half-width and hump.
  islet: { a: number; b: number; hump: number };
  // The bergs that shape the view, by size, height and where they drift.
  bergs: { size: number; top: number; area: Area }[];
};

export function plannedIceCoast(plan: string, random: () => number): IceCoast {
  function between(a: number, b: number) {
    return a + random() * (b - a);
  }
  const wander = random() * Math.PI * 2;
  function wave(u: number, length: number) {
    return Math.sin(u / length + wander);
  }
  function peak(x: number, z: number, r: number, top: number): Peak {
    return { x, z, r, top, phase: random() * 7 };
  }
  function skyline(from: number, to: number) {
    const peaks: Peak[] = [];
    for (let u = from; u <= to; u += 64)
      peaks.push(peak(u + between(-18, 18), between(-196, -156), between(52, 68), between(32, 50)));
    return peaks;
  }
  // Land on the right falls away to open sea.
  function openSea(u: number, from: number, to: number) {
    return 220 * smoothstep(u, from, to);
  }

  if (plan === "fjord") {
    // The sea runs back between two low ranges, along the line of the opening
    // view, to a glacier in the haze at its head.
    const head = between(-132, -116);
    function middle(v: number) {
      return -38 + 0.42 * (v + 40) + 6 * wave(v, 26);
    }
    function half(v: number) {
      return 16 + 28 * smoothstep(v, -84, -30);
    }
    function beside(u: number, v: number) {
      return Math.abs(u - middle(v)) - half(v);
    }
    function upstream(v: number) {
      return Math.max(0, head - v);
    }
    function mouth(u: number) {
      return -40 + 4 * wave(u, 18) - openSea(u, 24, 92);
    }
    return {
      coast: (u, v) => Math.max(Math.min(mouth(u) - v, beside(u, v)), head - v - openSea(u, 0, 80)),
      ice: {
        beside: (u, v) => (v > head + 12 ? Infinity : beside(u, v) - 4),
        upstream,
        across: (u, v) => (u - middle(v)) / (half(v) + 4),
        front: between(12, 15),
        rise: 2,
        crevassed: true,
      },
      peaks: [
        peak(between(0, 10), between(-92, -82), between(38, 44), between(26, 32)),
        peak(between(-120, -108), between(-88, -76), between(46, 52), between(30, 36)),
        peak(between(-32, -22), between(-144, -132), 44, between(32, 40)),
        peak(between(-160, -144), between(-148, -132), 54, between(36, 44)),
        ...skyline(-300, 0),
      ],
      taper: u => 1 - smoothstep(u, 4, 60),
      islet: { a: between(17, 20), b: between(13, 15), hump: 6 },
      bergs: [
        { size: between(10, 13), top: between(7, 9), area: [-100, -68, 0, 20] },
        { size: between(6, 8), top: between(4, 6), area: [-60, -32, -72, -28] },
      ],
    };
  }

  if (plan === "shelf") {
    // An ice shelf ends in a long, level cliff under an open sky.
    function edge(u: number) {
      return -58 + 6 * wave(u, 34) + 3 * wave(-u, 14);
    }
    return {
      coast: (u, v) => edge(u) - v,
      ice: {
        beside: () => -40,
        upstream: v => Math.max(0, -58 - v),
        across: () => 0,
        front: between(12, 15),
        rise: 0.6,
        crevassed: false,
      },
      peaks: [],
      taper: () => 1,
      islet: { a: between(20, 24), b: between(14, 16), hump: 6 },
      bergs: [
        { size: between(14, 17), top: between(9, 12), area: [-100, -68, -16, 16] },
        { size: between(10, 13), top: between(6, 9), area: [36, 72, -44, -16] },
      ],
    };
  }

  if (plan === "bergs") {
    // Open sea to the horizon, where great bergs stand one behind another.
    function giant(area: Area, size = between(18, 24), top = between(13, 19)) {
      return { size, top, area };
    }
    return {
      coast: () => -400,
      peaks: [],
      taper: () => 1,
      islet: { a: between(22, 26), b: between(14, 16), hump: 8 },
      bergs: [
        giant([-64, -40, -80, -48], between(24, 28), between(18, 24)),
        giant([-124, -96, -48, -16]),
        giant([4, 32, -104, -68]),
        giant([56, 88, -68, -28]),
        giant([-180, -128, -140, -80]),
        giant([-88, -40, -180, -128]),
        giant([40, 120, -180, -120]),
      ],
    };
  }

  if (plan === "peak") {
    // One mountain stands alone in the sea.
    const centre = { x: between(-52, -40), z: between(-100, -92) };
    const a = between(54, 64),
      b = between(40, 46);
    return {
      coast: (u, v) => {
        const du = (u - centre.x) / a,
          dv = (v - centre.z) / b;
        const angle = Math.atan2(dv, du);
        return b * (1 + 0.1 * Math.sin(3 * angle + wander) + 0.05 * Math.sin(5 * angle) - Math.hypot(du, dv));
      },
      peaks: [
        peak(centre.x - 4, centre.z - 4, between(58, 64), between(38, 44)),
        peak(centre.x + 30, centre.z + 2, 34, between(16, 20)),
        peak(centre.x - 34, centre.z + 4, 34, between(14, 18)),
      ],
      taper: () => 1,
      islet: { a: between(18, 22), b: between(14, 17), hump: 8 },
      bergs: [
        { size: between(12, 15), top: between(8, 10), area: [-116, -88, -16, 16] },
        { size: between(14, 18), top: between(10, 13), area: [44, 80, -80, -40] },
        { size: between(14, 20), top: between(10, 14), area: [-180, -132, -120, -60] },
      ],
    };
  }

  if (plan === "pack") {
    // The frozen sea runs back, flat and cracked, to a far range.
    function shore(u: number) {
      return -116 + 8 * wave(u, 30) + 4 * wave(-u, 12);
    }
    const peaks: Peak[] = [];
    for (let u = -280; u <= 200; u += 54)
      peaks.push(peak(u + between(-14, 14), between(-176, -156), between(40, 54), between(26, 48)));
    return {
      coast: (u, v) => shore(u) - v,
      packed: true,
      peaks,
      taper: () => 1,
      islet: { a: between(19, 23), b: between(14, 16), hump: 6 },
      bergs: [
        { size: between(14, 18), top: between(10, 14), area: [-104, -68, -68, -28] },
        { size: between(10, 14), top: between(8, 11), area: [28, 68, -88, -48] },
      ],
    };
  }

  if (plan === "isles") {
    // Steep islands stand one behind another, as far as the haze.
    const isles = [
      { x: between(-92, -76), z: between(-52, -40), r: between(20, 24), top: between(22, 28) },
      { x: between(-44, -28), z: between(-92, -80), r: between(26, 30), top: between(32, 40) },
      { x: between(20, 36), z: between(-76, -64), r: between(18, 22), top: between(18, 26) },
      { x: between(-144, -124), z: between(-108, -92), r: between(28, 34), top: between(30, 40) },
      { x: between(-100, -80), z: between(-164, -144), r: between(32, 38), top: between(40, 50) },
      { x: between(48, 72), z: between(-144, -124), r: between(28, 34), top: between(30, 38) },
    ].map(isle => ({ ...isle, turn: random() * 7 }));
    return {
      coast: (u, v) =>
        Math.max(
          ...isles.map(({ x, z, r, turn }) => {
            const angle = Math.atan2(v - z, u - x);
            return (
              r * (1 + 0.16 * Math.sin(2 * angle + turn) + 0.1 * Math.sin(3 * angle - turn)) - Math.hypot(u - x, v - z)
            );
          }),
        ),
      // Each has a summit to one side and a lesser one beside it.
      peaks: isles.flatMap(({ x, z, r, top, turn }) => [
        peak(x + 0.15 * r * Math.cos(turn), z, 1.15 * r, 1.3 * top),
        peak(x - 0.5 * r * Math.cos(turn), z + 0.2 * r, 0.7 * r, 0.7 * top),
      ]),
      taper: () => 1,
      islet: { a: between(18, 22), b: between(14, 17), hump: 6 },
      bergs: [
        { size: between(10, 13), top: between(7, 10), area: [-108, -76, -8, 20] },
        { size: between(8, 12), top: between(6, 9), area: [48, 80, -52, -16] },
      ],
    };
  }

  // A glacier fills the head of a wide bay and narrows upstream, winding
  // between the hills to the ice cap.
  const bay = { left: between(-92, -82), right: between(-18, -12), head: between(-62, -54) };
  const middle = (bay.left + bay.right) / 2;
  const bend = between(6, 12) * (random() < 0.5 ? -1 : 1);
  function upstream(v: number) {
    return Math.max(0, bay.head - v);
  }
  function flowline(v: number) {
    return middle - 0.3 * upstream(v) + bend * Math.sin(upstream(v) / 34);
  }
  function halfWidth(v: number) {
    const t = upstream(v);
    return (bay.right - bay.left) / 2 + 4 - 18 * smoothstep(t, 4, 52) + 28 * smoothstep(t, 110, 180);
  }
  return {
    // The coast juts out a little either side of the glacier.
    coast: (u, v) => {
      const beyond = Math.max(bay.left - u, u - bay.right, 0);
      const cape = 8 * smoothstep(beyond, 0, 12) - 16 * smoothstep(beyond, 28, 100);
      return bay.head + cape + 3.6 * wave(u, 14) * smoothstep(beyond, 0, 12) - openSea(u, 4, 88) - v;
    },
    ice: {
      beside: (u, v) => Math.abs(u - flowline(v)) - halfWidth(v),
      upstream,
      across: (u, v) => (u - flowline(v)) / halfWidth(v),
      front: between(13, 16),
      rise: 2,
      crevassed: true,
    },
    peaks: [
      peak(between(6, 16), between(-108, -98), between(38, 44), between(24, 30)),
      peak(bay.left - between(16, 28), between(-104, -92), 44, between(22, 30)),
      ...skyline(-300, 300),
    ],
    taper: u => 1 - smoothstep(u, 0, 56),
    islet: { a: between(19, 23), b: between(14, 17), hump: 8 },
    bergs: [
      { size: between(12, 15), top: between(8, 10), area: [bay.left - 12, bay.left + 24, 8, 26] },
      { size: between(7, 9), top: between(5, 7), area: [bay.left + 12, bay.right - 4, bay.head + 10, 0] },
      { size: between(8, 11), top: between(5, 8), area: [bay.right + 48, bay.right + 88, bay.head + 4, -8] },
    ],
  };
}
