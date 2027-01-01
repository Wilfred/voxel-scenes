import { daylight, daylightIndex, orchardSeason, type Season } from "./day";
import { contactRays } from "./contact-rays";
import { terrainDensity } from "./density";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { lightScene, lightingPresets, sunToward, type LightingPreset } from "./lighting";
import { skyColours } from "./palette";
import * as THREE from "three";
import { createWater, emptySwell, swellMap, type Swell } from "./water";
import { dailySeed } from "./random";
import { dealtSeed, unlikeSeed } from "./variety";
import { createSmoke } from "./smoke";
import { showTextures } from "./textures";
import { createSky } from "./sky";
import { screenSides, screenSize } from "./screen";
import { framingPoints, openingOffset, vistaReach, zoomToFit } from "./framing";
import { clearView } from "./sightline";
import { composeCloseup } from "./closeup";
import type { Generated } from "./landscape";
import { scenes, type Framing, type Scene } from "./scenes";

const canvas = document.querySelector("canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const page = document.querySelector<HTMLElement>(".wallpaper")!;
const toolbox = document.querySelector<HTMLElement>(".toolbox")!;
const context = canvas.getContext("webgl2", { antialias: true });
const params = new URLSearchParams(location.search);

// The vista's vertical field of view, in degrees.
const vistaFov = 36;
// The highest the horizon may sit in a vista, in clip space. Distant land
// reaches a little below it, leaving the sky about a fifth of the frame. A
// scene with mountains on its skyline can lower it.
const vistaHorizon = 0.65;

// A close-up frames a few features around the focus for small portrait
// screens such as a phone. The camera stands low beside the focus, under a
// tall sky: at a fraction of the vista's distance, looking down a few
// degrees, fitting the land within a radius of the focus, in voxels times the
// density, and setting the focus at a height in the frame, in clip space.
const closeup = { distance: 0.25, pitch: 12, radius: 4.5, focusY: -0.5 };

// A generated landscape as the page shows it.
type Landscape = {
  scene: Scene;
  generated: Generated;
  framing: Framing;
  water: THREE.Mesh[];
  swell: Swell;
  // Where the generator put the flying parts, before they are kept in frame.
  flight?: THREE.Vector3;
};

function disposeLandscape({ generated, water, swell }: Landscape) {
  for (const part of [generated.mesh, ...(generated.extras ?? []), ...water]) {
    part.removeFromParent();
    part.geometry.dispose();
    for (const material of [part.material].flat()) material.dispose();
  }
  generated.depth.texture.dispose();
  swell.texture.dispose();
}

// Wait for the browser to paint pending changes to the page. Give up after a
// moment, as a hidden page does not paint.
function painted() {
  return new Promise<void>(resolve => {
    requestAnimationFrame(() => setTimeout(resolve));
    setTimeout(resolve, 250);
  });
}

if (!context) {
  page.ariaBusy = "false";
  canvas.hidden = true;
  canvas.style.display = "none";
  document.querySelector<HTMLElement>(".scene-controls")!.hidden = true;
  toolbox.hidden = true;
  toolbox.style.display = "none";
  status.textContent = "This preview requires WebGL 2. Check that hardware acceleration is enabled in your browser.";
} else {
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const volumeLimit = Math.min(512, context.getParameter(context.MAX_3D_TEXTURE_SIZE));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const target = new THREE.Vector3();
  // A rectangular model reads as a miniature in parallel projection. Vista
  // uses perspective so the land can recede into haze.
  const modelCamera = new THREE.OrthographicCamera();
  const vistaCamera = new THREE.PerspectiveCamera(vistaFov, 16 / 9);
  // The preview takes the shape of the chosen PNG size, which defaults to
  // this screen's resolution in device pixels.
  const sizeSelect = document.querySelector<HTMLSelectElement>("#size")!;
  let thisScreen = screenSize().join("x");
  const requestedSize = params.get("size")?.match(/^[1-9]\d*x[1-9]\d*$/)?.[0];
  // List the sizes and select one. This screen's own size, either way up,
  // selects the way up it is now.
  function listSizes(selected: string) {
    if (selected === thisScreen.split("x").reverse().join("x")) selected = thisScreen;
    const sizes = new Set([
      thisScreen,
      "3840x2160",
      "2560x1600",
      "2560x1440",
      "1920x1080",
      "1280x720",
      "1024x768",
      "800x600",
      "640x480",
      selected,
    ]);
    // List sizes from the most pixels to the fewest.
    const listed = [...sizes]
      .map(value => ({ value, sides: value.split("x").map(Number) }))
      .sort(({ sides: [w1, h1] }, { sides: [w2, h2] }) => w2 * h2 - w1 * h1 || w2 - w1);
    sizeSelect.replaceChildren(
      ...listed.map(({ value, sides }) => {
        const label = sides.join(" × ") + (value === thisScreen ? " (this screen)" : "");
        return new Option(label, value);
      }),
    );
    sizeSelect.value = selected;
  }
  listSizes(requestedSize ?? thisScreen);
  function exportSize() {
    const [width, height] = sizeSelect.value.split("x").map(Number);
    return { width, height };
  }
  function aspect() {
    const { width, height } = exportSize();
    return width / height;
  }
  let camera: THREE.OrthographicCamera | THREE.PerspectiveCamera = vistaCamera;
  const sky = createSky(renderer);
  const { sea, surface, createSurface, renderReflections, showSwell } = createWater(
    sky.texture,
    sky.receiveCloudShadows,
  );
  const smoke = createSmoke();
  scene.add(sea, smoke.plume);

  const { sun, sky: skyLight } = lightScene(scene);
  const lightSlider = document.querySelector<HTMLInputElement>("#light")!;
  const lightValue = document.querySelector("#light-value")!;
  let clearRays: (() => void) | undefined;
  sun.castShadow = true;
  const today = new Date();
  // The scene's seed for today, until another is asked for.
  const todaysSeed = () => dealtSeed(sceneSelect.value, today, dailySeed(today));
  let seed = 0;
  let showsToday = true;
  const requestedSeason = params.get("season");
  const season: Season =
    requestedSeason === "blossom" || requestedSeason === "harvest" ? requestedSeason : orchardSeason(today);
  const sceneSelect = document.querySelector<HTMLSelectElement>("#scene")!;
  const todayButton = document.querySelector<HTMLButtonElement>("#today")!;
  const densityInput = document.querySelector<HTMLInputElement>("#density")!;
  const densityValue = document.querySelector<HTMLOutputElement>("#density-value")!;
  const texturesInput = document.querySelector<HTMLInputElement>("#textures")!;
  // The density of the landscape on show.
  let density = terrainDensity(densityInput.valueAsNumber);
  const framing = document.querySelector<HTMLSelectElement>("#framing")!;
  let landscape: Landscape | undefined;
  const home = new THREE.Spherical(0);
  const orbit = new OrbitControls<THREE.Camera>(camera, canvas);
  orbit.enableZoom = orbit.enablePan = false;
  // Two fingers pan and zoom instead of rotating.
  orbit.touches.TWO = null;
  let started = 0;
  let frame = 0;
  let cameraMoved = false;
  // Where a sun on the horizon sits, as an azimuth like the camera's, beside
  // the focus in the opening view.
  let sunAzimuth = 0;
  function draw(now: number) {
    frame = 0;
    const elapsed = Math.max(0, now - started) / 1000;
    const coastal = landscape?.scene.coastal ?? false;
    surface.drift.value = coastal ? elapsed * 0.16 : 0;
    if (smoke.plume.visible) smoke.update(elapsed);
    const turning = landscape?.generated.turning ?? [];
    for (const { part, axis, perMinute } of turning)
      part.quaternion.setFromAxisAngle(axis, (elapsed * perMinute * 2 * Math.PI) / 60);
    const cloudsMoved = sky.drift(elapsed);
    if (cloudsMoved || coastal || smoke.plume.visible || turning.length || cameraMoved) render();
    cameraMoved = false;
    frame = requestAnimationFrame(draw);
  }
  function redraw() {
    cameraMoved = true;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  orbit.addEventListener("change", () => {
    surface.eye.value.copy(camera.position).sub(orbit.target).normalize();
    redraw();
    shareSettings();
  });
  // How far the viewer has turned the camera from the opening view, in degrees.
  function cameraTurn() {
    if (home.radius === 0) return { yaw: 0, tilt: 0 };
    const yaw =
      THREE.MathUtils.euclideanModulo(orbit.getAzimuthalAngle() - home.theta + Math.PI, 2 * Math.PI) - Math.PI;
    const tilt = orbit.getPolarAngle() - home.phi;
    return { yaw: THREE.MathUtils.radToDeg(yaw), tilt: THREE.MathUtils.radToDeg(tilt) };
  }
  // Keep every setting in the address bar, so a copied URL opens the same
  // view. Browsers limit how often a page may replace its URL, so wait for
  // the view to settle.
  let shareTimer = 0;
  function shareSettings() {
    clearTimeout(shareTimer);
    shareTimer = window.setTimeout(() => {
      const url = new URL(location.href);
      const { yaw, tilt } = cameraTurn();
      const settings: Record<string, string> = {
        scene: sceneSelect.value,
        framing: framing.value,
        light: daylight[lightSlider.valueAsNumber].key,
        seed: String(seed),
        season,
        density: densityInput.value,
        textures: texturesInput.checked ? "on" : "off",
        size: sizeSelect.value,
        zoom: String(Math.round(zoom * 100)),
        yaw: yaw.toFixed(1),
        tilt: tilt.toFixed(1),
        panx: pan.x.toFixed(3),
        pany: pan.y.toFixed(3),
      };
      for (const [key, value] of Object.entries(settings)) url.searchParams.set(key, value);
      history.replaceState(history.state, "", url);
    }, 300);
  }
  // The buttons and mouse wheel step through these levels; pinching zooms
  // smoothly between the first and last.
  const zoomLevels = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5];
  const minZoom = zoomLevels[0];
  const maxZoom = zoomLevels[zoomLevels.length - 1];
  let zoom = 1;
  const zoomIn = document.querySelector<HTMLButtonElement>("#zoom-in")!;
  const zoomOut = document.querySelector<HTMLButtonElement>("#zoom-out")!;
  const zoomValue = document.querySelector<HTMLOutputElement>("#zoom-value")!;
  // The opening view fits the scene's place in the frame, centring the whole
  // place or keeping the focus on its third, and zoom scales that.
  let fit = { zoom: 1, centerX: 0, centerY: 0 };
  // Panning shifts the image from the fitted centre, on the same scale.
  const pan = { x: 0, y: 0 };
  function applyZoom() {
    camera.zoom = zoom * fit.zoom;
    const centerX = fit.centerX + pan.x;
    const centerY = fit.centerY + pan.y;
    // Move the image while keeping the viewing direction.
    camera.setViewOffset(
      aspect(),
      1,
      (centerX * camera.zoom * aspect()) / 2,
      (-centerY * camera.zoom) / 2,
      aspect(),
      1,
    );
    zoomValue.value = Math.round(zoom * 100) + "%";
    zoomIn.disabled = zoom >= maxZoom;
    zoomOut.disabled = zoom <= minZoom;
    shareSettings();
  }
  function setZoom(level: number) {
    zoom = THREE.MathUtils.clamp(level, minZoom, maxZoom);
    applyZoom();
    redraw();
  }
  // Step to the next level in a direction, from wherever a pinch left off.
  function stepZoom(direction: number) {
    const next =
      direction > 0 ? zoomLevels.find(l => l > zoom * 1.01) : [...zoomLevels].reverse().find(l => l < zoom / 1.01);
    if (next) setZoom(next);
  }
  zoomIn.onclick = () => stepZoom(1);
  zoomOut.onclick = () => stepZoom(-1);
  // Move the view by a tenth of the visible frame.
  function panView(dx: number, dy: number) {
    const step = 0.2 / camera.zoom;
    pan.x += dx * step;
    pan.y += dy * step;
    applyZoom();
    redraw();
  }
  const panKeys: Record<string, [number, number]> = { w: [0, 1], a: [-1, 0], s: [0, -1], d: [1, 0] };
  function resetView() {
    orbit.reset();
    pan.x = pan.y = 0;
    setZoom(1);
  }
  document.querySelector<HTMLButtonElement>("#reset-camera")!.onclick = resetView;
  canvas.addEventListener(
    "wheel",
    event => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      // A trackpad pinch arrives as a wheel event with the control key.
      if (event.ctrlKey) setZoom(zoom * Math.exp(-event.deltaY * 0.01));
      else stepZoom(-Math.sign(event.deltaY));
    },
    { passive: false },
  );
  // Two fingers pinch to zoom and swipe to pan, keeping the point of the
  // image between them there as they move.
  const touches = new Map<number, { x: number; y: number }>();
  let gesture: { distance: number; zoom: number; x: number; y: number } | undefined;
  // The distance between two touches, and how far their midpoint lies from
  // the canvas centre, in half-frames.
  function touchPair() {
    const [a, b] = [...touches.values()];
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      x: (a.x + b.x - 2 * left) / width - 1,
      y: 1 - (a.y + b.y - 2 * top) / height,
    };
  }
  function startGesture() {
    gesture = undefined;
    if (touches.size !== 2) return;
    const { distance, x, y } = touchPair();
    gesture = { distance, zoom, x: pan.x + x / camera.zoom, y: pan.y + y / camera.zoom };
  }
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch") return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    startGesture();
  });
  canvas.addEventListener("pointermove", event => {
    if (!touches.has(event.pointerId)) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!gesture) return;
    const { distance, x, y } = touchPair();
    zoom = THREE.MathUtils.clamp((gesture.zoom * distance) / gesture.distance, minZoom, maxZoom);
    pan.x = gesture.x - x / (zoom * fit.zoom);
    pan.y = gesture.y - y / (zoom * fit.zoom);
    applyZoom();
    redraw();
  });
  for (const type of ["pointerup", "pointercancel"]) {
    canvas.addEventListener(type, event => {
      touches.delete((event as PointerEvent).pointerId);
      startGesture();
    });
  }
  canvas.ondblclick = resetView;
  canvas.onkeydown = event => {
    switch (event.key) {
      case "ArrowLeft":
        orbit.rotateLeft(0.12);
        break;
      case "ArrowRight":
        orbit.rotateLeft(-0.12);
        break;
      case "ArrowUp":
        orbit.rotateUp(0.08);
        break;
      case "ArrowDown":
        orbit.rotateUp(-0.08);
        break;
      case "Home":
        resetView();
        break;
      default:
        return;
    }
    event.preventDefault();
    orbit.update();
  };
  function render() {
    renderReflections(renderer, scene, camera);
    if (camera === vistaCamera) {
      sky.renderVista(vistaCamera);
      renderer.autoClearColor = false;
    }
    renderer.render(scene, camera);
    renderer.autoClearColor = true;
  }
  function preview() {
    const width = Math.max(1, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)));
    renderer.setSize(width, Math.round(width / aspect()), false);
    render();
  }
  // How far the vista camera stands from its target.
  function distance() {
    const scale = framing.value === "close" ? closeup.distance : 1;
    return scale * vistaReach(landscape?.framing.modelHeight ?? 26, density);
  }
  function applyLighting() {
    const { key, label } = daylight[lightSlider.valueAsNumber];
    lightValue.textContent = label;
    lightSlider.setAttribute("aria-valuetext", label);
    const stop: LightingPreset = lightingPresets[key];
    const preset = stop.onHorizon ? sunToward(stop, sunAzimuth) : stop;
    const midday = key === "midday";
    const horizon = landscape?.scene.coastal && midday ? skyColours.coastalSky : preset.sky;
    const model = camera === modelCamera;
    // A haze a little darker than the sky above it draws the skyline.
    const haze = new THREE.Color(horizon).lerp(new THREE.Color(preset.cloudShade), 0.4).getHex();
    sky.update(seed, preset, horizon, haze, density);
    scene.background = model ? new THREE.Color(skyColours.backdrop) : null;
    // Keep the focus crisp and let the haze close in on the far terrain.
    // A close-up hazes over the same stretch of land as the vista.
    const reach = distance();
    const vista = vistaReach(landscape?.framing.modelHeight ?? 26, density);
    scene.fog = model
      ? new THREE.FogExp2(horizon, preset.haze / density)
      : new THREE.Fog(haze, reach + (reach < vista ? 0.1 : -0.1) * vista, reach + (vista * 0.003) / preset.haze);
    sun.color.setHex(preset.sunlight);
    sun.intensity = preset.sun;
    skyLight.intensity = preset.ambient;
    skyLight.color.setHex(midday ? skyColours.skyLight : preset.horizon);
    const light = new THREE.Vector3(...preset.position);
    sun.position.copy(light).multiplyScalar(density).add(target);
    sun.target.position.copy(target);
    sun.target.updateMatrixWorld();
    surface.sun.value.copy(light).normalize();
    surface.ripple.value = preset.ripple;
    surface.glitter.value = preset.onHorizon ? 1 : 0;
    fitShadow(light);
    renderer.shadowMap.needsUpdate = true;
  }
  // Cover the land the camera sees clearly, at about five shadow texels per
  // quarter voxel where the GPU allows.
  function fitShadow(light: THREE.Vector3) {
    const radius = camera === modelCamera ? 56 * density : Math.max(0.9 * distance(), 45 * density);
    const size = THREE.MathUtils.clamp(
      THREE.MathUtils.ceilPowerOfTwo((2 * radius) / 0.05),
      2048,
      Math.min(4096, renderer.capabilities.maxTextureSize),
    );
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    Object.assign(sun.shadow.camera, {
      left: -radius,
      right: radius,
      top: radius,
      bottom: -radius,
      far: light.length() * density + 2 * radius,
    });
    // Look shadows up a little off each surface, as far as their blur reaches,
    // so that lit faces don't shade themselves in stripes.
    sun.shadow.normalBias = (1.5 * 2 * radius) / size;
    // Line the shadow map's rows and columns up with edges along x and z.
    // Edges at an angle to them are stored as steps, which scallop shadows
    // such as those under eaves. Rows run along x, and a skew stands edges
    // along z upright unless a low sun sees the two nearly in line.
    const { up } = sun.shadow.camera;
    up.crossVectors(light, new THREE.Vector3(1, 0, 0)).normalize();
    const across = new THREE.Vector3().crossVectors(up, light).normalize();
    const skew = Math.abs(across.z) < Math.abs(up.z) ? -across.z / up.z : 0;
    sun.shadow.camera.updateProjectionMatrix();
    // Narrow the skewed map to keep the same land within it.
    const narrow = 1 / Math.hypot(1, skew);
    sun.shadow.camera.projectionMatrix.premultiply(
      new THREE.Matrix4().set(narrow, narrow * skew, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
    );
  }
  // Generate the selected scene and add it to the page.
  function generateLandscape(model: boolean): Landscape {
    const entry = scenes[sceneSelect.value];
    const generated = entry.generate({ seed, model, density, season });
    const water = (generated.water ?? []).map(({ geometry, height }) => {
      const mesh = createSurface(geometry, height);
      mesh.renderOrder = 1;
      return mesh;
    });
    scene.add(generated.mesh, ...(generated.extras ?? []), ...water);
    // Waves roll in from behind the opening view.
    const view = openingOffset(generated.facade ?? 0, 0);
    const swell = entry.coastal ? swellMap(generated.depth, new THREE.Vector2(-view.x, -view.z)) : emptySwell();
    return {
      scene: entry,
      generated,
      framing: { ...entry.framing(generated, model), ...(model ? {} : generated.view) },
      water,
      swell,
      flight: generated.flying?.[0]?.position.clone(),
    };
  }
  // The sea plane fills a rectangular model's bounds, or reaches toward the
  // horizon in a vista.
  function placeSea({ scene: entry, generated }: Landscape, model: boolean) {
    const { width, height } = sea.geometry.parameters;
    sea.visible = entry.waterPlane;
    sea.position.set(0, 0, 0);
    sea.scale.set(density, density, 1);
    if (model) {
      const { bounds } = generated;
      sea.position.set(bounds.x, 0.002, bounds.z);
      sea.scale.set(bounds.width / width, bounds.depth / height, 1);
    } else if (generated.seaExtent) {
      sea.scale.set(generated.seaExtent / width, generated.seaExtent / height, 1);
    }
  }
  // Slide flying parts across the opening view until they are well inside the
  // frame. A tall frame has open sky to lower them into; in a wide close-up
  // hills can reach the top, so they may pass above it.
  function keepInFrame(parts: THREE.Mesh[], flight: THREE.Vector3, close: boolean) {
    const place = flight.clone().project(camera);
    const inFrame = (value: number, centre: number, low: number, high: number) =>
      centre + THREE.MathUtils.clamp((value - centre) * fit.zoom, low, high) / fit.zoom;
    place.x = inFrame(place.x, fit.centerX, -0.6, close ? 0.1 : 0.5);
    if (aspect() < 1) place.y = inFrame(place.y, fit.centerY, close ? 0.35 : -1, close ? 0.5 : 0.8);
    place.unproject(camera);
    for (const part of parts) part.position.copy(place);
  }
  // Set the opening view, then keep any orbit the viewer made relative to
  // the opening angle.
  function frameCamera({ generated, framing, flight }: Landscape, model: boolean, close: boolean) {
    const yaw = home.radius > 0 ? orbit.getAzimuthalAngle() - home.theta : 0;
    const tilt = home.radius > 0 ? orbit.getPolarAngle() - home.phi : 0;
    camera = model ? modelCamera : vistaCamera;
    orbit.object = camera;

    const facade = generated.facade ?? 0;
    // A close-up settles on the building or crossing, even where the vista
    // takes in a whole island.
    const focus = close ? generated.focus : framing.focus;
    const offset = openingOffset(generated.facade ?? 0, framing.modelRise ?? 60);
    const portrait = aspect() < 1 ? framing.portrait : undefined;
    let composed: ReturnType<typeof composeCloseup>;
    orbit.minPolarAngle = 0.3;
    if (model) {
      target.copy(framing.modelTarget);
      orbit.maxPolarAngle = 1.02;
      surface.reach.value = Infinity;
      const top = framing.modelHeight * density;
      Object.assign(modelCamera, {
        top,
        bottom: -top,
        right: top * aspect(),
        left: -top * aspect(),
        near: 0.1,
        far: 700 * density,
      });
      offset.multiplyScalar(density);
    } else {
      const reach = distance();
      if (close) {
        const azimuth = Math.atan2(offset.x, offset.z);
        composed = composeCloseup(generated, azimuth, closeup.pitch, reach, aspect());
        offset.copy(composed?.direction ?? clearView(generated.mesh, focus, azimuth, closeup.pitch, reach, density));
      } else {
        const pitch = Math.min(framing.pitch ?? 13, portrait?.maxPitch ?? 90);
        offset.y = Math.hypot(offset.x, offset.z) * Math.tan(THREE.MathUtils.degToRad(pitch));
      }
      const azimuth = Math.atan2(offset.x, offset.z);
      offset.setLength(reach);
      orbit.maxPolarAngle = Math.PI / 2 - THREE.MathUtils.degToRad(12);
      target.copy(focus);
      if (framing.thirds && !close) {
        // Set the focus on a third, facing into the larger part of the frame.
        const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
        const facing = new THREE.Vector3(Math.sin(facade), 0, Math.cos(facade)).dot(right);
        const halfWidth = reach * Math.tan(THREE.MathUtils.degToRad(vistaFov / 2)) * aspect();
        target.addScaledVector(right, ((facing < 0 ? -1 : 1) * halfWidth) / 3);
      }
      vistaCamera.aspect = aspect();
      vistaCamera.near = 0.5;
      // Reach far enough for the sea to run almost to the skyline.
      vistaCamera.far = reach * 30;
      // Dissolve the sea before the far plane or its own edge cuts it off.
      const seaEdge = (sea.scale.x * sea.geometry.parameters.width) / 2;
      surface.reach.value = Math.min(vistaCamera.far * 0.95, seaEdge);
    }
    home.setFromVector3(offset);
    orbit.target.copy(target);
    camera.position.copy(offset).add(target);
    orbit.update();
    orbit.saveState();
    camera.clearViewOffset();
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    const vistaRadius = portrait?.focusRadius ?? framing.focusRadius;
    const radius = (close ? closeup.radius : vistaRadius) * density;
    const vista = model ? undefined : { focus, radius };
    fit = zoomToFit(camera, framingPoints(generated.mesh, density, vista), model || close || !framing.thirds);
    if (composed) {
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(vistaFov / 2));
      fit.zoom = (halfHeight * aspect()) / composed.halfWidth;
      fit.centerX = composed.x / (halfHeight * aspect());
      fit.centerY = composed.y / halfHeight - closeup.focusY / fit.zoom;
    } else if (close) {
      // Fill the frame's width with the land around the focus, and set the
      // focus at its height in the frame.
      const projected = focus.clone().project(camera);
      fit.centerX = projected.x;
      fit.centerY = projected.y - closeup.focusY / fit.zoom;
    } else if (!model && portrait) {
      fit.centerY = focus.clone().project(camera).y - portrait.focusY / fit.zoom;
    } else if (!model) {
      // Lower the land in the frame until the horizon leaves room for sky,
      // as far as the focus allows.
      const ahead = new THREE.Vector3(-offset.x, 0, -offset.z).setLength(1e4).add(camera.position);
      const horizonY = ahead.project(camera).y;
      const focusY = focus.clone().project(camera).y;
      const highest = framing.horizon ?? vistaHorizon;
      if ((horizonY - fit.centerY) * fit.zoom > highest) {
        fit.centerY = Math.min(horizonY - highest / fit.zoom, focusY + (framing.focusDrop ?? 0.6) / fit.zoom);
      }
    }
    if (!model && flight) keepInFrame(generated.flying ?? [], flight, close);
    camera.position.setFromSpherical(new THREE.Spherical(home.radius, home.phi + tilt, home.theta + yaw)).add(target);
    orbit.update();
    applyZoom();
    surface.eye.value.copy(camera.position).sub(target).normalize();
    // Set a low sun halfway out from the centre, on the opposite side to the focus.
    const side = focus.clone().project(camera).x > 0 ? -1 : 1;
    const toward = model
      ? new THREE.Vector3(-offset.x, 0, -offset.z)
          .normalize()
          .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), side * 0.3)
      : new THREE.Vector3(side * 0.5, 0, 0.5).unproject(camera).sub(camera.position);
    sunAzimuth = Math.atan2(toward.x, toward.z);
  }
  function renderLandscape() {
    clearRays?.();
    clearRays = undefined;
    if (landscape) disposeLandscape(landscape);

    density = terrainDensity(densityInput.valueAsNumber);
    densityValue.value = densityInput.value + "×";
    const model = framing.value === "model";
    landscape = generateLandscape(model);
    const { scene: entry, generated } = landscape;
    started = performance.now();
    surface.coastal.value = entry.coastal;
    surface.drift.value = 0;
    if (!frame) frame = requestAnimationFrame(draw);
    placeSea(landscape, model);
    frameCamera(landscape, model, framing.value === "close");
    smoke.place(generated.chimneys ?? []);
    smoke.update(0);

    surface.depth.value = generated.depth.texture;
    surface.depthExtent.value = generated.depth.extent;
    showSwell(landscape.swell);
    surface.deep.value.setHex(entry.deepWater);
    applyLighting();
    clearRays = contactRays(generated.mesh, density, volumeLimit);
    const receivers = new Set([generated.mesh.material, ...(generated.extras ?? []).flatMap(part => part.material)]);
    for (const material of receivers) sky.receiveCloudShadows(material);
    surface.phase.value = (seed % 997) / 53;
    todayButton.disabled = seed === todaysSeed();
    canvas.setAttribute("aria-label", entry.description);
    // Scripts wait for this before capturing the canvas.
    canvas.dataset.seed = String(seed);
    preview();
  }
  // Show the spinner while working. The work blocks the page, so paint the
  // spinner first.
  let tasks = 0;
  async function whileBusy(work: () => void | Promise<void>) {
    tasks++;
    page.ariaBusy = "true";
    try {
      await painted();
      await work();
    } finally {
      tasks--;
      page.ariaBusy = String(tasks > 0);
    }
  }
  // Changes made before generation starts share one render.
  let updating: Promise<void> | undefined;
  function update() {
    updating ??= whileBusy(renderLandscape).finally(() => (updating = undefined));
    return updating;
  }

  // Fit the canvas to the chosen size and the way the screen is held.
  function shapeCanvas() {
    canvas.style.setProperty("--aspect", String(aspect()));
    canvas.style.setProperty("--screen-height", screenSides()[1] + "px");
  }
  // Compose the landscape on show for a new shape of frame.
  function reframe() {
    shapeCanvas();
    if (!landscape) return;
    frameCamera(landscape, framing.value === "model", framing.value === "close");
    applyLighting();
    preview();
  }

  densityInput.oninput = () => {
    densityValue.value = densityInput.value + "×";
  };
  densityInput.onchange = () => {
    if (density !== terrainDensity(densityInput.valueAsNumber)) update();
  };
  framing.onchange = update;
  sceneSelect.onchange = () => {
    if (showsToday) seed = todaysSeed();
    update();
  };
  texturesInput.onchange = () => {
    showTextures.value = texturesInput.checked;
    preview();
    shareSettings();
  };
  sizeSelect.onchange = reframe;
  // A size chosen for another screen keeps its shape when this one turns.
  (screen as Partial<Screen>).orientation?.addEventListener("change", () => {
    const selected = sizeSelect.value === thisScreen ? undefined : sizeSelect.value;
    thisScreen = screenSize().join("x");
    listSizes(selected ?? thisScreen);
    reframe();
  });
  lightSlider.oninput = () => {
    applyLighting();
    preview();
    shareSettings();
  };
  function regenerate() {
    seed = unlikeSeed(sceneSelect.value, seed, () => crypto.getRandomValues(new Uint32Array(1))[0]);
    showsToday = false;
    update();
  }
  function showToday() {
    seed = todaysSeed();
    showsToday = true;
    update();
  }
  document.querySelector<HTMLButtonElement>("#generate")!.onclick = regenerate;
  todayButton.onclick = showToday;
  let statusTimer = 0;
  function showStatus(message: string) {
    clearTimeout(statusTimer);
    status.textContent = message;
    statusTimer = window.setTimeout(() => (status.textContent = ""), 4000);
  }
  async function savePng() {
    if (updating || density !== terrainDensity(densityInput.valueAsNumber)) await update();
    const light = daylight[lightSlider.valueAsNumber].key;
    const variant = `-${framing.value}-${densityInput.value}x-${light}${texturesInput.checked ? "-textured" : ""}`;
    const zoomSuffix = zoomValue.value === "100%" ? "" : `-zoom${parseInt(zoomValue.value, 10)}`;
    const filename = `${sceneSelect.value}-${seed}${variant}${zoomSuffix}-${sizeSelect.value}.png`;
    const { width, height } = exportSize();
    renderer.setSize(width, height, false);
    render();
    const exported = new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    preview();
    const blob = await exported;
    if (!blob) {
      showStatus("The browser could not export this image.");
      return;
    }
    const link = document.createElement("a");
    link.download = filename;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    showStatus("Saved PNG");
  }
  let saving: Promise<void> | undefined;
  document.querySelector<HTMLButtonElement>("#save")!.onclick = () => {
    saving ??= whileBusy(savePng).finally(() => (saving = undefined));
  };
  for (const [select, key] of [
    [sceneSelect, "scene"],
    [framing, "framing"],
  ] as const) {
    const value = params.get(key);
    if (value && [...select.options].some(option => option.value === value)) select.value = value;
  }
  shapeCanvas();
  lightSlider.max = String(daylight.length - 1);
  lightSlider.valueAsNumber = daylightIndex(params.get("light"), today.getHours());
  const requestedSeed = Number(params.get("seed") ?? NaN);
  showsToday = !(Number.isInteger(requestedSeed) && requestedSeed >= 0);
  seed = showsToday ? todaysSeed() : requestedSeed >>> 0;
  const requestedDensity = Number(params.get("density") ?? NaN);
  if (requestedDensity >= Number(densityInput.min) && requestedDensity <= Number(densityInput.max))
    densityInput.value = String(requestedDensity);
  texturesInput.checked = showTextures.value = params.get("textures") === "on";
  await update();
  // Restore a turned, zoomed or panned view from the URL.
  const number = (key: string) => {
    const value = Number(params.get(key) ?? NaN);
    return Number.isFinite(value) ? value : 0;
  };
  const yaw = THREE.MathUtils.degToRad(number("yaw"));
  const tilt = THREE.MathUtils.degToRad(number("tilt"));
  if (yaw || tilt) {
    camera.position
      .setFromSpherical(new THREE.Spherical(home.radius, home.phi + tilt, home.theta + yaw))
      .add(orbit.target);
    orbit.update();
  }
  pan.x = number("panx");
  pan.y = number("pany");
  setZoom(number("zoom") / 100 || 1);
  // The overlays fade after a few idle seconds and return on movement.
  // Closing them keeps them away for a minute while the viewer turns the
  // scene, unless keyboard focus moves into the controls or the viewer asks
  // for them back. On a touch screen a tap on the scene shows or hides them.
  const quietPeriod = 60_000;
  const overlays = [document.querySelector("header")!, toolbox];
  let idleTimer = 0;
  let quietUntil = 0;
  function wakeControls(event?: Event) {
    if (event instanceof PointerEvent && event.pointerType === "touch" && event.target === canvas) return;
    const intoControls = event?.type === "focusin" && overlays.some(o => o.contains(event.target as Node));
    if (intoControls) quietUntil = 0;
    else if (performance.now() < quietUntil) return;
    document.body.classList.remove("idle", "quiet");
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => document.body.classList.add("idle"), 3200);
  }
  function hideControls() {
    quietUntil = performance.now() + quietPeriod;
    clearTimeout(idleTimer);
    document.body.classList.add("idle", "quiet");
    canvas.focus();
  }
  function showControls() {
    quietUntil = 0;
    wakeControls();
  }
  function toggleControls() {
    if (document.body.classList.contains("idle")) showControls();
    else hideControls();
  }
  document.querySelector<HTMLButtonElement>("#hide-controls")!.onclick = hideControls;
  document.querySelector<HTMLButtonElement>("#show-controls")!.onclick = showControls;
  document.addEventListener("keydown", event => {
    // Space ticks a focused checkbox.
    const ticks = event.code === "Space" && event.target === texturesInput;
    if ((event.code === "Space" && !ticks) || event.key === "Escape") {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (!event.repeat) toggleControls();
      return;
    }
    wakeControls(event);
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    const panKey = panKeys[key];
    if (!panKey && (event.repeat || (key !== "n" && key !== "r"))) return;
    const focus = event.target;
    if (
      focus instanceof HTMLElement &&
      (focus.isContentEditable || focus.matches("input:not([type=range], [type=checkbox]), textarea, select"))
    )
      return;
    event.preventDefault();
    if (panKey) panView(...panKey);
    else if (key === "n") regenerate();
    else resetView();
  });
  // A tap is a brief touch that neither turns nor pinches the scene.
  let tap: { x: number; y: number; time: number } | undefined;
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch") return;
    tap = event.isPrimary ? { x: event.clientX, y: event.clientY, time: event.timeStamp } : undefined;
  });
  canvas.addEventListener("pointerup", event => {
    if (!tap || !event.isPrimary) return;
    const still = Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 10;
    if (still && event.timeStamp - tap.time < 300) toggleControls();
    tap = undefined;
  });
  for (const event of ["pointermove", "pointerdown", "focusin", "input", "change", "wheel"]) {
    document.addEventListener(event, wakeControls, { passive: true });
  }
  wakeControls();
  new ResizeObserver(preview).observe(canvas);
}
