// The main colours. Models draw from these first, so every scene shares one
// look; the asset library shows them as swatches.
export const palette = {
  wood: 0x766048,
  // The pale cut face of sawn and split timber.
  sawnWood: 0xa3845f,
  // Each foliage takes one green, and light picks out the facets of its
  // crown: pines are dark, broadleaves and glossy tropical trees mid, and
  // palm fronds and oasis greenery light and yellow.
  darkGreen: 0x3b6454,
  green: 0x5a7f4e,
  lightGreen: 0x7ea354,
  // One grass hue, cooler and darker in hollows and warmer on crests.
  grass: [0x6c7f56, 0x7e8c5d, 0x959b63],
  sand: 0xd9bc8b,
  stone: 0x8a8880,
  // Sea cliffs and crags show their rock in bands of stone, dark and pale.
  darkStone: 0x7d796f,
  paleStone: 0x9c9584,
  // Lying snow and sea ice.
  snow: 0xecefeb,
  soil: 0x886f58,
  // Shallow beds of rivers and seas grade through mud to deep silt.
  mud: 0x8e967b,
  silt: 0x506d60,
  // Sun-baked sandstone in bands, and the plaster of adobe walls.
  sandstone: 0xc58a5c,
  rust: 0xa8603f,
  darkRust: 0x8c4d36,
  adobe: 0xc9a07a,
  // Plaster walls and canvas.
  beige: 0xb9ab92,
  // Whitewashed walls, the brightest walling in a green landscape, the
  // pale bark of the royal palm, and chimney smoke.
  cream: 0xe8e5dc,
  // Thatch, and the bare earth of paths.
  tan: 0xa88d5c,
  terracotta: 0x9a6a50,
  slate: 0x5e6264,
  glass: 0x778e89,
  // Apples and the flowers of gorse, and the ripe bananas and breadfruit
  // of tropical gardens.
  red: 0xa8423a,
  yellow: 0xb7a24e,
  water: {
    sea: 0x397e92,
    // A colder, darker sea that sets off the snow and ice.
    polar: 0x2f6878,
    // A frozen pond, grey-blue against the snow around it.
    frozen: 0xa9c3c8,
    // Rivers, and the cut faces of water at a model's edge.
    river: 0x477f82,
    foam: 0xc4d5c7,
  },
} as const;

// The midday sky and sunlight. Lighting, not models, takes these.
export const skyColours = {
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
} as const;

// Colours for a single asset where no main colour fits, such as a duck's
// plumage or a string of lights. Keep them few and small: `npm run check`
// rejects one that is hard to tell from a main colour, and a scene where
// they cover more than a sliver of the voxels. An entry may name a main
// colour where the asset's own name reads better.
export const assetColours = {
  // Small marks shared by a few assets: plumage, bills, ironwork, paint
  // and decorations. White plumage is snow, and red paint matches the
  // apples.
  mark: {
    white: palette.snow,
    dark: 0x2c2f31,
    iron: 0x4d5657,
    red: palette.red,
    orange: 0xd9864a,
    gold: 0xe2b24a,
  },
  harvest: { blossom: 0xe8cec1, coconut: 0xb7843f },
  // Coats of farm animals.
  animal: {
    fleece: palette.cream,
    fur: palette.soil,
    dark: palette.wood,
    hide: 0x3b3833,
    bay: 0x83573b,
    muzzle: 0x8d7f74,
  },
  // A pale hull and a tan sail, light enough to read against the sea.
  boat: { hull: palette.cream, sail: palette.sand },
  cloth: { canvas: palette.beige, dyed: palette.green },
  // Gulls and ducks share a bill colour.
  bill: 0xb89052,
  gull: { wing: 0xabb6b8 },
  penguin: { bib: 0xf1dfa6, ear: 0xe2a338 },
  duck: {
    breast: palette.beige,
    wing: palette.wood,
    head: palette.darkGreen,
    hen: 0x957452,
    henWing: palette.wood,
    henHead: 0x886646,
  },
  // Christmas lights and the lighthouse lamp, which shine unlit.
  lights: { lamp: 0xfff1c9, string: [0xffd27a, 0xff7a5c, 0xfff1c9, 0xffb347] },
} as const;

// Pick a grass shade from 0 (low, sheltered) to 1 (high, exposed).
export function grassShade(t: number) {
  const shades = palette.grass;
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}

// Pick a sea bed shade from 0 (shallow) to 1 (deep). A sandy bed shelves
// through mud to silt, and a rocky one from stone to silt.
export function seabedShade(t: number, rocky = false) {
  const { sand, mud, silt, stone } = palette;
  const shades = rocky ? [stone, silt] : [sand, mud, silt];
  return shades[Math.max(0, Math.min(shades.length - 1, Math.round(t * (shades.length - 1))))];
}
