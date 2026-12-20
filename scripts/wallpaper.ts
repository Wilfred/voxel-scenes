// Render today's Voxel Scenes landscape in headless Chrome or Edge and set it
// as the desktop wallpaper on macOS, GNOME or Windows. `npm run build` bundles
// this file into the site as wallpaper.mjs, which runs on its own:
//
//   node wallpaper.mjs [URL]            render and apply now
//   node wallpaper.mjs refresh          apply unless the wallpaper already shows
//                                       today's landscape at this lighting stop
//   node wallpaper.mjs install [URL]    copy into the data directory and apply
//                                       at each lighting stop and at login
//   node wallpaper.mjs uninstall        remove the schedule and data directory
import { execFileSync, execSync } from "node:child_process";
import { constants } from "node:fs";
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { daylight, daylightIndex } from "../src/day.ts";

const defaultUrl = "https://www.wilfred.me.uk/voxel-scenes/";
const label = "uk.me.wilfred.voxel-scenes";
const taskName = "Voxel Scenes wallpaper";
// Run at midnight for the new day's seed and whenever the lighting stop changes.
const hours = [0, ...daylight.slice(0, -1).map(stop => stop.before)];
// launchd skips calendar runs missed while a Mac sleeps, so macOS also checks this often.
const refreshSeconds = 300;

type Config = { url?: string; chromiumPath?: string };

// From 10 December to New Year's Day inclusive.
function isChristmas(date: Date) {
  const month = date.getMonth();
  const day = date.getDate();
  return (month === 11 && day >= 10) || (month === 0 && day === 1);
}

function dataDirectory() {
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Voxel Scenes");
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? homedir(), "Voxel Scenes");
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "voxel-scenes");
}

async function readConfig(directory: string): Promise<Config> {
  try {
    return JSON.parse(await readFile(join(directory, "config.json"), "utf8"));
  } catch {
    return {};
  }
}

async function loadPlaywright() {
  try {
    return await import("playwright-core");
  } catch (error) {
    if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error(
      "playwright-core is not installed. Run `node wallpaper.mjs install`, which installs it alongside the script.",
    );
  }
}

async function findOnPath(names: string[]) {
  for (const name of names) {
    for (const directory of (process.env.PATH ?? "").split(delimiter)) {
      const path = join(directory, name);
      try {
        await access(path, constants.X_OK);
        return path;
      } catch {
        // Not in this directory.
      }
    }
  }
}

async function launchBrowser(chromiumPath: string | undefined) {
  const { chromium } = await loadPlaywright();
  const args = ["--enable-unsafe-swiftshader"];
  if (chromiumPath) return chromium.launch({ executablePath: chromiumPath, args });
  try {
    return await chromium.launch({ channel: "chrome", args });
  } catch (error) {
    if (process.platform === "win32") return chromium.launch({ channel: "msedge", args });
    const executablePath = process.platform === "linux" && (await findOnPath(["chromium", "chromium-browser"]));
    if (!executablePath) throw error;
    return chromium.launch({ executablePath, args });
  }
}

async function downloadWallpaper(url: URL, directory: string, chromiumPath: string | undefined) {
  const browser = await launchBrowser(chromiumPath);
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.setDefaultTimeout(300_000);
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
    await browser.close();
  }
}

function powershell(script: string, env: Record<string, string> = {}) {
  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { stdio: "inherit", env: { ...process.env, ...env } },
  );
}

function setWallpaper(path: string) {
  if (process.platform === "darwin") {
    execFileSync(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        `
    ObjC.import("AppKit");
    function run(argv) {
      var image = $.NSURL.fileURLWithPath(argv[0]);
      var screens = $.NSScreen.screens;
      if (screens.count === 0) throw new Error("No displays in this macOS session.");
      var workspace = $.NSWorkspace.sharedWorkspace;
      for (var i = 0; i < screens.count; i++) {
        var error = Ref();
        if (!workspace.setDesktopImageURLForScreenOptionsError(image, screens.objectAtIndex(i), $.NSDictionary.dictionary, error)) {
          throw new Error(ObjC.unwrap(error[0].localizedDescription));
        }
      }
    }
  `,
        path,
      ],
      { stdio: "inherit" },
    );
  } else if (process.platform === "win32") {
    powershell(
      `
      $ErrorActionPreference = 'Stop'
      Set-ItemProperty 'HKCU:\\Control Panel\\Desktop' WallpaperStyle 10
      Set-ItemProperty 'HKCU:\\Control Panel\\Desktop' TileWallpaper 0
      Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class VoxelScenes { [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool SystemParametersInfo(int action, int param, string value, int flags); }'
      # SPI_SETDESKWALLPAPER, saved to the profile and broadcast to running apps.
      if (-not [VoxelScenes]::SystemParametersInfo(20, 0, $env:VOXEL_SCENES_WALLPAPER, 3)) { throw [ComponentModel.Win32Exception]::new() }
      `,
      { VOXEL_SCENES_WALLPAPER: path },
    );
  } else {
    // GNOME only reloads the wallpaper when the URI changes, and each export has its own filename.
    const uri = pathToFileURL(path).href;
    const gsettings = (key: string, value: string) =>
      execFileSync("gsettings", ["set", "org.gnome.desktop.background", key, value], { stdio: "inherit" });
    gsettings("picture-options", "zoom");
    gsettings("picture-uri", uri);
    try {
      gsettings("picture-uri-dark", uri);
    } catch {
      // GNOME 41 and earlier have no separate dark-style wallpaper.
    }
  }
}

// Identifies the image a render would produce now: the URL, the day's seed and the lighting stop.
function wallpaperKey(url: URL, date: Date) {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-");
  const light = daylight[daylightIndex(url.searchParams.get("light"), date.getHours())].key;
  return JSON.stringify({ url: url.href, day, light });
}

async function update(urlArgument: string | undefined, onlyIfStale = false) {
  const directory = dirname(import.meta.filename);
  const config = await readConfig(directory);
  const now = new Date();
  const url = new URL(urlArgument ?? config.url ?? defaultUrl);
  url.searchParams.delete("seed");
  url.searchParams.delete("season");
  if (!url.searchParams.has("scene") && isChristmas(now)) url.searchParams.set("scene", "christmas");
  if (!url.searchParams.has("light")) url.searchParams.set("light", "auto");
  if (!url.searchParams.has("size")) url.searchParams.set("size", "2560x1600");

  const key = wallpaperKey(url, now);
  const current = join(dataDirectory(), "current.json");
  if (onlyIfStale && (await readFile(current, "utf8").catch(() => "")) === key) return;

  const wallpapers = join(dataDirectory(), "wallpapers");
  await mkdir(wallpapers, { recursive: true });
  const path = await downloadWallpaper(url, wallpapers, process.env.CHROMIUM_PATH ?? config.chromiumPath);
  setWallpaper(path);
  await writeFile(current, key);
  for (const file of await readdir(wallpapers)) {
    if (file.endsWith(".png") && file !== basename(path)) await rm(join(wallpapers, file));
  }
  console.log(`Wallpaper set to ${path}`);
}

function schedulePaths() {
  if (process.platform === "darwin") return [join(homedir(), "Library", "LaunchAgents", `${label}.plist`)];
  const units = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user");
  return [join(units, "voxel-scenes-wallpaper.service"), join(units, "voxel-scenes-wallpaper.timer")];
}

async function schedule(script: string, directory: string) {
  if (process.platform === "win32") {
    powershell(
      `
      $ErrorActionPreference = 'Stop'
      # conhost --headless keeps a console window from opening on each run.
      $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\conhost.exe" -Argument "--headless \`"$env:VOXEL_SCENES_NODE\`" \`"$env:VOXEL_SCENES_SCRIPT\`""
      $triggers = @(New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\\$env:USERNAME")
      foreach ($hour in $env:VOXEL_SCENES_HOURS -split ',') { $triggers += New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours([int]$hour)) }
      $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
      Register-ScheduledTask -TaskName '${taskName}' -Action $action -Trigger $triggers -Settings $settings -Force | Out-Null
      `,
      { VOXEL_SCENES_NODE: process.execPath, VOXEL_SCENES_SCRIPT: script, VOXEL_SCENES_HOURS: hours.join(",") },
    );
    return;
  }

  const [unit, timer] = schedulePaths();
  await mkdir(dirname(unit), { recursive: true });
  if (process.platform === "darwin") {
    const string = (value: string) =>
      `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
    const log = join(directory, "wallpaper.log");
    await writeFile(
      unit,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${string(label)}
  <key>ProgramArguments</key>
  <array>${string(process.execPath)}${string(script)}${string("refresh")}</array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>${refreshSeconds}</integer>
  <key>StartCalendarInterval</key>
  <array>
${hours.map(hour => `    <dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>0</integer></dict>`).join("\n")}
  </array>
  <key>StandardOutPath</key>${string(log)}
  <key>StandardErrorPath</key>${string(log)}
</dict>
</plist>
`,
    );
    const domain = `gui/${process.getuid!()}`;
    try {
      execFileSync("launchctl", ["bootout", domain, unit], { stdio: "ignore" });
    } catch {
      // The agent was not loaded.
    }
    execFileSync("launchctl", ["bootstrap", domain, unit], { stdio: "inherit" });
    return;
  }

  const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`;
  await writeFile(
    unit,
    `[Unit]
Description=Voxel Scenes wallpaper

[Service]
Type=oneshot
ExecStart=${quote(process.execPath)} ${quote(script)}
`,
  );
  // Persistent catches up on a run missed while the machine was off or logged out.
  await writeFile(
    timer,
    `[Unit]
Description=Update the Voxel Scenes wallpaper

[Timer]
OnCalendar=*-*-* ${hours.map(hour => String(hour).padStart(2, "0")).join(",")}:00:00
Persistent=true

[Install]
WantedBy=timers.target
`,
  );
  execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
  execFileSync("systemctl", ["--user", "enable", "--now", basename(timer)], { stdio: "inherit" });
}

async function install(urlArgument: string | undefined) {
  const source = import.meta.filename;
  if (!source.endsWith(".mjs")) throw new Error("Install from wallpaper.mjs, which `npm run build` writes to dist/.");
  const directory = dataDirectory();
  await mkdir(directory, { recursive: true });
  const script = join(directory, "wallpaper.mjs");
  if (source !== script) await copyFile(source, script);
  const config: Config = { url: urlArgument, chromiumPath: process.env.CHROMIUM_PATH };
  await writeFile(join(directory, "config.json"), JSON.stringify(config, null, 2) + "\n");
  await writeFile(join(directory, "package.json"), '{ "private": true }\n');
  execSync("npm install --no-audit --no-fund --loglevel=error playwright-core@1", { cwd: directory, stdio: "inherit" });

  execFileSync(process.execPath, [script], { stdio: "inherit" });
  await schedule(script, directory);
  const times = hours.map(hour => `${String(hour).padStart(2, "0")}:00`).join(", ");
  console.log(`Installed in ${directory}. The wallpaper updates at ${times}, catching up at login.`);
}

async function uninstall() {
  if (process.platform === "win32") {
    powershell(`Unregister-ScheduledTask -TaskName '${taskName}' -Confirm:$false -ErrorAction SilentlyContinue`);
  } else if (process.platform === "darwin") {
    const [agent] = schedulePaths();
    try {
      execFileSync("launchctl", ["bootout", `gui/${process.getuid!()}`, agent], { stdio: "ignore" });
    } catch {
      // The agent was not loaded.
    }
    await rm(agent, { force: true });
  } else {
    const [unit, timer] = schedulePaths();
    try {
      execFileSync("systemctl", ["--user", "disable", "--now", basename(timer)], { stdio: "ignore" });
    } catch {
      // The timer was not enabled.
    }
    await rm(unit, { force: true });
    await rm(timer, { force: true });
    execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
  }
  await rm(dataDirectory(), { recursive: true, force: true });
  console.log("Uninstalled.");
}

const [command, argument] = process.argv.slice(2);
const run =
  command === "install"
    ? install(argument)
    : command === "uninstall"
      ? uninstall()
      : command === "refresh"
        ? update(undefined, true)
        : update(command);
run.catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
