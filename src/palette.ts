export const palette = {
  wood: 0x766048,
  // The pale cut face of sawn and split timber.
  sawnWood: 0xa3845f,
  // The pale bark of birch and royal palm.
  paleBark: 0xd8d4c8,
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
    // Whitewashed walls, the brightest walling in a green landscape.
    limewash: 0xdcd6c6,
    tile: 0x9a6a50,
    slate: 0x5e6264,
    thatch: 0xa88d5c,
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
    // Sunlight through the top of a swell crest.
    swellCrest: 0x8fcdc6,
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
  harvest: { apple: 0xac5142, blossom: 0xe8cec1, coconut: 0xb7843f, banana: 0xb7a24e },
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
  cloth: { canvas: 0xb9ab92, dyed: 0x5a7f4e },
  // Sun-baked sandstone in bands, from pale crust to deep red, with the
  // green of an oasis and the plaster of adobe walls.
  desert: {
    crust: 0xd8b48a,
    sandstone: 0xc58a5c,
    red: 0xa8603f,
    deep: 0x8c4d36,
    oasis: 0x6c8a4c,
    adobe: 0xc9a07a,
  },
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
  swan: { white: 0xf1efe3, bill: 0xd9864a, knob: 0x2c2f31 },
  // A lighthouse's painted band, the dark ironwork of its lantern and
  // gallery, and the lamp, which shines unlit.
  lighthouse: { band: 0xa8423a, iron: 0x4d5657, lamp: 0xfff1c9 },
  // Sea cliffs show their rock in bands, with a pale wave-cut shelf at
  // their foot.
  cliff: { strata: [0x8f8a7f, 0x7d796f, 0x9c9584, 0x86827a], shelf: 0xa29d90 },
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
