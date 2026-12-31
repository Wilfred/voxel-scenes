import * as THREE from "three";
import { assetColours, palette } from "./palette";
import { seededRandom } from "./random";

// Textures shade the commonest blocks in small squares, an eighth of a voxel
// across. Each varies a colour's brightness around its own value, so it keeps
// the palette and fades to the flat colour in the distance.
const texelsPerVoxel = 8;
// Each texture repeats after this many texels.
const size = 128;

type Random = () => number;
// The brightness of a texel, relative to the others in its texture.
type Pattern = (x: number, y: number) => number;

// Random values in [-1, 1) for patches of w × h texels, with each row of
// patches shifted along so their ends don't line up.
function patches(random: Random, w: number, h: number): Pattern {
  const columns = size / w;
  const values = Array.from({ length: columns * (size / h) }, () => 2 * random() - 1);
  const shifts = Array.from({ length: size / h }, () => Math.floor(random() * w));
  return (x, y) => {
    const row = Math.floor(y / h);
    return values[row * columns + (Math.floor((x + shifts[row]) / w) % columns)];
  };
}

// Keep only the strongest values, as scattered flecks.
const flecks =
  (pattern: Pattern, share: number): Pattern =>
  (x, y) => {
    const value = pattern(x, y);
    return Math.abs(value) > 1 - share ? Math.sign(value) : 0;
  };

const turned =
  (pattern: Pattern): Pattern =>
  (x, y) =>
    pattern(y, x);

function mix(...parts: [number, Pattern][]): Pattern {
  return (x, y) => parts.reduce((sum, [strength, pattern]) => sum + strength * pattern(x, y), 0);
}

const textures: { colours: readonly number[]; pattern: (random: Random) => Pattern }[] = [
  // Tufts, with scattered blades standing up on the sides of a block.
  {
    colours: palette.grass,
    pattern: r =>
      mix([0.1, patches(r, 4, 4)], [0.085, patches(r, 1, 1)], [0.17, flecks(turned(patches(r, 2, 1)), 0.12)]),
  },
  // Faint wind ripples and a few coarse grains.
  {
    colours: [palette.sand],
    pattern: r => mix([0.051, patches(r, 8, 1)], [0.034, patches(r, 1, 1)], [0.1, flecks(patches(r, 1, 1), 0.05)]),
  },
  // Beds of stone, broken into uneven pieces.
  {
    colours: [palette.stone, palette.darkStone, palette.paleStone],
    pattern: r => mix([0.15, patches(r, 4, 2)], [0.1, patches(r, 8, 1)], [0.068, patches(r, 1, 1)]),
  },
  // Snow, almost smooth.
  {
    colours: [palette.white, assetColours.snow],
    pattern: r => mix([0.031, patches(r, 4, 2)], [0.02, patches(r, 1, 1)]),
  },
];

// Layer 0 is plain, for every other colour.
const layers = new Map(textures.flatMap(({ colours }, i) => colours.map(colour => [colour, i + 1] as const)));

// The texture layer for a block. Blocks thinner than two texels, such as the
// parts of animals and small props, stay plain.
export function textureLayer(colour: number, width: number, height: number, depth: number) {
  const [, middle] = [width, height, depth].sort((a, b) => a - b);
  return middle * texelsPerVoxel < 2 ? 0 : (layers.get(colour) ?? 0);
}

// The brightness that leaves a colour unchanged.
const plain = 128;

let shared: THREE.DataArrayTexture | undefined;
function textureArray() {
  if (shared) return shared;
  const area = size * size;
  const data = new Uint8Array(area * (textures.length + 1)).fill(plain);
  textures.forEach(({ pattern }, i) => {
    const shade = pattern(seededRandom(i + 1));
    const values = Array.from({ length: area }, (_, at) => shade(at % size, Math.floor(at / size)));
    const mean = values.reduce((sum, value) => sum + value, 0) / area;
    data.set(
      values.map(value => Math.round(plain * (1 + value - mean))),
      area * (i + 1),
    );
  });
  shared = new THREE.DataArrayTexture(data, size, size, textures.length + 1);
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
export function textureBlocks(material: THREE.Material) {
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
