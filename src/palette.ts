export const palette = {
  wood: 0x766048,
  // The pale cut face of sawn and split timber.
  sawnWood: 0xa3845f,
  green: {
    pine: 0x3b6454,
    pineTip: 0x4c7762,
    leaf: 0x5a7f4e,
    leafTip: 0x6f9157,
    // Palm fronds are lighter and yellower than temperate leaves.
    palm: 0x648f45,
    palmTip: 0x7ea354,
    // Glossy tropical broadleaves, between the palms and the pines.
    tropical: 0x46784a,
    tropicalTip: 0x5a8c52,
    // Willow leaves are paler and greyer than other broadleaves.
    willow: 0x7c9257,
    willowTip: 0x8ea063,
    grass: 0x7e8c5d,
    // One grass hue, cooler and darker in hollows and warmer on crests.
    grassShades: [0x6c7f56, 0x76875a, 0x7e8c5d, 0x89935f, 0x959b63],
  },
  ground: {
    sand: 0xd9bc8b,
    stone: 0x8a8880,
    snow: 0xecefeb,
    // Sea ice is cooler than the snow lying on land.
    ice: 0xe0ebeb,
    // Lying snow, bluer in hollows and warmer on sunlit crests, and the
    // greyer snow of a trodden path.
    snowShades: [0xdfe6e8, 0xe6ecec, 0xecefeb, 0xf2f2ec],
    trodden: 0xc9ccc6,
    soil: 0x886f58,
    path: 0xad906a,
    silt: 0x506d60,
    riverbed: 0x8e967b,
  },
  cottage: {
    plaster: 0xb9ab92,
    tile: 0x9a6a50,
    glass: 0x778e89,
    smoke: 0xe4ddd0,
  },
  water: {
    sea: 0x397e92,
    // A colder, darker sea that sets off the snow and ice.
    polar: 0x2f6878,
    // A frozen pond, grey-blue against the snow around it.
    frozen: 0xa9c3c8,
    river: 0x477f82,
    froth: 0xa6c3be,
    foam: 0xc4d5c7,
    cutFace: 0x508782,
  },
  light: {
    horizon: 0xddeaf2,
    zenith: 0x89bfe1,
    sunGlint: 0xfff2d7,
    coastalSky: 0xd5e4ea,
    forestSky: 0xe4e9d9,
    clearSky: 0xdde8e6,
    backdrop: 0x39494f,
    sun: 0xffeed5,
    skyLight: 0xfff7e9,
    groundLight: 0xadb9bb,
  },
  harvest: {
    apple: 0xac5142,
    blossom: 0xe8cec1,
    coconut: 0xb7843f,
    banana: 0xb7a24e,
    pumpkin: 0xc8743a,
    straw: 0xcdb27a,
    // The darker, weathered thatch of an older stack.
    thatch: 0xa48c5c,
  },
  // Autumn crowns, from turning gold to rust, and the bare grey of a
  // dead tree.
  autumn: { gold: 0xc59a45, amber: 0xb87a3d, rust: 0x9a5538, deadwood: 0x8c8478 },
  // Wildflowers and water plants that colour a pond margin.
  bloom: { lily: 0xece4d2, lilyPad: 0x4f7c4a, iris: 0xd7b84a },
  // Sun-baked sandstone in bands, from pale crust to deep red.
  desert: { crust: 0xd8b48a, sandstone: 0xc58a5c, red: 0xa8603f, deep: 0x8c4d36, oasis: 0x6c8a4c },
  walker: { skin: 0xd9b48a },
  // Grey herons and white swans.
  wader: { grey: 0x9aa3a3, dark: 0x4d5657, white: 0xf1efe3, bill: 0xd9864a, yellow: 0xd7b84a },
  // Low mist and cloud: pale and partly transparent.
  air: { mist: 0xeef1ee, cloud: 0xf4f3ee, cloudShade: 0xc9d2d6 },
  // Coats and feathers of farm and woodland animals.
  animal: {
    fleece: 0xe4ddd0,
    fur: 0x886f58,
    dark: 0x766048,
    hide: 0x3b3833,
    bay: 0x83573b,
    muzzle: 0x8d7f74,
  },
  // A pale hull and a tan sail, light enough to read against the sea.
  boat: { hull: 0xe3dccb, sail: 0xd9b48a },
  cloth: { canvas: 0xb9ab92, dyed: 0x5a7f4e, linen: 0xeae5d8, coat: 0x6b5a48 },
  gull: { white: 0xf1efe3, wing: 0xabb6b8, tip: 0x4d5657 },
  // Christmas decorations: red and gold, and warm lights that shine unlit.
  christmas: {
    red: 0xa8423a,
    gold: 0xe2b24a,
    lights: [0xffd27a, 0xff7a5c, 0xfff1c9, 0xffb347],
    coal: 0x2c2f31,
    carrot: 0xd9864a,
  },
  penguin: { back: 0x2c2f31, front: 0xf1efe3, bib: 0xf1dfa6, ear: 0xe2a338, bill: 0xd9864a },
  duck: {
    breast: 0xb6ac90,
    hen: 0x957452,
    wing: 0x786956,
    henWing: 0x775a43,
    head: 0x355b4c,
    henHead: 0x886646,
    bill: 0xb89052,
  },
} as const;

// Pick a grass shade from 0 (low, sheltered) to 1 (high, exposed).
export function grassShade(t: number) {
  const shades = palette.green.grassShades;
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}

// Pick a snow shade from 0 (low, sheltered) to 1 (high, exposed).
export function snowShade(t: number) {
  const shades = palette.ground.snowShades;
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}
