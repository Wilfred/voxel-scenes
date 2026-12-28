import { fenceBuilder } from "./fences";
import { contactRays } from "./contact-rays";
import { animals, appleTree, cart, flyingSleigh, millAtRest, stall } from "./village";
import { christmasTree, snowman } from "./christmas";
import { buildOutbuilding, buildingNames } from "./outbuildings";
import { windmillAtRest } from "./windmill";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildCottage } from "./cottage";
import { designNames } from "./designs";
import { addBird, swan } from "./waterbirds";
import { beachedInflatable, expeditionShip, expeditionYacht } from "./polar-boats";
import { fieldHut, pyramidTent, sledge } from "./field-hut";
import { addPenguin } from "./penguins";
import { boats } from "./boats";
import { adobe } from "./desert";
import { lightScene } from "./lighting";
import { skyColours, palette } from "./palette";
import { firewood, footbridge, pier, shoreStairs, stairTreads, waypost } from "./trail-details";
import { lighthouse } from "./lighthouse";
import { blocksExtent } from "./surface";
import { treeStudy, type Species } from "./trees";
import { voxelBatch, type Box } from "./voxels";

const defaultYaw = 0.5,
  defaultPitch = 0.35;
// Models turned by hand ease back to the shared view after this pause.
const settleDelay = 4000,
  settleDuration = 900;
// One world unit is two metres; the ground grid has one-metre squares.
const metresPerUnit = 2;
// A family whose smallest model is at least this fraction of its largest
// shares one scale. Otherwise each model fills the frame by the cube root of
// its size ratio, so smaller models stay smaller without becoming tiny.
const sharedScaleRatio = 0.6,
  sizeHint = 1 / 3;

const expandIcon = `<svg viewBox="0 0 16 16" aria-hidden="true">
  <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.6" />
</svg>`;
// Room left around a model's bounding sphere.
const margin = 1.04;
// How far a model's faces overlap, as a share of its radius: under a pixel
// even when zoomed in.
const overlapShare = 1e-4;

type Study = { name: string; mesh: THREE.Mesh; ground: THREE.Object3D; sphere: THREE.Sphere };

type Asset = { name: string; draw: (box: Box) => void };

function trees(species: Species): Asset[] {
  return designNames[species].map((name, index) => ({
    name,
    draw(box) {
      treeStudy(box, species, index);
    },
  }));
}

function groundGrid(bounds: THREE.Box3, reach: number) {
  const cell = 1 / metresPerUnit;
  const cells = 2 * Math.ceil(reach / cell);
  const grid = new THREE.GridHelper(cells * cell, cells, 0x8f9c86, 0x8f9c86);
  const material = grid.material as THREE.LineBasicMaterial;
  material.transparent = true;
  material.opacity = 0.55;
  const center = bounds.getCenter(new THREE.Vector3());
  grid.position.set(Math.round(center.x / cell) * cell, bounds.min.y - 0.002, Math.round(center.z / cell) * cell);
  return grid;
}

// Look at a point from an angle, `distance` away.
function aim(camera: THREE.Camera, target: THREE.Vector3, yaw: number, pitch: number, distance: number) {
  const horizontal = Math.cos(pitch);
  camera.position
    .set(Math.sin(yaw) * horizontal, Math.sin(pitch), Math.cos(yaw) * horizontal)
    .multiplyScalar(distance)
    .add(target);
  camera.lookAt(target);
}

// One model filling the screen, to rotate, pan and zoom. Browsers without
// element fullscreen, such as Safari on iPhone, show it over the whole page.
function fullScreenViewer(draw: (canvas: HTMLCanvasElement, camera: THREE.Camera, study: Study) => void) {
  const dialog = document.createElement("dialog");
  dialog.className = "viewer";
  const screen = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.title =
    "Drag or use the arrow keys to rotate. Use two fingers to pan. Scroll or pinch to zoom. Double-click to reset.";
  const caption = document.createElement("p");
  const close = document.createElement("button");
  close.textContent = "×";
  close.ariaLabel = close.title = "Close full screen";
  screen.append(canvas, caption, close);
  dialog.append(screen);
  document.body.append(dialog);

  const camera = new THREE.OrthographicCamera();
  const orbit = new OrbitControls(camera, canvas);
  orbit.minZoom = 1;
  orbit.maxZoom = 12;
  let study: Study | undefined;
  let frame = 0;
  function redraw() {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      if (study) draw(canvas, camera, study);
    });
  }
  orbit.addEventListener("change", redraw);

  // Fit the model to the shorter side of the screen.
  function fit() {
    if (!study || !canvas.clientWidth || !canvas.clientHeight) return;
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
    const scale = (study.sphere.radius * margin) / Math.min(canvas.width, canvas.height);
    camera.right = canvas.width * scale;
    camera.top = canvas.height * scale;
    camera.left = -camera.right;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    redraw();
  }
  new ResizeObserver(fit).observe(canvas);

  canvas.ondblclick = () => orbit.reset();
  canvas.onkeydown = e => {
    const steps: Record<string, () => void> = {
      ArrowLeft: () => orbit.rotateLeft(0.2),
      ArrowRight: () => orbit.rotateLeft(-0.2),
      ArrowUp: () => orbit.rotateUp(0.15),
      ArrowDown: () => orbit.rotateUp(-0.15),
    };
    if (!steps[e.key]) return;
    e.preventDefault();
    steps[e.key]();
  };
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    study = undefined;
    if (document.fullscreenElement) void document.exitFullscreen();
  };
  // Leaving fullscreen with Escape or the back gesture closes the viewer.
  screen.onfullscreenchange = () => {
    if (!document.fullscreenElement) dialog.close();
  };

  return (next: Study) => {
    study = next;
    caption.textContent = canvas.ariaLabel = next.name;
    orbit.target.copy(next.sphere.center);
    aim(camera, orbit.target, defaultYaw, defaultPitch, next.sphere.radius * 4);
    camera.zoom = 1;
    orbit.update();
    orbit.saveState();
    dialog.showModal();
    canvas.focus();
    fit();
    // A refused request leaves the dialog covering the page.
    screen.requestFullscreen?.().catch(() => {});
  };
}

function library(renderer: THREE.WebGLRenderer) {
  const collection = document.querySelector<HTMLElement>("#collection")!;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(skyColours.forestSky);
  lightScene(scene);
  const camera = new THREE.OrthographicCamera();
  const size = new THREE.Vector2();
  function draw(canvas: HTMLCanvasElement, camera: THREE.Camera, { mesh, ground }: Study) {
    renderer.getSize(size);
    if (size.x !== canvas.width || size.y !== canvas.height) renderer.setSize(canvas.width, canvas.height, false);
    scene.add(mesh, ground);
    renderer.render(scene, camera);
    canvas.getContext("2d")!.drawImage(renderer.domElement, 0, 0);
    scene.remove(mesh, ground);
  }
  const openViewer = fullScreenViewer(draw);
  const draws = new Map<Element, () => void>();
  const observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          draws.get(entry.target)!();
          observer.unobserve(entry.target);
          draws.delete(entry.target);
        }
      }
    },
    { rootMargin: "200px" },
  );

  function section(id: string, title: string, assets: Asset[]) {
    const section = document.createElement("section");
    section.id = id;
    const heading = document.createElement("h2");
    heading.textContent = title;
    const grid = document.createElement("div");
    grid.className = "asset-grid";
    section.append(heading, grid);
    collection.append(section);

    const models = assets.map(({ name, draw }) => {
      const { box, buildMesh, blocks } = voxelBatch();
      draw(box);
      const bounds = blocksExtent(blocks);
      const sphere = bounds.getBoundingSphere(new THREE.Sphere());
      const mesh = buildMesh(sphere.radius * overlapShare);
      contactRays(mesh);
      return { name, mesh, bounds, sphere };
    });
    const largest = Math.max(...models.map(model => model.sphere.radius));
    const shared = Math.min(...models.map(model => model.sphere.radius)) >= largest * sharedScaleRatio;

    for (const { name, mesh, bounds, sphere } of models) {
      const viewRadius = shared ? largest : sphere.radius * (largest / sphere.radius) ** sizeHint;
      const figure = document.createElement("figure");
      const canvas = document.createElement("canvas");
      const caption = document.createElement("figcaption");
      caption.textContent = name;
      const study = { name, mesh, sphere, ground: groundGrid(bounds, viewRadius * 1.6) };
      canvas.tabIndex = 0;
      canvas.setAttribute("aria-label", name);
      canvas.width = 480;
      canvas.height = 360;
      const expand = document.createElement("button");
      expand.innerHTML = expandIcon;
      expand.title = "Full screen";
      expand.ariaLabel = `View ${name} full screen`;
      expand.onclick = () => openViewer(study);
      figure.append(canvas, expand, caption);
      grid.append(figure);
      let yaw = defaultYaw,
        pitch = defaultPitch;
      let settleTimer = 0,
        settleFrame = 0,
        held = false;
      function render() {
        const radius = viewRadius * margin;
        aim(camera, sphere.center, yaw, pitch, radius * 3);
        camera.top = radius;
        camera.bottom = -radius;
        camera.right = (radius * 4) / 3;
        camera.left = -camera.right;
        camera.updateProjectionMatrix();
        draw(canvas, camera, study);
      }
      function settle() {
        if (held) {
          settleTimer = setTimeout(settle, settleDelay);
          return;
        }
        // Return by the shorter way round rather than unwinding every turn.
        const fromYaw = defaultYaw + THREE.MathUtils.euclideanModulo(yaw - defaultYaw + Math.PI, 2 * Math.PI) - Math.PI;
        const fromPitch = pitch;
        const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : settleDuration;
        const start = performance.now();
        function step(now: number) {
          const t = duration ? Math.min((now - start) / duration, 1) : 1;
          const eased = THREE.MathUtils.smoothstep(t, 0, 1);
          yaw = THREE.MathUtils.lerp(fromYaw, defaultYaw, eased);
          pitch = THREE.MathUtils.lerp(fromPitch, defaultPitch, eased);
          render();
          settleFrame = t < 1 ? requestAnimationFrame(step) : 0;
        }
        settleFrame = requestAnimationFrame(step);
      }
      function rotate(dx: number, dy: number) {
        cancelAnimationFrame(settleFrame);
        clearTimeout(settleTimer);
        yaw += dx;
        pitch = THREE.MathUtils.clamp(pitch + dy, -1.45, 1.45);
        render();
        settleTimer = setTimeout(settle, settleDelay);
      }
      let lastX = 0,
        lastY = 0;
      canvas.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture(e.pointerId);
        held = true;
      };
      canvas.onlostpointercapture = () => {
        held = false;
      };
      canvas.onpointermove = e => {
        if (!canvas.hasPointerCapture(e.pointerId)) return;
        rotate((lastX - e.clientX) * 0.018, (e.clientY - lastY) * 0.014);
        lastX = e.clientX;
        lastY = e.clientY;
      };
      canvas.onkeydown = e => {
        const steps: Record<string, [number, number]> = {
          ArrowLeft: [-0.2, 0],
          ArrowRight: [0.2, 0],
          ArrowUp: [0, 0.15],
          ArrowDown: [0, -0.15],
        };
        if (!steps[e.key]) return;
        e.preventDefault();
        rotate(...steps[e.key]);
      };
      draws.set(canvas, render);
      observer.observe(canvas);
    }
  }

  section("woodland", "Woodland trees and shrubs", [
    ...trees("pine"),
    ...trees("broadleaf"),
    ...trees("shrub"),
    { name: "Apple tree", draw: appleTree },
  ]);
  section("tropical", "Tropical trees", [...trees("palm"), ...trees("tropical")]);
  section("houses", "Houses", [
    ...designNames.cottage.map((name, i) => ({ name, draw: (box: Box) => buildCottage(box, i) })),
    { name: "Adobe house", draw: adobe },
    { name: "Field hut", draw: fieldHut },
  ]);
  section("working", "Working buildings and landmarks", [
    ...(Object.keys(buildingNames) as (keyof typeof buildingNames)[]).map(kind => ({
      name: buildingNames[kind],
      draw: (box: Box) => buildOutbuilding(box, kind),
    })),
    { name: "Orchard mill", draw: millAtRest },
    { name: "Tower windmill", draw: windmillAtRest },
    { name: "Lighthouse", draw: (box: Box) => lighthouse(box, box) },
  ]);
  section("animals", "Animals", [
    ...animals,
    ...(["drake", "hen", "gull", "flying gull"] as const).map((species, i) => ({
      name: ["Mallard drake", "Mallard hen", "Seagull", "Gull in flight"][i],
      draw: (box: Box) => addBird(box, 0, 0, 0, species),
    })),
    { name: "Emperor penguin", draw: (box: Box) => addPenguin(box, 0, 0, 0) },
    { name: "Mute swan", draw: swan },
  ]);
  section("props", "Boats and props", [
    ...boats,
    { name: "Expedition ship", draw: (box: Box) => expeditionShip(box, 0, 0, 0, 0) },
    { name: "Expedition yacht", draw: (box: Box) => expeditionYacht(box, 0, 0, 0, 0) },
    { name: "Inflatable", draw: (box: Box) => beachedInflatable(box, 0, 0, 0, 0) },
    { name: "Pyramid tent", draw: pyramidTent },
    { name: "Sledge", draw: sledge },
    { name: "Handcart", draw: cart },
    { name: "Produce stall", draw: stall },
    { name: "Stacked firewood", draw: (box: Box) => firewood(box, 0, 0, 0) },
    { name: "Christmas tree", draw: (box: Box) => christmasTree(box, box) },
    { name: "Snowman", draw: snowman },
    { name: "Sleigh and reindeer", draw: flyingSleigh },
  ]);
  section("structures", "Paths and crossings", [
    {
      name: "Pasture fence and gate",
      draw: box => {
        const fence = fenceBuilder(box, () => 0);
        fence.bay(-2, 0, 0, 0);
        fence.bay(0, 0, 2, 0, true);
        fence.finish();
      },
    },
    { name: "Timber footbridge", draw: box => footbridge(box, -3, 3, 0, x => (Math.abs(x) >= 3 ? 0 : -1)) },
    { name: "Landing pier", draw: box => pier(box, { x: 0, z: 0 }, 1, 0, () => -1) },
    {
      name: "Shore stairs",
      draw: box =>
        shoreStairs(
          box,
          stairTreads(
            [0, 0.5, 1, 1.5].map(x => ({ x, z: 0 })),
            2,
            3,
          ),
        ),
    },
    { name: "Waypost", draw: box => waypost(box, 0, 0, 0) },
  ]);
}

// "darkGreen" becomes "Dark green".
function label(key: string) {
  const words = key.replace(/[A-Z]/g, c => " " + c.toLowerCase());
  return words[0].toUpperCase() + words.slice(1);
}

function hex(colour: number) {
  return "#" + new THREE.Color(colour).getHexString();
}

// Swatches for each family of main colours. Asset colours are left out.
function paletteSection() {
  const section = document.createElement("section");
  section.id = "palette";
  const heading = document.createElement("h2");
  heading.textContent = "Colour palette";
  const intro = document.createElement("p");
  intro.textContent = "The main colours that models draw from. A few assets add small colours of their own.";
  section.append(heading, intro);
  type Entry = number | readonly number[];
  const families = new Map<string, [string, Entry][]>();
  for (const [key, value] of Object.entries(palette)) {
    if (typeof value === "number" || Array.isArray(value))
      families.set("colours", [...(families.get("colours") ?? []), [key, value as Entry]]);
    else families.set(key, Object.entries(value as Record<string, Entry>));
  }
  for (const [family, entries] of families) {
    const title = document.createElement("h3");
    title.textContent = label(family);
    const list = document.createElement("ul");
    list.className = "swatches";
    for (const [name, value] of entries) {
      const colours = typeof value === "number" ? [value] : value;
      const item = document.createElement("li");
      const chip = document.createElement("div");
      chip.className = "chip";
      for (const colour of colours) {
        const band = document.createElement("span");
        band.style.background = hex(colour);
        band.title = hex(colour);
        chip.append(band);
      }
      const caption = document.createElement("span");
      caption.textContent = label(name);
      const code = document.createElement("code");
      code.textContent = colours.map(hex).join(" ");
      item.append(chip, caption, code);
      list.append(item);
    }
    section.append(title, list);
  }
  document.querySelector("#collection")!.append(section);
}

const canvas = document.createElement("canvas");
const context = canvas.getContext("webgl2", { antialias: true });
if (context) {
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  library(renderer);
} else {
  document.querySelector("#collection")!.textContent =
    "Viewing the models requires WebGL 2. Check that hardware acceleration is enabled.";
}
paletteSection();
