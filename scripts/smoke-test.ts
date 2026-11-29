// Open every scene in the built site at its default settings in headless
// Chrome and fail on any page error, console error or WebGL complaint. Run
// `npm run build` first, then `npm run smoke`, optionally naming scenes
// (`npm run smoke -- woods coast`). CI uses the runner's Google
// Chrome; set CHROMIUM_PATH to use another Chromium binary.
import { chromium, type Page } from "playwright-core";
import { preview } from "vite";

const server = await preview({ preview: { port: 0 }, logLevel: "error" });
const base = server.resolvedUrls!.local[0];
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" }),
  // Runners have no GPU, so render WebGL in software.
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

async function openScene(page: Page, scene: string) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error)));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  // A generation error stops the page before it shows a seed, so stop
  // waiting as soon as one is thrown. The losing wait ends when the page
  // closes, so its rejection is ignored.
  const thrown = page
    .waitForEvent("pageerror", { timeout: 0 })
    .then(() => "thrown")
    .catch(() => "closed");
  await page.goto(`${base}?scene=${scene}&seed=123`, { waitUntil: "domcontentloaded" });
  // The seed appears once the landscape is generated and drawn.
  const drawn = page
    .locator("#seed")
    .filter({ hasText: /\d+$/ })
    .waitFor({ state: "attached" })
    .then(() => "drawn");
  if ((await Promise.race([drawn, thrown])) === "thrown") {
    drawn.catch(() => {});
    return errors;
  }
  const message = (await page.locator("#status").textContent())?.trim();
  if (message) errors.push(message);
  return errors;
}

const failures: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(180_000);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  // Read the scene list from the page so new scenes are covered automatically.
  const available = await page
    .locator("#scene option")
    .evaluateAll(options => options.map(o => o.getAttribute("value")!));
  const requested = process.argv.slice(2);
  const scenes = requested.length ? available.filter(scene => requested.includes(scene)) : available;
  await page.close();
  for (const scene of scenes) {
    const started = performance.now();
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    page.setDefaultTimeout(180_000);
    try {
      const errors = await openScene(page, scene);
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      if (errors.length) failures.push(`${scene}: ${errors.join("; ")}`);
      console.log(`${scene}: ${errors.length ? "failed" : "rendered"} in ${seconds}s`);
    } catch (error) {
      failures.push(`${scene}: ${error}`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
