// Save a Voxel Scenes PNG from a headless browser. Shared by the desktop
// wallpaper script and the published phone wallpapers.
import { mkdtemp, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Browser } from "playwright-core";

// Save the PNG the page exports for `url` into `directory`. With `date`, the
// page sees that moment as the current time in UTC, which picks the daily
// seed and season.
export async function renderWallpaper(browser: Browser, url: URL, directory: string, date?: Date) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, ...(date && { timezoneId: "UTC" }) });
  try {
    page.setDefaultTimeout(300_000);
    if (date) await page.clock.setFixedTime(date);
    const response = await page.goto(url.href, { waitUntil: "domcontentloaded" });
    if (!response?.ok()) throw new Error(`Could not load Voxel Scenes (HTTP ${response?.status()}).`);

    const status = await page.locator("#status").textContent();
    if (status?.includes("WebGL")) throw new Error(status);
    await page.locator("#seed").filter({ hasText: /\d+$/ }).waitFor({ state: "attached" });

    // The site's idle controls can be hidden by the time a headless render finishes.
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save").dispatchEvent("click")]);
    const filename = basename(download.suggestedFilename());
    if (!filename.endsWith(".png")) throw new Error("The site did not export a PNG.");

    const path = join(directory, filename);
    const temporaryDirectory = await mkdtemp(join(directory, ".download-"));
    try {
      const temporaryFile = join(temporaryDirectory, filename);
      await download.saveAs(temporaryFile);
      await rename(temporaryFile, path);
      return path;
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  } finally {
    await page.close();
  }
}
