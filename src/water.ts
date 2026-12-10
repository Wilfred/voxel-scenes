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

// The local wind blows across every scene's water from this direction.
const wind = new THREE.Vector2(0.92, 0.392);

// A swell from the open sea, as each crest's delay behind a straight front
// once the shallows slow it, its offset across the front as its rays bend,
// the distance to the nearest shore, and the share of its energy left
// after crossing reefs and flats. Crests turn to run along the shore before
// they reach it, wrap around headlands and islands, and die away in lagoons.
export type Swell = { texture: THREE.DataTexture; direction: THREE.Vector2; extent: number };

export function emptySwell(): Swell {
  const half = THREE.DataUtils.toHalfFloat;
  const texture = new THREE.DataTexture(
    new Uint16Array([0, 0, half(100), half(1)]),
    1,
    1,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.needsUpdate = true;
  return { texture, direction: wind.clone(), extent: 1 };
}

// The swell travels from deep water toward the land, or along `fallback`
// where deep water surrounds the land.
export function swellMap({ texture, extent: depthExtent }: DepthMap, fallback: THREE.Vector2): Swell {
  const { data: depths, width: depthSize } = texture.image as { data: Uint8Array; width: number };
  // Cover the sea well beyond the depth map, so the bent front behind the
  // land straightens out again before the edges.
  const extent = 2.5 * depthExtent;
  const depthAt = (worldX: number, worldZ: number) => {
    const u = worldX / depthExtent + 0.5;
    const v = worldZ / depthExtent + 0.5;
    const x = THREE.MathUtils.clamp(u * depthSize - 0.5, 0, depthSize - 1);
    const y = THREE.MathUtils.clamp(v * depthSize - 0.5, 0, depthSize - 1);
    const i = Math.min(Math.floor(x), depthSize - 2);
    const j = Math.min(Math.floor(y), depthSize - 2);
    const fx = x - i;
    const fy = y - j;
    const at = (a: number, b: number) => (depths[b * depthSize + a] / 255) * 6;
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(i, j), at(i + 1, j), fx),
      THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), fx),
      fy,
    );
  };

  const size = THREE.MathUtils.clamp(Math.ceil(extent * 1.2), 128, 768);
  const count = size * size;
  const cell = extent / size;
  const position = (i: number) => ((i + 0.5) / size - 0.5) * extent;
  const depth = new Float32Array(count);
  const land = new THREE.Vector2();
  const deep = new THREE.Vector2();
  let landWeight = 0;
  let deepWeight = 0;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const d = (depth[j * size + i] = depthAt(position(i), position(j)));
      const shallow = THREE.MathUtils.clamp(1 - d / 3, 0, 1);
      land.x += shallow * position(i);
      land.y += shallow * position(j);
      landWeight += shallow;
      deep.x += (1 - shallow) * position(i);
      deep.y += (1 - shallow) * position(j);
      deepWeight += 1 - shallow;
    }
  }
  const onshore = land.divideScalar(Math.max(landWeight, 1)).sub(deep.divideScalar(Math.max(deepWeight, 1)));
  const direction = onshore.addScaledVector(fallback.clone().normalize(), 0.1 * extent).normalize();
  const across = new THREE.Vector2(-direction.y, direction.x);

  const dry = (k: number) => depth[k] < 0.2;
  const shore = travelTimes(size, cell, new Float32Array(count).fill(1), k => (dry(k) ? 0 : undefined));
  // Waves slow in water shallower than about half their length. The voxel
  // shores drop away steeply, so a band of water along every shore slows them
  // as a gently shelving beach would, and turns them to meet it.
  const slowness = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const shelving = Math.min(depth[k], 0.06 * shore[k]);
    slowness[k] = dry(k) ? 20 : 1 / THREE.MathUtils.clamp(shelving / 2.5, 0.1, 1);
  }
  const front = (i: number, j: number) => position(i) * direction.x + position(j) * direction.y;
  const side = (i: number, j: number) => position(i) * across.x + position(j) * across.y;
  // A straight front enters across the upwind edges of the map.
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
  const arrival = travelTimes(size, cell, slowness, k =>
    entering(k) ? front(k % size, Math.floor(k / size)) : undefined,
  );

  // Carry each ray's position across the front, and its energy, outward from
  // the upwind edges in order of arrival.
  const ray = new Float64Array(count);
  const energy = new Float32Array(count);
  const order = Uint32Array.from({ length: count }, (_, k) => k).sort((a, b) => arrival[a] - arrival[b]);
  for (const k of order) {
    const i = k % size;
    const j = Math.floor(k / size);
    if (entering(k)) {
      ray[k] = side(i, j);
      energy[k] = 1;
      continue;
    }
    const upwind = (a: number, b: number) => {
      const n = arrival[a] < arrival[b] ? a : b;
      return { n, weight: Math.max(arrival[k] - arrival[n], 0) };
    };
    const x = upwind(i > 0 ? k - 1 : k, i < size - 1 ? k + 1 : k);
    const y = upwind(j > 0 ? k - size : k, j < size - 1 ? k + size : k);
    const total = x.weight + y.weight;
    if (!(total > 0) || !Number.isFinite(total)) {
      ray[k] = side(i, j);
      continue;
    }
    // Reefs, sandbars and flats take the strength out of the waves.
    const loss = dry(k) ? 3 : 0.2 * Math.max(0, 1.5 - depth[k]);
    ray[k] = (x.weight * ray[x.n] + y.weight * ray[y.n]) / total;
    energy[k] = ((x.weight * energy[x.n] + y.weight * energy[y.n]) / total) * Math.exp(-loss * cell);
  }

  const half = THREE.DataUtils.toHalfFloat;
  const samples = new Uint16Array(count * 4);
  for (let k = 0; k < count; k++) {
    const i = k % size;
    const j = Math.floor(k / size);
    samples[k * 4] = half(THREE.MathUtils.clamp(arrival[k] - front(i, j), -500, 500));
    samples[k * 4 + 1] = half(THREE.MathUtils.clamp(ray[k] - side(i, j), -500, 500));
    samples[k * 4 + 2] = half(Math.min(shore[k], 100));
    samples[k * 4 + 3] = half(energy[k]);
  }
  const swell = new THREE.DataTexture(samples, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  swell.magFilter = swell.minFilter = THREE.LinearFilter;
  swell.needsUpdate = true;
  return { texture: swell, direction, extent };
}

// First-arrival times of a front from its sources across a square grid, solving the eikonal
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
  for (let pass = 0; pass < 12; pass++) {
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
    swellDirection: { value: wind.clone() },
    foam: { value: new THREE.Color(palette.water.foam) },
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
        surf: surface.foam,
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
      uniform vec3 glintTint, surf;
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
      // The bent front fades to a straight one beyond the edges of the map.
      vec4 swellField(vec2 q) {
        vec2 edge = min(q, 1.0 - q);
        float inside = smoothstep(0.0, 0.08, min(edge.x, edge.y));
        vec4 field = texture2D(swell, q);
        return vec4(field.rg * inside, field.b, mix(1.0, field.a, inside));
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
      // Waves travel along a front that the shore bends: travel measures
      // distance along the rays and drift across them.
      vec2 toward = coastal ? swellDirection : vec2(0.92, 0.392);
      vec2 sideways = vec2(-toward.y, toward.x);
      vec2 q = p / swellExtent + 0.5;
      vec4 field = vec4(0.0, 0.0, 100.0, 1.0);
      vec2 front = toward;
      vec2 ray = sideways;
      float spreading = 1.0;
      if (coastal) {
        vec2 texel = vec2(1.0 / swellSize, 0.0);
        float span = 2.0 * texel.x * swellExtent;
        field = swellField(q);
        vec2 changeX = (swellField(q + texel.xy).rg - swellField(q - texel.xy).rg) / span;
        vec2 changeZ = (swellField(q + texel.yx).rg - swellField(q - texel.yx).rg) / span;
        // Waves shorten and steepen as they slow.
        front += vec2(changeX.x, changeZ.x);
        ray += vec2(changeX.y, changeZ.y);
        front *= min(1.0, 6.0 / length(front));
        // Waves gather where rays converge and fade where they spread, as in
        // the shadow behind an island.
        spreading = clamp(sqrt(length(ray)), 0.15, 1.3);
        ray *= min(1.0, 6.0 / length(ray));
      }
      float travel = dot(p, toward) + field.r;
      float drift = dot(p, sideways) + field.g;
      float shore = field.b;
      // Reefs and flats leave the water behind them calm.
      float exposure = field.a * spreading;
      vec2 uv = vec2(travel, drift) + wavePhase - vec2(waveDrift, 0.0);
      // Fade each octave before its wavelength approaches two pixels.
      vec2 footprint = fwidth(uv);
      // Swell lies in long crests across its travel; wind ripples are shorter.
      vec2 frequency = coastal ? vec2(0.7, 0.22) : vec2(0.35, 0.6);
      vec2 slope = 0.16 * waveOctave(uv, frequency, footprint)
                 + 0.049 * waveOctave(uv + 12.1, vec2(1.1, 2.0), footprint)
                 + 0.014 * waveOctave(uv - 7.2, vec2(3.7, 8.8), footprint);
      vec2 tilt = (slope.x * front + slope.y * ray) * mix(0.10, 0.30, depthFraction) * mix(0.4, 1.0, exposure);
      // Short, broken crests catch light even where the sky reflection is uniform.
      float crest = 0.0;
      float breaking = 0.0;
      if (coastal) {
        float nearShore = 1.0 - smoothstep(1.0, 10.0, shore);
        // A second swell crosses the first at an angle.
        float secondPhase = 1.47 * (0.92 * travel - 0.39 * drift - 0.65 * waveDrift) + wavePhase;
        vec2 secondFront = 0.92 * front - 0.39 * ray;
        float phase = 2.6 * (travel - waveDrift + wavePhase) + 1.3 * sin(secondPhase * 0.46)
                    + 1.2 * sin((drift + wavePhase) * 0.68);
        float resolved = 1.0 - smoothstep(0.5, 2.4, fwidth(phase));
        // Crests rise as they near the shore.
        float strength = mix(0.35, 1.0, depthFraction) * (1.0 + 1.2 * nearShore) * exposure;
        float overlap = 0.65 * cos(phase) + 0.35 * cos(secondPhase);
        crest = strength * resolved * smoothstep(0.48, 0.97, overlap);
        tilt += strength * resolved * (0.026 * front * sin(phase) + 0.017 * secondFront * sin(secondPhase));
        // Crests break into surf as they reach the shore, leaving a wash
        // along the waterline.
        float shoal = 1.0 - smoothstep(0.5, 2.5, shore);
        float wash = 1.0 - smoothstep(0.15, 0.7, shore);
        breaking = max(shoal * exposure * smoothstep(0.45, 0.75, overlap + 0.35 * shoal), mix(0.3, 0.8, exposure) * wash)
                 * (1.0 - smoothstep(0.6, 3.0, fwidth(phase)));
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
      outgoingLight += skyLight * (0.075 * crest * ripple);
      float foam = 0.9 * breaking * ripple;
      outgoingLight = mix(outgoingLight, surf * (vec3(0.5) + 0.5 * skyLight), foam);
      diffuseColor.a = mix(diffuseColor.a, 1.0, foam);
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
    surface.swellExtent.value = extent;
    surface.swell.value = texture;
    surface.swellSize.value = texture.image.width;
    surface.swellDirection.value = direction;
  }
  return { sea, surface, createSurface, renderReflections, showSwell };
}
