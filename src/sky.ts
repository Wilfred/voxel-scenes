import { cloudShadows } from "./cloud-shadows";
import * as THREE from "three";
import { seededRandom } from "./random";
import type { LightingPreset } from "./lighting";

// The vista fog thickens with depth beyond its near distance and never
// quite hides the land, so the far ground keeps a trace of its colour up
// to the skyline.
const fogCap = 0.8;
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(
  "float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );",
  `float fogFactor = ${fogCap} * ( 1.0 - exp( - max( vFogDepth - fogNear, 0.0 ) / fogFar ) );`,
);

const skyShader = `
  uniform vec3 horizon, zenith, glow, sun, haze;
  uniform float lowSun, discShown;
  vec3 skyColor(vec3 d) {
    vec3 color=mix(horizon,zenith,smoothstep(0.0,0.5,d.y));
    float facing=max(dot(d,sun),0.0);
    color=mix(color,glow,0.35*pow(facing,9.0)*smoothstep(-0.01,0.02,d.y));
    // A sun on the horizon warms the sky around it and along the skyline,
    // and its disc pales toward white.
    color=mix(color,glow,lowSun*0.55*pow(facing,40.0)*smoothstep(-0.03,0.02,d.y));
    color=mix(color,glow,lowSun*0.3*exp(-abs(d.y)*30.0)*pow(facing,2.0));
    vec3 disc=mix(glow,vec3(1.0,0.96,0.84),0.6*lowSun);
    color=mix(color,disc,discShown*0.92*smoothstep(0.99980-lowSun*0.0001,0.99995-lowSun*0.00012,facing));
    // Below the skyline, reflections and clouds see the haze.
    color=mix(haze,color,smoothstep(-0.002,0.002,d.y));
    return color;
  }
`;

// Draw the vista sky at screen resolution and bake its reflection for the water.
// Translation and zoom never bring the cloud layer down into the landscape.
export function createSky(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const uniforms = {
    horizon: { value: new THREE.Color() },
    haze: { value: new THREE.Color() },
    zenith: { value: new THREE.Color() },
    sun: { value: new THREE.Vector3() },
    glow: { value: new THREE.Color() },
    lowSun: { value: 0 },
    discShown: { value: 1 },
  };
  const groundUniforms = {
    land: { value: new THREE.Color() },
    sea: { value: new THREE.Color() },
    eye: { value: new THREE.Vector3() },
    forward: { value: new THREE.Vector3() },
    vista: { value: 0 },
    openSea: { value: 0 },
    ripple: { value: 1 },
    relief: { value: 0 },
    extent: { value: 100 },
    cell: { value: 1 },
    groundHeight: { value: 0 },
    fogNear: { value: 0 },
    fogScale: { value: 1 },
    depthExtent: { value: 64 },
    seabed: { value: null as THREE.Texture | null },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(190, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...groundUniforms },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 direction;
      void main(){direction=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader:
        skyShader +
        `
      uniform vec3 land, sea, eye, forward;
      uniform float vista, openSea, ripple, relief, extent, cell, groundHeight, fogNear, fogScale, depthExtent;
      uniform sampler2D seabed;
      varying vec3 direction;
      // A vista's ground runs on past the landscape to the skyline, as land
      // or open sea like the edge of the landscape it continues, under the
      // same fog as the terrain.
      float hash(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 q){
        vec2 cell=floor(q),f=fract(q),u=f*f*(3.0-2.0*f);
        return mix(mix(hash(cell),hash(cell+vec2(1,0)),u.x),mix(hash(cell+vec2(0,1)),hash(cell+1.0),u.x),u.y);
      }
      float fogAt(float t,vec3 d){
        return ${fogCap}*(1.0-exp(-max(t*dot(d,forward)-fogNear,0.0)/fogScale));
      }
      // Open sea continues a wide stretch of water just inside the map's
      // edge, not a stream leaving it or the rim of the map.
      float openAt(vec2 p){
        vec2 q=clamp(p/depthExtent,-0.36,0.36)+0.5;
        float depth=0.0;
        for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)depth+=texture2D(seabed,q+0.05*vec2(i,j)).r;
        return openSea*smoothstep(0.05,0.3,depth/25.0);
      }
      // Woods and fields shrink toward the skyline.
      vec3 fieldsAt(vec2 p){
        vec2 site=p/(groundHeight+fogScale*0.08);
        float cover=smoothstep(0.35,0.75,noise(site)*0.7+noise(site*3.1)*0.3);
        return land*mix(1.08,0.62,cover);
      }
      // Rings of voxel hills around the landscape, each further ring higher
      // and hazier, stepped in whole terrain cells.
      float ridgeHeight(vec2 p,float ring){
        float along=floor(atan(p.y,p.x)*length(p)/cell)*cell;
        float scale=40.0+20.0*ring;
        float rise=noise(vec2(along/scale,ring*7.3))*0.65+noise(vec2(along/(scale*0.3),ring*3.1+5.0))*0.35;
        float amplitude=max(relief,4.0*cell)*(0.7+0.5*ring);
        return groundHeight+floor(amplitude*smoothstep(0.25,0.85,rise)/cell)*cell;
      }
      vec3 distantGround(vec3 d){
        vec2 across=normalize(d.xz);
        float b=dot(eye.xz,across);
        float c0=dot(eye.xz,eye.xz);
        for(int i=0;i<4;i++){
          float ring=float(i);
          float radius=extent*(1.25+0.6*ring*ring+0.4*ring);
          float t=-b+sqrt(max(b*b-c0+radius*radius,0.0));
          vec2 p=eye.xz+t*across;
          float top=ridgeHeight(p,ring);
          float rise=eye.y+t*d.y/length(d.xz);
          if(rise<top&&openAt(p)<0.5){
            float shade=mix(0.85,1.0,smoothstep(top-3.0*cell,top,rise));
            return mix(fieldsAt(p)*shade,haze,fogAt(t/length(d.xz),d));
          }
        }
        if(d.y>=0.0) return vec3(-1.0);
        float t=(eye.y-groundHeight)/max(-d.y,1e-5);
        vec2 p=eye.xz+t*d.xz;
        float open=openAt(p);
        vec3 color=mix(mix(fieldsAt(p),sea,open),haze,fogAt(t,d));
        // The glitter below a low sun runs on to the skyline. As on the sea
        // plane, it shortens on calmer water, here as an even shimmer of
        // facets too small to see.
        vec2 toSun=normalize(sun.xz);
        float bearing=abs(dot(normalize(d.xz),vec2(-toSun.y,toSun.x)));
        float glintRise=max(-d.y-sun.y,0.0);
        float threshold=mix(0.35,0.9,smoothstep(0.0,0.32*ripple,glintRise));
        float glints=0.6*(1.0-threshold)*exp(-pow(bearing/0.018,2.0))*exp(-glintRise/(0.16*ripple));
        return color+glow*lowSun*open*glints*step(0.0,dot(d.xz,toSun));
      }
      void main(){
        vec3 d=normalize(direction);
        vec3 color=skyColor(d);
        if(vista>0.5){
          vec3 ground=distantGround(d);
          // Soften the sea's skyline by a pixel; ridges above it stand sharp.
          float edge=fwidth(d.y);
          if(ground.r>=0.0) color=d.y<0.0?mix(ground,color,smoothstep(-edge,edge,d.y)):ground;
        }
        gl_FragColor=vec4(color,1.0);
        #include <colorspace_fragment>
      }`,
    }),
  );
  const sun = new THREE.DirectionalLight();
  const fill = new THREE.HemisphereLight();
  scene.add(dome, sun, fill);
  const target = new THREE.WebGLCubeRenderTarget(1024, {
    generateMipmaps: true,
    magFilter: THREE.NearestFilter,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const camera = new THREE.CubeCamera(0.1, 230, target);
  // Blend the visible cloud face with its sky ray once. Opaque depth testing
  // hides the tiers behind that face, so their opacity never accumulates.
  const cloudMaterial = new THREE.MeshLambertMaterial();
  cloudMaterial.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "varying vec3 skyDirection;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nskyDirection = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader =
      skyShader +
      "varying vec3 skyDirection;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        "outgoingLight = mix(skyColor(normalize(skyDirection)), outgoingLight, 0.56);\n#include <opaque_fragment>",
      );
  };
  const clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(), cloudMaterial, 24 * 4);
  const matrix = new THREE.Matrix4();
  scene.add(clouds);
  clouds.layers.enable(1);
  const shadows = cloudShadows(renderer, scene);
  let shadowDensity = 1;
  let previous = "";
  let lastCloudFrame = -1;
  // The distant layer moves less than a pixel between cube map updates.
  function drift(seconds: number) {
    const frame = Math.floor(seconds);
    if (frame === lastCloudFrame) return false;
    lastCloudFrame = frame;
    clouds.rotation.y = frame * 0.00009;
    // Water breaks the reflection of a low sun into glints of its own.
    uniforms.discShown.value = uniforms.lowSun.value ? 0 : 1;
    camera.update(renderer, scene);
    uniforms.discShown.value = 1;
    shadows.update(uniforms.sun.value, shadowDensity);
    return true;
  }
  function update(seed: number, preset: LightingPreset, horizon: number, haze: number, density: number) {
    const key = JSON.stringify([seed, preset, horizon, haze, density]);
    if (key === previous) return;
    previous = key;
    shadowDensity = density;
    const random = seededRandom(seed ^ 0x1e597c);
    uniforms.horizon.value.setHex(horizon);
    uniforms.haze.value.setHex(haze);
    uniforms.zenith.value.setHex(preset.zenith);
    uniforms.glow.value.setHex(preset.sunlight);
    uniforms.lowSun.value = preset.onHorizon ? 1 : 0;
    uniforms.sun.value.set(...preset.position).normalize();
    sun.position.copy(uniforms.sun.value);
    sun.color.setHex(preset.sunlight);
    sun.intensity = 0.38 * preset.sun;
    fill.color.setHex(preset.horizon);
    fill.groundColor.setHex(preset.cloudShade);
    fill.intensity = 1.7;
    let count = 0;
    for (let i = 0; i < 24; i++) {
      const angle = ((i + random() * 0.6) * Math.PI) / 12;
      const radius = i % 2 ? 110 : 83;
      const x = Math.round(Math.cos(angle) * radius),
        z = Math.round(Math.sin(angle) * radius);
      const base = 2 + Math.floor(random() * 3) + (i % 2) * 2;
      const width = 7 + Math.floor(random() * 9),
        depth = 5 + Math.floor(random() * 7);
      const show = random() < preset.cloudCover;
      for (let tier = 0; tier < 4; tier++) {
        const offsetX = Math.floor(random() * 6) - 2,
          offsetZ = Math.floor(random() * 4) - 1;
        if (!show) continue;
        const w = width + (tier === 0 ? 4 : -tier),
          d = depth + 2 - tier;
        matrix.makeScale(w, 1, d).setPosition(x + tier * 2 + offsetX + w / 2, base + tier + 0.5, z + offsetZ + d / 2);
        clouds.setMatrixAt(count++, matrix);
      }
    }
    clouds.count = count;
    clouds.instanceMatrix.needsUpdate = true;
    clouds.computeBoundingSphere();
    lastCloudFrame = -1;
    drift(0);
  }
  const skyCamera = new THREE.PerspectiveCamera();
  skyCamera.far = 230;
  function renderVista(view: THREE.PerspectiveCamera) {
    skyCamera.quaternion.copy(view.quaternion);
    skyCamera.fov = view.fov;
    skyCamera.aspect = view.aspect;
    skyCamera.zoom = view.zoom;
    skyCamera.view = view.view;
    skyCamera.updateProjectionMatrix();
    groundUniforms.eye.value.copy(view.position);
    view.getWorldDirection(groundUniforms.forward.value);
    groundUniforms.vista.value = 1;
    renderer.render(scene, skyCamera);
    groundUniforms.vista.value = 0;
  }
  type Ground = {
    land: THREE.Color;
    sea?: THREE.Color;
    ripple: number;
    height: number;
    relief: number;
    extent: number;
    cell: number;
    fogNear: number;
    fogScale: number;
  };
  function ground(
    { land, sea, ripple, height, relief, extent, cell, fogNear, fogScale }: Ground,
    depth: THREE.Texture,
    depthExtent: number,
  ) {
    groundUniforms.openSea.value = sea ? 1 : 0;
    groundUniforms.ripple.value = ripple;
    groundUniforms.relief.value = relief;
    groundUniforms.extent.value = extent;
    groundUniforms.cell.value = cell;
    groundUniforms.land.value.copy(land);
    if (sea) groundUniforms.sea.value.copy(sea);
    groundUniforms.groundHeight.value = height;
    groundUniforms.fogNear.value = fogNear;
    groundUniforms.fogScale.value = fogScale;
    groundUniforms.seabed.value = depth;
    groundUniforms.depthExtent.value = depthExtent;
  }
  return { texture: target.texture, update, drift, renderVista, ground, receiveCloudShadows: shadows.receive };
}
