import type { daylight } from "./day";
import * as THREE from "three";
import { skyColours } from "./palette";

// Turn a preset's sun to an azimuth, measured like a camera's from +z, keeping its height.
export function sunToward(preset: LightingPreset, azimuth: number): LightingPreset {
  const [x, y, z] = preset.position;
  const r = Math.hypot(x, z);
  return { ...preset, position: [Math.sin(azimuth) * r, y, Math.cos(azimuth) * r] };
}

// Light a scene with a sun and a sky, starting at midday.
export function lightScene(scene: THREE.Scene): { sun: THREE.DirectionalLight; sky: THREE.HemisphereLight } {
  const preset: LightingPreset = lightingPresets.midday;
  const sun = new THREE.DirectionalLight(preset.sunlight, preset.sun);
  sun.position.set(...preset.position);
  const sky = new THREE.HemisphereLight(skyColours.skyLight, skyColours.groundLight, preset.ambient);
  scene.add(sun, sun.target, sky);
  return { sun, sky };
}

export type LightingPreset = {
  // The direction of the sun. A sun on the horizon is turned to face the
  // vista camera, so its azimuth here only applies to the other stops.
  position: [number, number, number];
  onHorizon?: boolean;
  sunlight: number;
  sun: number;
  ambient: number;
  sky: number;
  horizon: number;
  zenith: number;
  ripple: number;
  haze: number;
  cloudCover: number;
  cloudShade: number;
};

type Daylight = (typeof daylight)[number]["key"];

export const lightingPresets = {
  midday: {
    cloudCover: 0.48,
    cloudShade: 0xb9c9ce,
    position: [-52, 42, 36],
    sunlight: skyColours.sun,
    sun: 2.4,
    ambient: 1.2,
    sky: skyColours.clearSky,
    horizon: skyColours.horizon,
    zenith: skyColours.zenith,
    ripple: 1,
    haze: 0.0025,
  },
  morning: {
    cloudCover: 0.52,
    cloudShade: 0xc1b8af,
    position: [-60, 28, 20],
    sunlight: 0xffddb1,
    sun: 2.3,
    ambient: 1.1,
    sky: 0xf1d1b2,
    horizon: 0xffdcbb,
    zenith: 0x9cbbd1,
    ripple: 0.65,
    haze: 0.00275,
  },
  sunrise: {
    position: [-50, 0.7, -68],
    onHorizon: true,
    sunlight: 0xffd2a1,
    sun: 1.75,
    ambient: 1.62,
    sky: 0xf1c2ac,
    horizon: 0xffdec8,
    zenith: 0x93a6c5,
    ripple: 0.55,
    haze: 0.0029,
    cloudCover: 0.64,
    cloudShade: 0xbda4b6,
  },
  evening: {
    position: [60, 28, -4],
    sunlight: 0xffdbac,
    sun: 2.1,
    ambient: 1.35,
    sky: 0xe6c7ac,
    horizon: 0xf2d6ba,
    zenith: 0x91a9bc,
    ripple: 0.75,
    haze: 0.0025,
    cloudCover: 0.48,
    cloudShade: 0xb0a6ac,
  },
  sunset: {
    position: [38, 0.7, -70],
    onHorizon: true,
    sunlight: 0xffbc82,
    sun: 1.78,
    ambient: 1.55,
    sky: 0xeeb195,
    horizon: 0xf4c2a5,
    zenith: 0x898cad,
    ripple: 0.68,
    haze: 0.0029,
    cloudCover: 0.68,
    cloudShade: 0xb295aa,
  },
} satisfies Record<Daylight, LightingPreset>;
