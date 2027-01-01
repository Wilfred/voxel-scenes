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
    for (let u = from; u <= to; u += 32)
      peaks.push(peak(u + between(-9, 9), between(-98, -78), between(26, 34), between(16, 25)));
    return peaks;
  }
  // Land on the right falls away to open sea.
  function openSea(u: number, from: number, to: number) {
    return 110 * smoothstep(u, from, to);
  }

  if (plan === "fjord") {
    // The sea runs back between two low ranges, along the line of the opening
    // view, to a glacier in the haze at its head.
    const head = between(-66, -58);
    function middle(v: number) {
      return -19 + 0.42 * (v + 20) + 3 * wave(v, 13);
    }
    function half(v: number) {
      return 8 + 14 * smoothstep(v, -42, -15);
    }
    function beside(u: number, v: number) {
      return Math.abs(u - middle(v)) - half(v);
    }
    function upstream(v: number) {
      return Math.max(0, head - v);
    }
    function mouth(u: number) {
      return -20 + 2 * wave(u, 9) - openSea(u, 12, 46);
    }
    return {
      coast: (u, v) => Math.max(Math.min(mouth(u) - v, beside(u, v)), head - v - openSea(u, 0, 40)),
      ice: {
        beside: (u, v) => (v > head + 6 ? Infinity : beside(u, v) - 2),
        upstream,
        across: (u, v) => (u - middle(v)) / (half(v) + 2),
        front: between(6, 7.5),
        rise: 1,
        crevassed: true,
      },
      peaks: [
        peak(between(0, 5), between(-46, -41), between(19, 22), between(13, 16)),
        peak(between(-60, -54), between(-44, -38), between(23, 26), between(15, 18)),
        peak(between(-16, -11), between(-72, -66), 22, between(16, 20)),
        peak(between(-80, -72), between(-74, -66), 27, between(18, 22)),
        ...skyline(-150, 0),
      ],
      taper: u => 1 - smoothstep(u, 2, 30),
      islet: { a: between(8.5, 10), b: between(6.5, 7.5), hump: 3 },
      bergs: [
        { size: between(5, 6.5), top: between(3.5, 4.5), area: [-50, -34, 0, 10] },
        { size: between(3, 4), top: between(2, 3), area: [-30, -16, -36, -14] },
      ],
    };
  }

  if (plan === "shelf") {
    // An ice shelf ends in a long, level cliff under an open sky.
    function edge(u: number) {
      return -29 + 3 * wave(u, 17) + 1.5 * wave(-u, 7);
    }
    return {
      coast: (u, v) => edge(u) - v,
      ice: {
        beside: () => -20,
        upstream: v => Math.max(0, -29 - v),
        across: () => 0,
        front: between(6, 7.5),
        rise: 0.3,
        crevassed: false,
      },
      peaks: [],
      taper: () => 1,
      islet: { a: between(10, 12), b: between(7, 8), hump: 3 },
      bergs: [
        { size: between(7, 8.5), top: between(4.5, 6), area: [-50, -34, -8, 8] },
        { size: between(5, 6.5), top: between(3, 4.5), area: [18, 36, -22, -8] },
      ],
    };
  }

  if (plan === "bergs") {
    // Open sea to the horizon, where great bergs stand one behind another.
    function giant(area: Area, size = between(9, 12), top = between(6.5, 9.5)) {
      return { size, top, area };
    }
    return {
      coast: () => -200,
      peaks: [],
      taper: () => 1,
      islet: { a: between(11, 13), b: between(7, 8), hump: 4 },
      bergs: [
        giant([-32, -20, -40, -24], between(12, 14), between(9, 12)),
        giant([-62, -48, -24, -8]),
        giant([2, 16, -52, -34]),
        giant([28, 44, -34, -14]),
        giant([-90, -64, -70, -40]),
        giant([-44, -20, -90, -64]),
        giant([20, 60, -90, -60]),
      ],
    };
  }

  if (plan === "peak") {
    // One mountain stands alone in the sea.
    const centre = { x: between(-26, -20), z: between(-50, -46) };
    const a = between(27, 32),
      b = between(20, 23);
    return {
      coast: (u, v) => {
        const du = (u - centre.x) / a,
          dv = (v - centre.z) / b;
        const angle = Math.atan2(dv, du);
        return b * (1 + 0.1 * Math.sin(3 * angle + wander) + 0.05 * Math.sin(5 * angle) - Math.hypot(du, dv));
      },
      peaks: [
        peak(centre.x - 2, centre.z - 2, between(29, 32), between(19, 22)),
        peak(centre.x + 15, centre.z + 1, 17, between(8, 10)),
        peak(centre.x - 17, centre.z + 2, 17, between(7, 9)),
      ],
      taper: () => 1,
      islet: { a: between(9, 11), b: between(7, 8.5), hump: 4 },
      bergs: [
        { size: between(6, 7.5), top: between(4, 5), area: [-58, -44, -8, 8] },
        { size: between(7, 9), top: between(5, 6.5), area: [22, 40, -40, -20] },
        { size: between(7, 10), top: between(5, 7), area: [-90, -66, -60, -30] },
      ],
    };
  }

  if (plan === "pack") {
    // The frozen sea runs back, flat and cracked, to a far range.
    function shore(u: number) {
      return -58 + 4 * wave(u, 15) + 2 * wave(-u, 6);
    }
    const peaks: Peak[] = [];
    for (let u = -140; u <= 100; u += 27)
      peaks.push(peak(u + between(-7, 7), between(-88, -78), between(20, 27), between(13, 24)));
    return {
      coast: (u, v) => shore(u) - v,
      packed: true,
      peaks,
      taper: () => 1,
      islet: { a: between(9.5, 11.5), b: between(7, 8), hump: 3 },
      bergs: [
        { size: between(7, 9), top: between(5, 7), area: [-52, -34, -34, -14] },
        { size: between(5, 7), top: between(4, 5.5), area: [14, 34, -44, -24] },
      ],
    };
  }

  if (plan === "isles") {
    // Steep islands stand one behind another, as far as the haze.
    const isles = [
      { x: between(-46, -38), z: between(-26, -20), r: between(10, 12), top: between(11, 14) },
      { x: between(-22, -14), z: between(-46, -40), r: between(13, 15), top: between(16, 20) },
      { x: between(10, 18), z: between(-38, -32), r: between(9, 11), top: between(9, 13) },
      { x: between(-72, -62), z: between(-54, -46), r: between(14, 17), top: between(15, 20) },
      { x: between(-50, -40), z: between(-82, -72), r: between(16, 19), top: between(20, 25) },
      { x: between(24, 36), z: between(-72, -62), r: between(14, 17), top: between(15, 19) },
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
      islet: { a: between(9, 11), b: between(7, 8.5), hump: 3 },
      bergs: [
        { size: between(5, 6.5), top: between(3.5, 5), area: [-54, -38, -4, 10] },
        { size: between(4, 6), top: between(3, 4.5), area: [24, 40, -26, -8] },
      ],
    };
  }

  // A glacier fills the head of a wide bay and narrows upstream, winding
  // between the hills to the ice cap.
  const bay = { left: between(-46, -41), right: between(-9, -6), head: between(-31, -27) };
  const middle = (bay.left + bay.right) / 2;
  const bend = between(3, 6) * (random() < 0.5 ? -1 : 1);
  function upstream(v: number) {
    return Math.max(0, bay.head - v);
  }
  function flowline(v: number) {
    return middle - 0.3 * upstream(v) + bend * Math.sin(upstream(v) / 17);
  }
  function halfWidth(v: number) {
    const t = upstream(v);
    return (bay.right - bay.left) / 2 + 2 - 9 * smoothstep(t, 2, 26) + 14 * smoothstep(t, 55, 90);
  }
  return {
    // The coast juts out a little either side of the glacier.
    coast: (u, v) => {
      const beyond = Math.max(bay.left - u, u - bay.right, 0);
      const cape = 4 * smoothstep(beyond, 0, 6) - 8 * smoothstep(beyond, 14, 50);
      return bay.head + cape + 1.8 * wave(u, 7) * smoothstep(beyond, 0, 6) - openSea(u, 2, 44) - v;
    },
    ice: {
      beside: (u, v) => Math.abs(u - flowline(v)) - halfWidth(v),
      upstream,
      across: (u, v) => (u - flowline(v)) / halfWidth(v),
      front: between(6.5, 8),
      rise: 1,
      crevassed: true,
    },
    peaks: [
      peak(between(3, 8), between(-54, -49), between(19, 22), between(12, 15)),
      peak(bay.left - between(8, 14), between(-52, -46), 22, between(11, 15)),
      ...skyline(-150, 150),
    ],
    taper: u => 1 - smoothstep(u, 0, 28),
    islet: { a: between(9.5, 11.5), b: between(7, 8.5), hump: 4 },
    bergs: [
      { size: between(6, 7.5), top: between(4, 5), area: [bay.left - 6, bay.left + 12, 4, 13] },
      { size: between(3.5, 4.5), top: between(2.5, 3.5), area: [bay.left + 6, bay.right - 2, bay.head + 5, 0] },
      { size: between(4, 5.5), top: between(2.5, 4), area: [bay.right + 24, bay.right + 44, bay.head + 2, -4] },
    ],
  };
}
