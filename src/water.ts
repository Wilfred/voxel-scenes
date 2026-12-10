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

// Retain Three's lighting and island shadows underneath the reflected sky.
export function createWater(skyMap: THREE.CubeTexture, receiveCloudShadows: (material: THREE.Material) => void) {
  const surface = {
    depth: { value: null as THREE.Texture | null },
    depthExtent: { value: 64 },
    deep: { value: new THREE.Color() },
    sun: { value: new THREE.Vector3() },
    eye: { value: new THREE.Vector3() },
    ripple: { value: 1 },
    // A sun on the horizon lays a path of glints across the water toward it.
    glitter: { value: 0 },
    // How far the sea reaches before it dissolves into the haze at the skyline.
    reach: { value: Infinity },
    coastal: { value: false },
    drift: { value: 0 },
    phase: { value: 0 },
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
        glintTint: { value: new THREE.Color(palette.light.sunGlint) },
        seabed: surface.depth,
        depthExtent: surface.depthExtent,
        deepWater: surface.deep,
        sunlight: surface.sun,
        viewDirection: surface.eye,
        coastal: surface.coastal,
        waveDrift: surface.drift,
        wavePhase: surface.phase,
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
      uniform sampler2D seabed;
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
      vec2 wind = vec2(0.92, 0.392);
      vec2 across = vec2(-wind.y, wind.x);
      vec2 uv = vec2(dot(p, wind), dot(p, across)) + wavePhase - vec2(waveDrift, 0.0);
      // Fade each octave before its wavelength approaches two pixels.
      vec2 footprint = fwidth(uv);
      vec2 slope = 0.16 * waveOctave(uv, vec2(0.35, 0.6), footprint)
                 + 0.049 * waveOctave(uv + 12.1, vec2(1.1, 2.0), footprint)
                 + 0.014 * waveOctave(uv - 7.2, vec2(3.7, 8.8), footprint);
      vec2 tilt = (slope.x * wind + slope.y * across) * mix(0.10, 0.30, depthFraction);
      // Short, broken crests catch light even where the sky reflection is uniform.
      float crest = 0.0;
      if (coastal) {
        // A second, oblique swell travels more slowly through the wind ripples.
        float swell = dot(uv, vec2(1.35, -0.58)) + 0.4 * waveDrift;
        float phase = 2.6 * uv.x + 1.3 * sin(swell * 0.46) + 1.2 * sin(uv.y * 0.68);
        float resolved = 1.0 - smoothstep(0.5, 2.4, fwidth(phase));
        float strength = mix(0.35, 1.0, depthFraction);
        float overlap = 0.65 * cos(phase) + 0.35 * cos(swell);
        crest = strength * resolved * smoothstep(0.48, 0.97, overlap);
        tilt += strength * resolved * (0.026 * wind * sin(phase) + 0.017 * (wind - 0.43 * across) * sin(swell));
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
        vec2 facets = uv * vec2(1.5, 3.0);
        float resolved = 1.0 - smoothstep(0.4, 1.0, max(fwidth(facets).x, fwidth(facets).y));
        float threshold = mix(0.35, 0.9, scattered);
        float lit = mix(1.0 - threshold, step(threshold, hashWave(floor(facets))), resolved);
        float edge = bearing + 0.012 * resolved * (hashWave(floor(uv * vec2(0.7, 1.4)) + 5.3) - 0.5);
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
      float pathLength = 6.0 * depthFraction / max(facing, 0.22);
      float body = abs(n.y) < 0.5 ? 0.43 : 1.0 - exp(-0.30 * pathLength);
      diffuseColor.a = fresnel + (1.0 - fresnel) * body;
      outgoingLight = (outgoingLight * body * (1.0 - fresnel) + skyLight * fresnel + glintTint * sparkle * cloudSun)
                    / max(diffuseColor.a, 0.001);
      outgoingLight += skyLight * (0.075 * crest * ripple);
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
  return { sea, surface, createSurface, renderReflections };
}
