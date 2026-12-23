// Render the static wallpapers the site publishes daily: the wallpaper scene
// at each lighting stop and size for yesterday, today and tomorrow in UTC, so
// every time zone finds its local date. Run `npm run build` first; the PNGs go
// to dist/wallpapers/YYYY-MM-DD/<light>-<size>.png. CI uses the runner's
// Google Chrome; set CHROMIUM_PATH to use another Chromium binary.
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { daylight } from "../src/day.ts";
import { wallpaperPath, wallpaperScene, wallpaperSizes } from "../src/wallpapers.ts";

// Dates below are UTC, here and in the page.
process.env.TZ = "UTC";

const server = await preview({ preview: { port: 0 }, logLevel: "error" });
const base = server.resolvedUrls!.local[0];
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" }),
  // Runners have no GPU, so render WebGL in software.
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

// Save the PNG the page exports for `url`, with the page's clock fixed at
// `date` so it picks that day's seed and season.
async function savePng(url: URL, path: string, date: Date) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, timezoneId: "UTC" });
  try {
    page.setDefaultTimeout(300_000);
    await page.clock.setFixedTime(date);
    // Saving draws its own frame, so turn off the animation loop, whose slow
    // software-rendered frames would delay it. The clock replaces
    // requestAnimationFrame, so do this after setting it.
    await page.addInitScript("window.requestAnimationFrame = () => 0");
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await page.locator("#seed").filter({ hasText: /\d+$/ }).waitFor({ state: "attached" });
    // The site's idle controls can be hidden by the time a headless render finishes.
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save").dispatchEvent("click")]);
    await download.saveAs(path);
  } finally {
    await page.close();
  }
}

try {
  const now = new Date();
  for (const offset of [-1, 0, 1]) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
    for (const size of wallpaperSizes) {
      for (const { key } of daylight) {
        const started = performance.now();
        const url = new URL(base);
        const scene = wallpaperScene(date);
        if (scene) url.searchParams.set("scene", scene);
        url.searchParams.set("light", key);
        url.searchParams.set("size", size);
        const path = join("dist", wallpaperPath(date, key, size));
        await mkdir(dirname(path), { recursive: true });
        await savePng(url, path, date);
        console.log(`${path} in ${((performance.now() - started) / 1000).toFixed(1)}s`);
      }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
