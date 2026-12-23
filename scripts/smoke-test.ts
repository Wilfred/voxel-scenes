/// <reference lib="dom" />
// Open every scene in the built site at its default settings in headless
// Chrome and fail on any page error, console error, WebGL complaint or blank
// canvas. Run `npm run build` first, then `npm run smoke`, optionally naming
// scenes (`npm run smoke -- woods coast`). CI uses the runner's Google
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
    // Chrome asks for a favicon, which the site does not have.
    if (message.type() === "error" && !message.location().url.endsWith("/favicon.ico")) errors.push(message.text());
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
  // A blank or flat canvas means the scene drew nothing worth seeing, even
  // without an error. A landscape shows thousands of colours. Hide the
  // controls drawn over the canvas so their text does not count.
  await page.addStyleTag({ content: "header, .toolbox { visibility: hidden !important; }" });
  const clip = (await page.locator("canvas").boundingBox())!;
  const colours = await countColours(page, await page.screenshot({ clip }));
  if (colours < minimumColours) errors.push(`the canvas shows only ${colours} colours`);
  return errors;
}

const minimumColours = 500;

// Count the distinct colours in a screenshot by decoding it in the page.
function countColours(page: Page, png: Buffer) {
  return page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    return seen.size;
  }, png.toString("base64"));
}

// Run the page's animation loop for a single frame. Each software-rendered
// frame takes seconds, and the screenshot would wait behind them.
function singleFrame() {
  const request = window.requestAnimationFrame.bind(window);
  let frames = 0;
  window.requestAnimationFrame = callback => (frames++ < 1 ? request(callback) : 0);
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
    await page.addInitScript(singleFrame);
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
