import * as THREE from "three";
import type { Cell } from "./cells";
import { blockBounds, blockStride } from "./surface";
import type { VoxelMesh } from "./voxels";

// The vista's vertical field of view, and how far it looks down unless a scene
// says otherwise, in degrees.
export const vistaFov = 36;
export const vistaPitch = 13;

// The vista camera stands back from its focus in proportion to the scene's
// model frame and the density, so a denser landscape shows more land
// at the same apparent size.
export function vistaReach(modelHeight: number, density: number): number {
  return 3.1 * modelHeight * density;
}

// The opening camera stands off the focus to the front and side of the
// facade, an azimuth from +z. In a mirrored landscape it stands to the
// other side.
export function openingOffset(facade: number, rise: number, mirrored = false): THREE.Vector3 {
  return new THREE.Vector3(mirrored ? -32 : 32, rise, 80).applyAxisAngle(new THREE.Vector3(0, 1, 0), facade);
}

// How far across the frame a vista aims beside its focus, to set the focus on
// a third, facing into the larger part of the frame. The camera stands off at
// `azimuth`, and the shift is toward its right.
export function thirdsShift(azimuth: number, facade: number, reach: number, aspect: number): number {
  const halfWidth = reach * Math.tan(THREE.MathUtils.degToRad(vistaFov / 2)) * aspect;
  return ((Math.sin(facade - azimuth) < 0 ? -1 : 1) * halfWidth) / 3;
}

// Where the opening vista's camera stands in a landscape screen, for a scene
// that sets its focus on a third. The pitch is in degrees.
export function vistaEye(focus: THREE.Vector3, facade: number, pitch: number, reach: number): THREE.Vector3 {
  const offset = openingOffset(facade, 0);
  const azimuth = Math.atan2(offset.x, offset.z);
  const shift = thirdsShift(azimuth, facade, reach, 16 / 9);
  offset.y = offset.length() * Math.tan(THREE.MathUtils.degToRad(pitch));
  offset.setLength(reach).add(focus);
  offset.x += shift * Math.cos(azimuth);
  offset.z -= shift * Math.sin(azimuth);
  return offset;
}

// The level direction from the focus toward the opening camera.
export function towardCamera(facade: number): Cell {
  const { x, z } = openingOffset(facade, 0).normalize();
  return { x, z };
}

// How far a point lies on the opening camera's side of `centre`: zero on the
// far side, rising to 1 + `bias` straight toward the camera. A positive bias
// widens the favoured side past square-on.
export function cameraSide(facade: number, centre: Cell, bias: number): (x: number, z: number) => number {
  const toward = towardCamera(facade);
  return (x: number, z: number) =>
    Math.max(
      0,
      ((x - centre.x) * toward.x + (z - centre.z) * toward.z) / Math.hypot(x - centre.x, z - centre.z) + bias,
    );
}

// Use small bounds so empty corners of an irregular outline don't dictate the
// framing. A model shows everything down to its base. A vista fits the land
// within a radius of its focus and lets the deeper beds fade out.
export function framingPoints(
  { blocks }: VoxelMesh,
  density: number,
  vista?: { focus: THREE.Vector3; radius: number },
): THREE.Vector3[] {
  const tiles = new Map<string, THREE.Box3>();
  const bounds = new THREE.Box3();
  const tileSize = 4 * density;
  const framingFloor = vista ? -1.5 : -Infinity;
  for (let at = 0; at < blocks.length; at += blockStride) {
    const x = blocks[at];
    const y = blocks[at + 1];
    const z = blocks[at + 2];
    if (vista && Math.hypot(x - vista.focus.x, z - vista.focus.z) > vista.radius) continue;
    blockBounds(blocks, at, bounds);
    if (bounds.max.y < framingFloor) continue;
    bounds.min.y = Math.max(bounds.min.y, framingFloor);
    // Terrain runs merge along a row, so a run centred near the focus
    // can reach far beyond it; frame only the part within reach.
    if (vista) {
      bounds.min.x = Math.max(bounds.min.x, vista.focus.x - vista.radius);
      bounds.max.x = Math.min(bounds.max.x, vista.focus.x + vista.radius);
      bounds.min.z = Math.max(bounds.min.z, vista.focus.z - vista.radius);
      bounds.max.z = Math.min(bounds.max.z, vista.focus.z + vista.radius);
    }
    const key = `${Math.floor(x / tileSize)},${Math.floor(y / tileSize)},${Math.floor(z / tileSize)}`;
    const tile = tiles.get(key);
    if (tile) tile.union(bounds);
    else tiles.set(key, bounds.clone());
  }
  const points: THREE.Vector3[] = [];
  for (const { min, max } of tiles.values()) {
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) points.push(new THREE.Vector3(x, y, z));
      }
    }
  }
  return points;
}

// The zoom and middle that fit boxes across the width of the image, with a
// small margin either side.
export function fitAcross(camera: THREE.Camera, boxes: readonly THREE.Box3[]): { zoom: number; centerX: number } {
  const across = new THREE.Box3();
  const corner = new THREE.Vector3();
  for (const { min, max } of boxes)
    for (const x of [min.x, max.x])
      for (const y of [min.y, max.y])
        for (const z of [min.z, max.z]) across.expandByPoint(corner.set(x, y, z).project(camera));
  return { zoom: 1.84 / (across.max.x - across.min.x), centerX: (across.min.x + across.max.x) / 2 };
}

// Centring moves the points' bounds to the middle of the image, rather than
// keeping the camera's target there.
export function zoomToFit(
  camera: THREE.Camera,
  points: readonly THREE.Vector3[],
  center: boolean,
): { zoom: number; centerX: number; centerY: number } {
  camera.updateMatrixWorld();
  const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const projected = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    projected.copy(point).applyMatrix4(viewProjection);
    minX = Math.min(minX, projected.x);
    maxX = Math.max(maxX, projected.x);
    minY = Math.min(minY, projected.y);
    maxY = Math.max(maxY, projected.y);
  }
  const centerX = center ? (minX + maxX) / 2 : 0;
  const centerY = center ? (minY + maxY) / 2 : 0;
  const extent = Math.max(maxX - centerX, centerX - minX, maxY - centerY, centerY - minY);
  // Leave six percent of the image on each edge.
  return { zoom: 0.88 / extent, centerX, centerY };
}
