// Render the static wallpapers the site publishes daily: today's default
// landscape in UTC at each lighting stop and size. Run `npm run build` first;
// the PNGs go to dist/wallpapers/YYYY-MM-DD/<light>-<size>.png. CI uses the runner's Google
// Chrome; set CHROMIUM_PATH to use another Chromium binary.
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { daylight } from "../src/day.ts";
import { renderWallpaper } from "./render.ts";

// A Pixel 9 in portrait, then two desktop sizes.
const sizes = ["1080x2424", "2560x1600", "1920x1080"];

const server = await preview({ preview: { port: 0 }, logLevel: "error" });
const base = server.resolvedUrls!.local[0];
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" }),
  // Runners have no GPU, so render WebGL in software.
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
try {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12));
  const directory = join("dist", "wallpapers", date.toISOString().slice(0, 10));
  await mkdir(directory, { recursive: true });
  for (const size of sizes) {
    for (const { key } of daylight) {
      const started = performance.now();
      const url = new URL(base);
      url.searchParams.set("light", key);
      url.searchParams.set("size", size);
      const path = join(directory, `${key}-${size}.png`);
      await rename(await renderWallpaper(browser, url, directory, date), path);
      console.log(`${path} in ${((performance.now() - started) / 1000).toFixed(1)}s`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
