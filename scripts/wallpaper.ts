// Download today's Voxel Scenes wallpaper from the site and set it as the
// desktop wallpaper on macOS, GNOME or Windows. CI renders the PNGs daily, so
// this needs only Node.js. `npm run build` bundles this file into the site as
// wallpaper.mjs, which runs on its own:
//
//   node wallpaper.mjs [OPTIONS]            download and apply now
//   node wallpaper.mjs refresh              apply unless the wallpaper is current
//   node wallpaper.mjs install [OPTIONS]    copy into the data directory and apply
//                                           at each lighting stop and at login
//   node wallpaper.mjs uninstall            remove the schedule and data directory
//
// OPTIONS are --size 2560x1600, 1920x1080 or 1080x2424, and --light to pin a
// lighting stop instead of following the local hour.
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { daylight, daylightIndex } from "../src/day.ts";
import { civilDay, wallpaperPath, wallpaperSizes } from "../src/wallpapers.ts";

const site = process.env.VOXEL_SCENES_SITE ?? "https://www.wilfred.me.uk/voxel-scenes/";
const label = "uk.me.wilfred.voxel-scenes";
const taskName = "Voxel Scenes wallpaper";
// Run at midnight for the new day's seed and whenever the lighting stop changes.
const hours = [0, ...daylight.slice(0, -1).map(stop => stop.before)];
// launchd skips calendar runs missed while a Mac sleeps, so macOS also checks this often.
// systemd waits this long to retry a failed run, such as one before the network is up.
const refreshSeconds = 300;

type Config = { size?: string; light?: string };

function dataDirectory(): string {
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

function checkConfig({ size, light }: Config): void {
  if (size && !wallpaperSizes.includes(size)) throw new Error(`--size must be one of ${wallpaperSizes.join(", ")}.`);
  if (light && !daylight.some(stop => stop.key === light)) {
    throw new Error(`--light must be one of ${daylight.map(stop => stop.key).join(", ")}.`);
  }
}

// Download `url` to `path`, replacing it only once the whole image has arrived.
async function download(url: URL, path: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download ${url.href} (HTTP ${response.status}).`);
  const temporary = `${path}.download`;
  await writeFile(temporary, new Uint8Array(await response.arrayBuffer()));
  await rename(temporary, path);
}

function powershell(script: string, env: Record<string, string> = {}): void {
  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
    { stdio: "inherit", env: { ...process.env, ...env } },
  );
}

function setWallpaper(path: string): void {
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
    const uri = pathToFileURL(path).href;
    function gsettings(key: string, value: string) {
      return execFileSync("gsettings", ["set", "org.gnome.desktop.background", key, value], { stdio: "inherit" });
    }
    gsettings("picture-options", "zoom");
    gsettings("picture-uri", uri);
    try {
      gsettings("picture-uri-dark", uri);
    } catch {
      // GNOME 41 and earlier have no separate dark-style wallpaper.
    }
  }
}

async function update(options: Config, onlyIfStale = false): Promise<void> {
  const config = { ...(await readConfig(dirname(import.meta.filename))), ...options };
  checkConfig(config);
  const now = new Date();
  const light = daylight[daylightIndex(config.light ?? "auto", now.getHours())].key;
  const url = new URL(wallpaperPath(now, light, config.size ?? wallpaperSizes[0]), site);

  const current = join(dataDirectory(), "current.txt");
  if (onlyIfStale && (await readFile(current, "utf8").catch(() => "")) === url.href) return;

  // GNOME only reloads the wallpaper when the URI changes, so each image keeps its own name.
  const wallpapers = join(dataDirectory(), "wallpapers");
  const path = join(wallpapers, `${civilDay(now)}-${basename(url.pathname)}`);
  await mkdir(wallpapers, { recursive: true });
  await download(url, path);
  setWallpaper(path);
  await writeFile(current, url.href);
  for (const file of await readdir(wallpapers)) {
    if (file !== basename(path)) await rm(join(wallpapers, file));
  }
  console.log(`Wallpaper set to ${path}`);
}

function schedulePaths(): string[] {
  if (process.platform === "darwin") return [join(homedir(), "Library", "LaunchAgents", `${label}.plist`)];
  const units = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user");
  return [join(units, "voxel-scenes-wallpaper.service"), join(units, "voxel-scenes-wallpaper.timer")];
}

async function schedule(script: string, directory: string): Promise<void> {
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
    function string(value: string) {
      return `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
    }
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

  function quote(value: string) {
    return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`;
  }
  await writeFile(
    unit,
    `[Unit]
Description=Voxel Scenes wallpaper

[Service]
Type=oneshot
ExecStart=${quote(process.execPath)} ${quote(script)}
Restart=on-failure
RestartSec=${refreshSeconds}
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

async function install(options: Config): Promise<void> {
  checkConfig(options);
  const source = import.meta.filename;
  if (!source.endsWith(".mjs")) throw new Error("Install from wallpaper.mjs, which `npm run build` writes to dist/.");
  const directory = dataDirectory();
  await mkdir(directory, { recursive: true });
  // Earlier versions rendered with a local copy of Playwright.
  for (const file of ["node_modules", "package.json", "package-lock.json", "current.json"]) {
    await rm(join(directory, file), { recursive: true, force: true });
  }
  const script = join(directory, "wallpaper.mjs");
  if (source !== script) await copyFile(source, script);
  await writeFile(join(directory, "config.json"), JSON.stringify(options, null, 2) + "\n");

  execFileSync(process.execPath, [script], { stdio: "inherit" });
  await schedule(script, directory);
  const times = hours.map(hour => `${String(hour).padStart(2, "0")}:00`).join(", ");
  console.log(`Installed in ${directory}. The wallpaper updates at ${times}, catching up at login.`);
}

async function uninstall(): Promise<void> {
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
    try {
      // Cancel any pending retry.
      execFileSync("systemctl", ["--user", "stop", basename(unit)], { stdio: "ignore" });
    } catch {
      // The service was not loaded.
    }
    await rm(unit, { force: true });
    await rm(timer, { force: true });
    execFileSync("systemctl", ["--user", "daemon-reload"], { stdio: "inherit" });
  }
  await rm(dataDirectory(), { recursive: true, force: true });
  console.log("Uninstalled.");
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { size: { type: "string" }, light: { type: "string" } },
});
const [command] = positionals;
const run =
  command === "install"
    ? install(values)
    : command === "uninstall"
      ? uninstall()
      : command === "refresh"
        ? update({}, true)
        : command === undefined
          ? update(values)
          : Promise.reject(new Error(`Unknown command ${command}.`));
run.catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
