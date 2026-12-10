// The main colours. Models draw from these first, so every scene shares one
// look; the asset library shows them as swatches.
export const palette = {
  wood: 0x766048,
  // The pale cut face of sawn and split timber.
  sawnWood: 0xa3845f,
  // The pale bark of birch and royal palm.
  paleBark: 0xd8d4c8,
  green: {
    pine: 0x3b6454,
    pineTip: 0x4c7762,
    // Broadleaves, and the glossy tropical trees, which sit between the
    // palms and the pines.
    leaf: 0x5a7f4e,
    leafTip: 0x6f9157,
    // The tips of palm fronds, which start from the light leaf green, so
    // palms read lighter and yellower than temperate leaves.
    palm: 0x7ea354,
    // One grass hue, cooler and darker in hollows and warmer on crests.
    grassShades: [0x6c7f56, 0x7e8c5d, 0x959b63],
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
  // Apples and the flowers of gorse, and the ripe bananas and breadfruit
  // of tropical gardens.
  fruit: { red: 0xa8423a, yellow: 0xb7a24e },
  // Sun-baked sandstone in bands, from pale crust to deep red, and the
  // plaster of adobe walls.
  desert: {
    crust: 0xd8b48a,
    sandstone: 0xc58a5c,
    red: 0xa8603f,
    deep: 0x8c4d36,
    adobe: 0xc9a07a,
  },
  // Sea cliffs show their rock in bands, with a pale wave-cut shelf at
  // their foot.
  cliff: { strata: [0x8f8a7f, 0x7d796f, 0x9c9584, 0x86827a], shelf: 0xa29d90 },
} as const;

// Colours for a single asset where no main colour fits, such as a duck's
// plumage or a string of lights. Keep them few and small: `npm run check`
// rejects one that is hard to tell from a main colour, and a scene where
// they cover more than a sliver of the voxels. An entry may name a main
// colour where the asset's own name reads better.
export const assetColours = {
  // Small marks shared by a few assets: plumage, bills, ironwork, paint
  // and decorations. White plumage is the brightest snow, and red paint
  // matches the apples.
  mark: {
    white: palette.ground.snowShades[3],
    dark: 0x2c2f31,
    iron: 0x4d5657,
    red: palette.fruit.red,
    orange: 0xd9864a,
    gold: 0xe2b24a,
  },
  harvest: { blossom: 0xe8cec1, coconut: 0xb7843f },
  // Coats of farm animals.
  animal: {
    fleece: palette.cottage.smoke,
    fur: palette.ground.soil,
    dark: palette.wood,
    hide: 0x3b3833,
    bay: 0x83573b,
    muzzle: 0x8d7f74,
  },
  // A pale hull and a tan sail, light enough to read against the sea.
  boat: { hull: palette.cottage.smoke, sail: palette.desert.crust },
  cloth: { canvas: palette.cottage.plaster, dyed: palette.green.leaf },
  // Gulls and ducks share a bill colour.
  bill: 0xb89052,
  gull: { wing: 0xabb6b8 },
  penguin: { bib: 0xf1dfa6, ear: 0xe2a338 },
  duck: {
    breast: palette.cottage.plaster,
    wing: palette.wood,
    head: palette.green.pine,
    hen: 0x957452,
    henWing: palette.wood,
    henHead: 0x886646,
  },
  // Christmas lights and the lighthouse lamp, which shine unlit.
  lights: { lamp: 0xfff1c9, string: [0xffd27a, 0xff7a5c, 0xfff1c9, 0xffb347] },
} as const;

// Pick a grass shade from 0 (low, sheltered) to 1 (high, exposed).
export function grassShade(t: number) {
  const shades = palette.green.grassShades;
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}

// Pick a sea bed shade from 0 (shallow) to 1 (deep). A sandy bed shelves
// through the riverbed's mud to silt, and a rocky one from stone to silt.
export function seabedShade(t: number, rocky = false) {
  const { sand, riverbed, silt, stone } = palette.ground;
  const shades = rocky ? [stone, silt] : [sand, riverbed, silt];
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}

// Pick a snow shade from 0 (low, sheltered) to 1 (high, exposed).
export function snowShade(t: number) {
  const shades = palette.ground.snowShades;
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}
