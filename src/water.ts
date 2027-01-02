import { plot, toPlot } from "./cells";
import { skyColours } from "./palette";
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

// Water depth sampled on a square of side `extent` centred at the origin.
export type DepthMap = { texture: THREE.DataTexture; extent: number };

export function depthTexture(samples: Uint8Array, size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(samples, size, size, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Sample at least once per plot so the whole channel has a depth.
export function riverDepthMap(depthAt: (x: number, z: number) => number, extent: number): DepthMap {
  const size = THREE.MathUtils.clamp(Math.ceil(extent / plot), 128, 2048);
  const samples = new Uint8Array(size * size);
  for (let i = 0; i < samples.length; i++) {
    const x = toPlot((((i % size) + 0.5) / size - 0.5) * extent);
    const z = toPlot(((Math.floor(i / size) + 0.5) / size - 0.5) * extent);
    samples[i] = Math.round(255 * THREE.MathUtils.clamp(depthAt(x, z) / 12, 0, 1));
  }
  return { texture: depthTexture(samples, size), extent };
}

// Coastal waves as coordinates along and across their travel. Water slowing
// toward each shore bends the fronts to meet it and wraps them around islands
// and headlands. Each channel holds the offset from a straight front.
export type Swell = { texture: THREE.DataTexture; direction: THREE.Vector2; extent: number };

export function emptySwell(): Swell {
  const texture = new THREE.DataTexture(new Uint16Array(2), 1, 1, THREE.RGFormat, THREE.HalfFloatType);
  texture.needsUpdate = true;
  return { texture, direction: new THREE.Vector2(1, 0), extent: 1 };
}

export function swellMap({ texture, extent: depthExtent }: DepthMap, direction: THREE.Vector2): Swell {
  const { data: depths, width: depthSize } = texture.image as { data: Uint8Array; width: number };
  // Reach well beyond the depth map, where the fronts behind the land have
  // nearly straightened again.
  const extent = 2 * depthExtent;
  const size = THREE.MathUtils.clamp(Math.ceil(extent / 4), 96, 320);
  const count = size * size;
  const cell = extent / size;
  function position(i: number) {
    return ((i + 0.5) / size - 0.5) * extent;
  }
  const dry = new Uint8Array(count);
  for (let j = 0; j < size; j++) {
    const v = Math.floor(THREE.MathUtils.clamp(position(j) / depthExtent + 0.5, 0, 0.999) * depthSize);
    for (let i = 0; i < size; i++) {
      const u = Math.floor(THREE.MathUtils.clamp(position(i) / depthExtent + 0.5, 0, 0.999) * depthSize);
      dry[j * size + i] = depths[v * depthSize + u] < 9 ? 1 : 0;
    }
  }
  // Voxel shores drop steeply, so let waves slow across a band of water
  // along each shore as they would over a gently shelving beach.
  const shore = chamferDistance(size, dry);
  const slowness = new Float32Array(count);
  for (let k = 0; k < count; k++) slowness[k] = dry[k] ? 20 : 1 / THREE.MathUtils.clamp((shore[k] * cell) / 80, 0.1, 1);

  direction = direction.clone().normalize();
  const across = new THREE.Vector2(-direction.y, direction.x);
  function along(k: number) {
    return position(k % size) * direction.x + position(Math.floor(k / size)) * direction.y;
  }
  function side(k: number) {
    return position(k % size) * across.x + position(Math.floor(k / size)) * across.y;
  }
  // A straight front enters across the upwind edges.
  function entering(k: number) {
    const i = k % size;
    const j = Math.floor(k / size);
    const inward =
      (i === 0 ? direction.x : 0) -
      (i === size - 1 ? direction.x : 0) +
      (j === 0 ? direction.y : 0) -
      (j === size - 1 ? direction.y : 0);
    return inward > 0.01;
  }
  const arrival = travelTimes(size, cell, slowness, k => (entering(k) ? along(k) : undefined));

  // Carry each ray's place across the front downstream in order of arrival.
  const ray = new Float64Array(count);
  const order = Uint32Array.from({ length: count }, (_, k) => k).sort((a, b) => arrival[a] - arrival[b]);
  for (const k of order) {
    const i = k % size;
    const j = Math.floor(k / size);
    const x = upwind(arrival, k, i > 0 ? k - 1 : k, i < size - 1 ? k + 1 : k);
    const y = upwind(arrival, k, j > 0 ? k - size : k, j < size - 1 ? k + size : k);
    const total = x.weight + y.weight;
    ray[k] = entering(k) || !(total > 0) ? side(k) : (x.weight * ray[x.from] + y.weight * ray[y.from]) / total;
  }

  // Rays from either side of the land meet in its lee along a ragged seam.
  // Smooth the offsets over the water so the seam becomes a narrow band of
  // converging fronts.
  const delay = Float32Array.from(arrival, (t, k) => THREE.MathUtils.clamp(t - along(k), -1000, 1000));
  const shift = Float32Array.from(ray, (r, k) => THREE.MathUtils.clamp(r - side(k), -1000, 1000));
  const wet = Float32Array.from(dry, d => 1 - d);
  blur(size, delay, 3, wet);
  blur(size, shift, 3, wet);

  const samples = new Uint16Array(count * 2);
  for (let k = 0; k < count; k++) {
    samples[k * 2] = THREE.DataUtils.toHalfFloat(delay[k]);
    samples[k * 2 + 1] = THREE.DataUtils.toHalfFloat(shift[k]);
  }
  const swell = new THREE.DataTexture(samples, size, size, THREE.RGFormat, THREE.HalfFloatType);
  swell.magFilter = swell.minFilter = THREE.LinearFilter;
  swell.needsUpdate = true;
  return { texture: swell, direction, extent };
}

// Average over a square of cells, counting only those with weight.
function blur(size: number, values: Float32Array, radius: number, weight: Float32Array): void {
  const sums = Float32Array.from(values, (v, k) => v * weight[k]);
  const weights = Float32Array.from(weight);
  const line = new Float32Array(size);
  for (const field of [sums, weights]) {
    for (const [step, stride] of [
      [1, size],
      [size, 1],
    ]) {
      for (let row = 0; row < size; row++) {
        for (let n = 0; n < size; n++) {
          let sum = 0;
          for (let d = Math.max(0, n - radius); d <= Math.min(size - 1, n + radius); d++)
            sum += field[row * stride + d * step];
          line[n] = sum;
        }
        for (let n = 0; n < size; n++) field[row * stride + n * step] = line[n];
      }
    }
  }
  for (let k = 0; k < values.length; k++) if (weight[k] > 0) values[k] = sums[k] / weights[k];
}

function upwind(arrival: Float64Array, k: number, a: number, b: number): { from: number; weight: number } {
  const from = arrival[a] < arrival[b] ? a : b;
  return { from, weight: Math.max(arrival[k] - arrival[from], 0) };
}

// Approximate distances in cells from the nearest marked cell, in two passes.
function chamferDistance(size: number, marked: Uint8Array): Float32Array {
  const distance = Float32Array.from(marked, m => (m ? 0 : Infinity));
  function reach(k: number, n: number, step: number) {
    if (distance[n] + step < distance[k]) distance[k] = distance[n] + step;
  }
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const k = j * size + i;
      if (i > 0) reach(k, k - 1, 1);
      if (j > 0) {
        reach(k, k - size, 1);
        if (i > 0) reach(k, k - size - 1, Math.SQRT2);
        if (i < size - 1) reach(k, k - size + 1, Math.SQRT2);
      }
    }
  }
  for (let j = size - 1; j >= 0; j--) {
    for (let i = size - 1; i >= 0; i--) {
      const k = j * size + i;
      if (i < size - 1) reach(k, k + 1, 1);
      if (j < size - 1) {
        reach(k, k + size, 1);
        if (i < size - 1) reach(k, k + size + 1, Math.SQRT2);
        if (i > 0) reach(k, k + size - 1, Math.SQRT2);
      }
    }
  }
  return distance;
}

// First arrival times of a front from its sources, solving the eikonal
// equation by fast sweeping.
function travelTimes(
  size: number,
  cell: number,
  slowness: Float32Array,
  source: (k: number) => number | undefined,
): Float64Array {
  const times = new Float64Array(size * size).fill(Infinity);
  const fixed = new Uint8Array(size * size);
  for (let k = 0; k < size * size; k++) {
    const time = source(k);
    if (time === undefined) continue;
    times[k] = time;
    fixed[k] = 1;
  }
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const [di, dj] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      for (let jj = 0; jj < size; jj++) {
        const j = dj > 0 ? jj : size - 1 - jj;
        for (let ii = 0; ii < size; ii++) {
          const i = di > 0 ? ii : size - 1 - ii;
          const k = j * size + i;
          if (fixed[k]) continue;
          const a = Math.min(i > 0 ? times[k - 1] : Infinity, i < size - 1 ? times[k + 1] : Infinity);
          const b = Math.min(j > 0 ? times[k - size] : Infinity, j < size - 1 ? times[k + size] : Infinity);
          if (a === Infinity && b === Infinity) continue;
          const step = slowness[k] * cell;
          const time =
            Math.abs(a - b) >= step ? Math.min(a, b) + step : (a + b + Math.sqrt(2 * step * step - (a - b) ** 2)) / 2;
          if (time < times[k] - 1e-6) {
            times[k] = time;
            changed = true;
          }
        }
      }
    }
    if (!changed) break;
  }
  return times;
}

type WaterSurface = {
  depth: { value: THREE.Texture | null };
  depthExtent: { value: number };
  deep: { value: THREE.Color };
  sun: { value: THREE.Vector3 };
  eye: { value: THREE.Vector3 };
  ripple: { value: number };
  // A sun on the horizon lays a path of glints across the water toward it.
  glitter: { value: number };
  // How far the sea reaches before it dissolves into the haze at the skyline.
  reach: { value: number };
  coastal: { value: boolean };
  drift: { value: number };
  phase: { value: number };
  swell: { value: THREE.Texture | null };
  swellSize: { value: number };
  swellExtent: { value: number };
  swellDirection: { value: THREE.Vector2 };
};

type Water = {
  sea: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  surface: WaterSurface;
  createSurface: <Geometry extends THREE.BufferGeometry>(
    geometry: Geometry,
    height?: number,
  ) => THREE.Mesh<Geometry, THREE.MeshLambertMaterial>;
  renderReflections: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void;
  showSwell: (swell: Swell) => void;
};

// Retain Three's lighting and island shadows underneath the reflected sky.
export function createWater(skyMap: THREE.CubeTexture, receiveCloudShadows: (material: THREE.Material) => void): Water {
  const surface: WaterSurface = {
    depth: { value: null },
    depthExtent: { value: 128 },
    deep: { value: new THREE.Color() },
    sun: { value: new THREE.Vector3() },
    eye: { value: new THREE.Vector3() },
    ripple: { value: 1 },
    glitter: { value: 0 },
    reach: { value: Infinity },
    coastal: { value: false },
    drift: { value: 0 },
    phase: { value: 0 },
    swell: { value: null },
    swellSize: { value: 1 },
    swellExtent: { value: 1 },
    swellDirection: { value: new THREE.Vector2(1, 0) },
  };
  const reflectionPlane = new THREE.PlaneGeometry();
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const waters = new Map<THREE.Mesh, { reflector: Reflector; enabled: { value: boolean } } | null>();

  function createSurface<Geometry extends THREE.BufferGeometry>(geometry: Geometry, height?: number) {
    const reflector =
      height === undefined
        ? null
        : new Reflector(reflectionPlane, {
            textureWidth: 1280,
            textureHeight: 720,
            multisample: 0,
          });
    const reflectorMaterial = reflector?.material as THREE.ShaderMaterial | undefined;
    const planarDefine = reflector ? "#define PLANAR_REFLECTION\n" : "";
    const enabled = { value: false };
    const material = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, {
        skyMap: { value: skyMap },
        ripple: surface.ripple,
        glitter: surface.glitter,
        seaReach: surface.reach,
        glintTint: { value: new THREE.Color(skyColours.sunGlint) },
        seabed: surface.depth,
        depthExtent: surface.depthExtent,
        deepWater: surface.deep,
        sunlight: surface.sun,
        viewDirection: surface.eye,
        coastal: surface.coastal,
        waveDrift: surface.drift,
        wavePhase: surface.phase,
        swell: surface.swell,
        swellSize: surface.swellSize,
        swellExtent: surface.swellExtent,
        swellDirection: surface.swellDirection,
      });
      if (reflectorMaterial) {
        shader.uniforms.planarEnabled = enabled;
        shader.uniforms.planarMap = reflectorMaterial.uniforms.tDiffuse;
        shader.uniforms.planarMatrix = reflectorMaterial.uniforms.textureMatrix;
      }
      shader.vertexShader =
        planarDefine +
        `varying vec3 waterPoint, waterNormal;
      #ifdef PLANAR_REFLECTION
        uniform mat4 planarMatrix;
        varying vec4 planarPoint;
      #endif
      ` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
        waterPoint = (modelMatrix * vec4(position, 1.0)).xyz;
        waterNormal = normalize(mat3(modelMatrix) * normal);
        #ifdef PLANAR_REFLECTION
          // The reflector is a horizontal plane with its origin directly below world (0, 0).
          planarPoint = planarMatrix * vec4(waterPoint.x, -waterPoint.z, 0.0, 1.0);
        #endif`,
        );
      shader.fragmentShader =
        planarDefine +
        `
      uniform samplerCube skyMap;
      uniform bool coastal;
      #ifdef PLANAR_REFLECTION
        uniform bool planarEnabled;
        uniform sampler2D planarMap;
        varying vec4 planarPoint;
      #endif
      varying vec3 waterPoint, waterNormal;
      uniform sampler2D seabed, swell;
      uniform vec2 swellDirection;
      uniform float swellSize, swellExtent;
      uniform vec3 glintTint;
      uniform vec3 deepWater, sunlight, viewDirection;
      uniform float waveDrift, wavePhase, ripple, depthExtent, glitter, seaReach;
      float hashWave(vec2 cell) {
        vec3 q = fract(vec3(cell.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      // Analytic slope of smooth noise, stretched along the wind direction.
      vec2 waveSlope(vec2 pos, vec2 frequency) {
        vec2 q = pos * frequency;
        vec2 cell = floor(q);
        vec2 f = fract(q);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hashWave(cell);
        float b = hashWave(cell + vec2(1, 0));
        float c = hashWave(cell + vec2(0, 1));
        float d = hashWave(cell + 1.0);
        return frequency * 6.0 * f * (1.0 - f) *
          vec2(mix(b - a, d - c, u.y), mix(c - a, d - b, u.x));
      }
      // The bent fronts straighten beyond the edges of the map.
      vec2 swellOffset(vec2 q) {
        vec2 edge = min(q, 1.0 - q);
        return texture2D(swell, q).rg * smoothstep(0.0, 0.08, min(edge.x, edge.y));
      }
      float valueNoise(vec2 q) {
        vec2 cell = floor(q);
        vec2 f = fract(q);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hashWave(cell), hashWave(cell + vec2(1, 0)), u.x),
                   mix(hashWave(cell + vec2(0, 1)), hashWave(cell + 1.0), u.x), u.y);
      }
      vec2 waveOctave(vec2 pos, vec2 frequency, vec2 footprint) {
        vec2 cycles = footprint * frequency;
        return waveSlope(pos, frequency) * (1.0 - smoothstep(0.15, 0.4, max(cycles.x, cycles.y)));
      }
    ` +
        shader.fragmentShader
          .replace(
            "#include <color_fragment>",
            `
      #include <color_fragment>
      vec2 p = waterPoint.xz;
      float depthFraction = texture2D(seabed, p / depthExtent + 0.5).r;
      vec2 wind = coastal ? swellDirection : vec2(0.92, 0.392);
      vec2 across = vec2(-wind.y, wind.x);
      // Keep wind glints in world space. Bent wave fronts can stretch a
      // single bright facet into a long ribbon behind an island.
      vec2 windUv = vec2(dot(p, wind), dot(p, across)) + 2.0 * wavePhase - vec2(waveDrift, 0.0);
      vec2 uv = windUv;
      // Coastal waves follow fronts bent by the shore, gathering where they
      // converge and calming where they spread.
      float spreading = 1.0;
      if (coastal) {
        vec2 q = p / swellExtent + 0.5;
        vec2 texel = vec2(1.0 / swellSize, 0.0);
        float span = 2.0 * texel.x * swellExtent;
        vec2 changeX = (swellOffset(q + texel.xy) - swellOffset(q - texel.xy)) / span;
        vec2 changeZ = (swellOffset(q + texel.yx) - swellOffset(q - texel.yx)) / span;
        uv += swellOffset(q);
        across += vec2(changeX.y, changeZ.y);
        wind += vec2(changeX.x, changeZ.x);
        spreading = clamp(sqrt(length(across)), 0.15, 1.3);
        wind *= min(1.0, 1.6 / length(wind));
        across *= min(1.0, 1.6 / length(across));
      }
      // Fade each octave before its wavelength approaches two pixels.
      vec2 footprint = fwidth(uv);
      vec2 slope = 0.012 * waveOctave(uv - 14.4, vec2(1.85, 4.4), footprint);
      if (coastal) {
        // Broad patches of quiet water separate occasional groups of
        // waves. Let the groups drift more slowly than individual crests.
        vec2 drift = p - swellDirection * waveDrift * 0.5;
        float group = smoothstep(0.48, 0.82, valueNoise(drift / 30.0 + wavePhase));
        float exposure = mix(0.25, 1.0, smoothstep(0.05, 0.45, depthFraction));
        // Keep the crests irregular as they bend around headlands.
        // Vary the phase in world space so converging fronts do not
        // turn into concentric rings along a reef.
        vec2 wander = uv + 5.6 * vec2(valueNoise(drift / 10.0), valueNoise(drift / 10.0 + 9.1));
        vec2 waves = vec2(0.0);
        float total = 0.0;
        for (int i = 0; i < 6; i++) {
          float n = float(i);
          float angle = 0.95 * (fract(n * 0.618 + 0.31) - 0.5) * 2.0;
          float wavelength = 7.0 + 9.0 * fract(n * 0.382 + 0.17);
          vec2 heading = vec2(cos(angle), sin(angle)) * (6.2832 / wavelength);
          float phase = dot(wander, heading) + 6.2832 * hashWave(vec2(n, 3.7));
          float weight = wavelength * (1.0 - smoothstep(0.15, 0.4, length(footprint) / wavelength));
          waves += weight * cos(phase) * (1.0 + 0.35 * sin(phase)) * heading;
          total += wavelength;
        }
        slope += waves * (mix(0.07, 0.34, group) * exposure * spreading / total);
      } else {
        slope += 0.24 * waveOctave(uv, vec2(0.175, 0.3), footprint)
               + 0.05 * waveOctave(uv + 24.2, vec2(0.55, 1.0), footprint);
      }
      vec2 tilt = (slope.x * wind + slope.y * across) * mix(0.10, 0.30, depthFraction);
      // Small wind ripples cross the swell independently of the shoreline.
      if (coastal) tilt += 0.018 * waveOctave(p - swellDirection * waveDrift, vec2(0.5, 0.85), fwidth(p));
      // Ease the steepest facets back where several crests meet.
      tilt *= inversesqrt(1.0 + 100.0 * dot(tilt, tilt));
      // Perspective views see the surface along a different ray at every point.
      vec3 eye = isOrthographic ? viewDirection : normalize(cameraPosition - waterPoint);
      vec3 n = faceforward(normalize(waterNormal), -eye, normalize(waterNormal));
      vec3 waveNormal = normalize(n + vec3(tilt.x, 0.0, tilt.y) * ripple);
      diffuseColor.rgb = deepWater;
    `,
          )
          .replace(
            "#include <opaque_fragment>",
            `
      vec3 reflected = reflect(-eye, waveNormal);
      float facing = clamp(dot(eye, waveNormal), 0.0, 1.0);
      float fresnel = 0.035 + 0.965 * pow(1.0 - facing, 4.0);
      // Turbulent falling water scatters the sky reflection.
      if (abs(n.y) < 0.5) fresnel *= 0.35;
      vec3 skyLight = textureCube(skyMap, reflected).rgb;
      float sparkle = pow(max(dot(reflected, sunlight), 0.0), 90.0);
      // Wave facets that turn a low sun toward the eye form a narrow column
      // below it. Nearer glints need steeper facets, so the column reaches
      // further toward the viewer on rougher water and breaks into sparkles.
      float glints = 0.0;
      if (glitter > 0.0) {
        vec2 toSun = normalize(sunlight.xz);
        float bearing = abs(dot(normalize(reflected.xz), vec2(-toSun.y, toSun.x)));
        float rise = max(reflected.y - sunlight.y, 0.0);
        float reach = 0.16 * ripple;
        float scattered = smoothstep(0.0, 2.0 * reach, rise);
        // Distant facets smaller than a pixel blend into an even shimmer.
        vec2 facets = windUv * vec2(0.75, 1.5);
        float resolved = 1.0 - smoothstep(0.4, 1.0, max(fwidth(facets).x, fwidth(facets).y));
        float threshold = mix(0.35, 0.9, scattered);
        float lit = mix(1.0 - threshold, step(threshold, hashWave(floor(facets))), resolved);
        float edge = bearing + 0.012 * resolved * (hashWave(floor(windUv * vec2(0.35, 0.7)) + 5.3) - 0.5);
        // The column fades into the haze just below the sun.
        float fade = smoothstep(0.0, 0.035, rise);
        // Water beyond the depth map continues its edge: open sea, or the
        // plane hidden under the land behind a shore.
        if (any(greaterThan(abs(p / depthExtent), vec2(0.5)))) fade *= smoothstep(0.05, 0.3, depthFraction);
        glints = glitter * 1.2 * exp(-pow(edge / 0.018, 2.0)) * exp(-rise / reach) * lit * fade;
      }
      #ifdef PLANAR_REFLECTION
      if (planarEnabled) {
        vec2 reflectedUv = planarPoint.xy / planarPoint.w + tilt * (0.06 * ripple);
        if (all(greaterThanEqual(reflectedUv, vec2(0.0))) && all(lessThanEqual(reflectedUv, vec2(1.0)))) {
          vec4 mirror = texture2D(planarMap, reflectedUv);
          skyLight = mirror.rgb + skyLight * (1.0 - mirror.a);
          sparkle *= 1.0 - mirror.a;
          glints *= 1.0 - mirror.a;
        }
      }
      #endif
      float pathLength = 12.0 * depthFraction / max(facing, 0.22);
      float body = abs(n.y) < 0.5 ? 0.43 : 1.0 - exp(-0.15 * pathLength);
      diffuseColor.a = fresnel + (1.0 - fresnel) * body;
      outgoingLight = (outgoingLight * body * (1.0 - fresnel) + skyLight * fresnel + glintTint * sparkle * cloudSun)
                    / max(diffuseColor.a, 0.001);
      #include <opaque_fragment>
    `,
          )
          .replace(
            "#include <fog_fragment>",
            `#include <fog_fragment>
      // The glints shine through the haze like the sun above them.
      gl_FragColor.rgb += glintTint * glints * cloudSun / max(gl_FragColor.a, 0.001);
      gl_FragColor.a *= 1.0 - smoothstep(0.4, 1.0, distance(waterPoint, cameraPosition) / seaReach);`,
          );
    };
    material.customProgramCacheKey = () => (reflector ? "water-planar" : "water-sky");
    receiveCloudShadows(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.position.y = height ?? 0;
    if (reflector) reflector.rotation.x = -Math.PI / 2;
    waters.set(mesh, reflector ? { reflector, enabled } : null);
    material.addEventListener("dispose", () => {
      waters.delete(mesh);
      reflector?.dispose();
    });
    return mesh;
  }

  const sea = createSurface(new THREE.PlaneGeometry(1600, 1600), 0);
  sea.rotation.x = -Math.PI / 2;

  function renderReflections(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    const visibleWater = [];
    for (const [mesh, capture] of waters) {
      if (mesh.visible) visibleWater.push(mesh);
      if (!capture) continue;
      mesh.updateMatrixWorld();
      capture.enabled.value = mesh.visible && camera.position.y > mesh.position.y && frustum.intersectsObject(mesh);
    }

    const background = scene.background;
    const clearAlpha = renderer.getClearAlpha();
    // Use the sky cube map where the capture contains no landscape.
    scene.background = null;
    renderer.setClearAlpha(0);
    for (const mesh of visibleWater) mesh.visible = false;
    try {
      for (const [mesh, capture] of waters) {
        if (!capture?.enabled.value) continue;
        const { reflector } = capture;
        reflector.position.y = mesh.position.y;
        reflector.updateMatrixWorld();
        // The Reflector callback only uses renderer, scene and camera.
        Reflect.apply(reflector.onBeforeRender, reflector, [renderer, scene, camera]);
      }
    } finally {
      for (const mesh of visibleWater) mesh.visible = true;
      renderer.setClearAlpha(clearAlpha);
      scene.background = background;
    }
  }
  function showSwell({ texture, direction, extent }: Swell) {
    surface.swell.value = texture;
    surface.swellSize.value = texture.image.width;
    surface.swellExtent.value = extent;
    surface.swellDirection.value = direction;
  }
  return { sea, surface, createSurface, renderReflections, showSwell };
}
