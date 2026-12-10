import { palette } from "./palette";
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

// Water depth sampled on a square of side `extent` centred at the origin.
export type DepthMap = { texture: THREE.DataTexture; extent: number };

export function depthTexture(samples: Uint8Array, size: number) {
  const texture = new THREE.DataTexture(samples, size, size, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Sample at least once per terrain cell so the whole channel has a depth.
export function riverDepthMap(depthAt: (x: number, z: number) => number, extent: number): DepthMap {
  const size = THREE.MathUtils.clamp(Math.ceil(extent), 128, 2048);
  const samples = new Uint8Array(size * size);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.floor((((i % size) + 0.5) / size - 0.5) * extent + 0.5);
    const z = Math.floor(((Math.floor(i / size) + 0.5) / size - 0.5) * extent + 0.5);
    samples[i] = Math.round(255 * THREE.MathUtils.clamp(depthAt(x, z) / 6, 0, 1));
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
  const size = THREE.MathUtils.clamp(Math.ceil(extent / 2), 96, 320);
  const count = size * size;
  const cell = extent / size;
  const position = (i: number) => ((i + 0.5) / size - 0.5) * extent;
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
  for (let k = 0; k < count; k++) slowness[k] = dry[k] ? 20 : 1 / THREE.MathUtils.clamp((shore[k] * cell) / 40, 0.1, 1);

  direction = direction.clone().normalize();
  const across = new THREE.Vector2(-direction.y, direction.x);
  const along = (k: number) => position(k % size) * direction.x + position(Math.floor(k / size)) * direction.y;
  const side = (k: number) => position(k % size) * across.x + position(Math.floor(k / size)) * across.y;
  // A straight front enters across the upwind edges.
  const entering = (k: number) => {
    const i = k % size;
    const j = Math.floor(k / size);
    const inward =
      (i === 0 ? direction.x : 0) -
      (i === size - 1 ? direction.x : 0) +
      (j === 0 ? direction.y : 0) -
      (j === size - 1 ? direction.y : 0);
    return inward > 0.01;
  };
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

  const samples = new Uint16Array(count * 2);
  for (let k = 0; k < count; k++) {
    samples[k * 2] = THREE.DataUtils.toHalfFloat(THREE.MathUtils.clamp(arrival[k] - along(k), -500, 500));
    samples[k * 2 + 1] = THREE.DataUtils.toHalfFloat(THREE.MathUtils.clamp(ray[k] - side(k), -500, 500));
  }
  const swell = new THREE.DataTexture(samples, size, size, THREE.RGFormat, THREE.HalfFloatType);
  swell.magFilter = swell.minFilter = THREE.LinearFilter;
  swell.needsUpdate = true;
  return { texture: swell, direction, extent };
}

function upwind(arrival: Float64Array, k: number, a: number, b: number) {
  const from = arrival[a] < arrival[b] ? a : b;
  return { from, weight: Math.max(arrival[k] - arrival[from], 0) };
}

// Approximate distances in cells from the nearest marked cell, in two passes.
function chamferDistance(size: number, marked: Uint8Array) {
  const distance = Float32Array.from(marked, m => (m ? 0 : Infinity));
  const reach = (k: number, n: number, step: number) => {
    if (distance[n] + step < distance[k]) distance[k] = distance[n] + step;
  };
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
function travelTimes(size: number, cell: number, slowness: Float32Array, source: (k: number) => number | undefined) {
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

// Retain Three's lighting and island shadows underneath the reflected sky.
export function createWater(skyMap: THREE.CubeTexture, receiveCloudShadows: (material: THREE.Material) => void) {
  const surface = {
    depth: { value: null as THREE.Texture | null },
    depthExtent: { value: 64 },
    deep: { value: new THREE.Color() },
    sun: { value: new THREE.Vector3() },
    eye: { value: new THREE.Vector3() },
    ripple: { value: 1 },
    coastal: { value: false },
    drift: { value: 0 },
    phase: { value: 0 },
    swell: { value: null as THREE.Texture | null },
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
        glintTint: { value: new THREE.Color(palette.light.sunGlint) },
        swellCrest: { value: new THREE.Color(palette.water.swellCrest) },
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
      uniform vec3 glintTint, swellCrest;
      uniform vec3 deepWater, sunlight, viewDirection;
      uniform float waveDrift, wavePhase, ripple, depthExtent;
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
      vec2 uv = vec2(dot(p, wind), dot(p, across));
      // Coastal waves follow fronts bent by the shore, with long crests that
      // gather where they converge and fade where they spread.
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
        wind *= min(1.0, 6.0 / length(wind));
        across *= min(1.0, 6.0 / length(across));
      }
      uv += wavePhase - vec2(waveDrift, 0.0);
      // Fade each octave before its wavelength approaches two pixels.
      vec2 footprint = fwidth(uv);
      vec2 slope = (coastal ? 0.12 : 0.16) * waveOctave(uv, coastal ? vec2(0.5, 0.45) : vec2(0.35, 0.6), footprint)
                 + 0.049 * waveOctave(uv + 12.1, vec2(1.1, 2.0), footprint)
                 + 0.014 * waveOctave(uv - 7.2, vec2(3.7, 8.8), footprint);
      vec2 tilt = (slope.x * wind + slope.y * across) * mix(0.10, 0.30, depthFraction);
      // Swell from the open sea: long, gently curving crests several voxels
      // apart, each a narrow ridge between broad troughs, running in long
      // segments that taper at their ends.
      float crest = 0.0;
      if (coastal) {
        float bend = 0.9 * sin(uv.y * 0.11 + 1.7) + 0.5 * sin(uv.y * 0.047 - uv.x * 0.05);
        float phase = 6.2832 * uv.x / 5.5 + bend;
        float wave = 0.5 + 0.5 * cos(phase);
        float resolved = 1.0 - smoothstep(0.6, 2.4, fwidth(phase));
        float segments = smoothstep(0.3, 0.7, valueNoise(vec2(uv.y / 14.0, uv.x / 9.0) + wavePhase));
        // Swell arrives in sets of larger waves.
        float sets = 0.75 + 0.25 * sin(6.2832 * uv.x / 38.0 + 0.6 * bend);
        float open = smoothstep(0.05, 0.4, depthFraction);
        float strength = open * spreading * mix(0.2, 1.0, segments) * sets * resolved;
        crest = strength * pow(wave, 6.0);
        // The ridge's front face is steeper than its back.
        float face = -sin(phase) * pow(wave, 3.0) * (sin(phase) > 0.0 ? 0.7 : 1.3);
        tilt += 0.09 * strength * face * wind;
      }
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
      #ifdef PLANAR_REFLECTION
      if (planarEnabled) {
        vec2 reflectedUv = planarPoint.xy / planarPoint.w + tilt * (0.06 * ripple);
        if (all(greaterThanEqual(reflectedUv, vec2(0.0))) && all(lessThanEqual(reflectedUv, vec2(1.0)))) {
          vec4 mirror = texture2D(planarMap, reflectedUv);
          skyLight = mirror.rgb + skyLight * (1.0 - mirror.a);
          sparkle *= 1.0 - mirror.a;
        }
      }
      #endif
      float pathLength = 6.0 * depthFraction / max(facing, 0.22);
      float body = abs(n.y) < 0.5 ? 0.43 : 1.0 - exp(-0.30 * pathLength);
      diffuseColor.a = fresnel + (1.0 - fresnel) * body;
      outgoingLight = (outgoingLight * body * (1.0 - fresnel) + skyLight * fresnel + glintTint * sparkle * cloudSun)
                    / max(diffuseColor.a, 0.001);
      // Light through the thin top of each crest tints it toward turquoise.
      outgoingLight = mix(outgoingLight, swellCrest * (0.55 + 0.45 * skyLight), 0.25 * crest * ripple);
      #include <opaque_fragment>
    `,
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

  const sea = createSurface(new THREE.PlaneGeometry(800, 800), 0);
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
