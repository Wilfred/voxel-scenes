import * as THREE from "three";
import { palette } from "./palette";
import { seededRandom } from "./random";
import { halfVoxel } from "./scale";

// Every block of a material shows the same texture, a square two voxels
// across, repeated on every face. A texture varies a colour's brightness
// around its own value, so it keeps the palette and fades to the flat colour in
// the distance.
const size = 16;
const texelsPerVoxel = 8;

type Random = () => number;
// The brightness of a texel, relative to the others in its texture.
type Pattern = (x: number, y: number) => number;

// Patches of w × h texels, each in one of five even steps from -1 to 1.
function patches(random: Random, w: number, h: number): Pattern {
  const columns = size / w;
  const values = Array.from({ length: columns * (size / h) }, () => Math.floor(5 * random()) / 2 - 1);
  return (x, y) => values[Math.floor(y / h) * columns + Math.floor(x / w)];
}

// Courses of pieces w × h texels, each course shifted half a piece from the
// one below. Every piece has a shade of its own and a dark joint along its left
// and lower edges.
function courses(random: Random, w: number, h: number, shade: number, joint: number): Pattern {
  const pieces = patches(random, w, h);
  return (x, y) => {
    const along = (x + (Math.floor(y / h) % 2) * (w / 2)) % size;
    return along % w === 0 || y % h === 0 ? -joint : shade * pieces(along, y);
  };
}

// Keep only the strongest values, as scattered flecks.
function flecks(pattern: Pattern, share: number): Pattern {
  return (x, y) => {
    const value = pattern(x, y);
    return Math.abs(value) > 1 - share ? Math.sign(value) : 0;
  };
}

function mix(...parts: [number, Pattern][]): Pattern {
  return (x, y) => parts.reduce((sum, [strength, pattern]) => sum + strength * pattern(x, y), 0);
}

type Texture = {
  colours?: readonly number[];
  // Whether its courses follow the slope of a roof.
  roof?: boolean;
  pattern: (random: Random) => Pattern;
};

// Blocks take a texture by their colour, or by name where a colour has several
// uses: tan is both the earth of a path and thatch.
const textures = {
  // Short blades.
  grass: {
    colours: palette.grass,
    pattern: r => mix([0.09, patches(r, 1, 1)], [0.05, patches(r, 1, 2)]),
  },
  // Fine, even grains.
  sand: { colours: [palette.sand], pattern: r => mix([0.05, patches(r, 1, 1)]) },
  // Short level streaks.
  rock: {
    colours: [palette.stone, palette.darkStone, palette.paleStone],
    pattern: r => mix([0.07, patches(r, 4, 1)], [0.05, patches(r, 2, 1)]),
  },
  // Trodden earth, scattered with pebbles.
  path: { pattern: r => mix([0.07, patches(r, 1, 1)], [0.14, flecks(patches(r, 2, 2), 0.3)]) },
  // Squared stones in mortar.
  masonry: { pattern: r => mix([1, courses(r, 8, 4, 0.07, 0.17)], [0.03, patches(r, 1, 1)]) },
  // Level boards, with the grain running along them.
  boards: { pattern: r => mix([1, courses(r, 16, 4, 0.05, 0.2)], [0.05, patches(r, 4, 1)]) },
  // Limewash and render, slightly uneven.
  plaster: { colours: [palette.adobe], pattern: r => mix([0.025, patches(r, 2, 2)], [0.02, patches(r, 1, 1)]) },
  // Clay tiles, one to each block of the roof.
  tiles: { roof: true, pattern: r => courses(r, 4, 4, 0.1, 0.3) },
  // Slates, wider than they are deep.
  slates: { roof: true, pattern: r => courses(r, 8, 4, 0.12, 0.3) },
  // Bundles of straw running down the roof.
  thatch: { roof: true, pattern: r => mix([0.11, patches(r, 1, 4)], [0.06, patches(r, 1, 1)]) },
} satisfies Record<string, Texture>;
export type TextureName = keyof typeof textures;

// Layer 0 is plain, for every other colour.
const entries: [string, Texture][] = Object.entries(textures);
const named = new Map(entries.map(([name], i) => [name, i + 1]));
const coloured = new Map(entries.flatMap(([, { colours = [] }], i) => colours.map(colour => [colour, i + 1] as const)));

// The layers whose courses follow the slope of a roof.
export const roofLayers = new Set(entries.flatMap(([, { roof }], i) => (roof ? [i + 1] : [])));

// The texture layer for a block. Blocks thinner than half a voxel, such as the
// parts of animals and small props, stay plain.
export function textureLayer(colour: number, width: number, height: number, depth: number, name?: TextureName): number {
  const [, middle] = [width, height, depth].sort((a, b) => a - b);
  if (middle < halfVoxel) return 0;
  return (name ? named.get(name) : coloured.get(colour)) ?? 0;
}

// The brightness that leaves a colour unchanged.
const plain = 128;

let shared: THREE.DataArrayTexture | undefined;
function textureArray(): THREE.DataArrayTexture {
  if (shared) return shared;
  const area = size * size;
  const data = new Uint8Array(area * (entries.length + 1)).fill(plain);
  entries.forEach(([, { pattern }], i) => {
    const shade = pattern(seededRandom(i + 1));
    const values = Array.from({ length: area }, (_, at) => shade(at % size, Math.floor(at / size)));
    const mean = values.reduce((sum, value) => sum + value, 0) / area;
    data.set(
      values.map(value => Math.round(plain * (1 + value - mean))),
      area * (i + 1),
    );
  });
  shared = new THREE.DataArrayTexture(data, size, size, entries.length + 1);
  shared.format = THREE.RedFormat;
  shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.anisotropy = 8;
  shared.needsUpdate = true;
  return shared;
}

// Whether blocks show their textures, for every material at once.
export const showTextures = { value: false };

// Shade a material by the `blockTexture` attribute of its geometry: a position
// on the face in voxels, then a layer.
export function textureBlocks(material: THREE.Material): void {
  material.onBeforeCompile = shader => {
    shader.uniforms.blockTextures = { value: textureArray() };
    shader.uniforms.showTextures = showTextures;
    const varying = "varying vec3 texturePos;\n";
    shader.vertexShader =
      "attribute vec3 blockTexture;\n" +
      varying +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\ntexturePos = blockTexture;");
    shader.fragmentShader =
      varying +
      "uniform mediump sampler2DArray blockTextures;\nuniform bool showTextures;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (showTextures) {
          // Keep texels square and crisp, blending across one pixel at their edges.
          vec2 texel = texturePos.xy * ${texelsPerVoxel.toFixed(1)};
          vec2 texelEdge = floor(texel + 0.5);
          vec2 crisp = texelEdge + clamp((texel - texelEdge) / max(fwidth(texel), 0.0001), -0.5, 0.5);
          float shade = textureGrad(blockTextures, vec3(crisp / ${size.toFixed(1)}, floor(texturePos.z + 0.5)),
            dFdx(texel) / ${size.toFixed(1)}, dFdy(texel) / ${size.toFixed(1)}).r;
          diffuseColor.rgb *= shade * ${(255 / plain).toFixed(6)};
        }`,
      );
  };
  material.customProgramCacheKey = () => "block-textures";
}
