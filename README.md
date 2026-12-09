![voxel scenes logo](logo.png)

Generate a cosy voxel landscape in the browser and save it as a desktop wallpaper.
Choose Lagoon island, Crescent bay, Island chain, Winter skerries, Woodland stream,
Orchard millpond, Hillside falls, Coast and valley or Christmas cottage.
[Open the generator](https://www.wilfred.me.uk/voxel-scenes/) or
[rotate the models in the asset library](https://www.wilfred.me.uk/voxel-scenes/assets.html).

## Running the generator

With Node.js 22.12 or newer installed, run `npm ci` and `npm run dev -- --port 5173 --strictPort`,
then open the local URL printed by Vite. Choose a scene and generate a landscape.
Vista framing looks across the land in perspective toward a hazy horizon.
Rectangular model framing shows the whole place as a miniature block. Save PNG
exports at the size chosen beside it, which defaults to this screen's resolution
and always offers 2560 × 1600. The preview takes the same shape.

Run `npm run build` to type-check the TypeScript and create the static site
in `dist/`. Run `npm run preview` to serve that build locally. Run
`npm run check` to generate every scene across a sweep of seeds and check
that each builds and that its paths climb at most one terrain layer per step.

Voxel density controls how many terrain cells fit across the wallpaper.
The range is 0.6× to 4× in 0.2 steps, with 1× as the default. The scene updates
when you release the slider. The export size stays the same.
Each landscape draws from four cottages, four pines, four broadleaves and three
palms using its seed, so
every design appears across the days. The asset library shows them all, each
tree with its adult and sapling. Scroll or pinch over the preview, or use the
− and + buttons, to zoom from 50% to 400%. Press R, click Reset, or double-click
the preview to restore the opening view. Home also works when the preview has focus.
The controls fade after a few idle seconds and return when you move. Press Space
or Escape, or tap the preview on a touch screen, to toggle them at any time.
Hiding them keeps them out of the way for a minute while you move around; the
button in the corner brings them back.

The opening seed comes from the local calendar date. Reload to revisit today's
landscape, or press N or click the New button for a random seed. The `scene`,
`framing`, `light`, `seed` and `size` URL parameters open a particular composition,
for example `?scene=woods&framing=model&light=morning&seed=123&size=2560x1600`. In Orchard millpond, follow
the headrace past the waterwheel to the duck pond and the cart track to the
orchard stall. The orchard blossoms in April and May, and a small wreath hangs
on the mill door in December.

Four short voxel rays estimate contact shade around opaque surfaces. Larger
landscapes use coarser tracing cells. Three.js Reflector captures the landscape
for flat water, with the sky filling the gaps. The falling faces of the
waterfall scatter the reflected sky. Shallow water shows the bed through it.
Direct sunlight uses shadow maps.

## Daily wallpaper

The site publishes a standalone script that renders today's landscape in
headless Google Chrome and sets it as the desktop wallpaper on macOS, GNOME or
Windows. It needs Node.js 22 or newer, npm and Google Chrome. Windows can use
Microsoft Edge instead, and Linux can use `chromium` or `chromium-browser` on
the PATH. Set `CHROMIUM_PATH` to use another Chromium binary.

On macOS or Linux, download the script and install it:

```sh
curl -fsSLO https://www.wilfred.me.uk/voxel-scenes/wallpaper.mjs
node wallpaper.mjs install
```

On Windows, in PowerShell:

```powershell
Invoke-WebRequest https://www.wilfred.me.uk/voxel-scenes/wallpaper.mjs -OutFile wallpaper.mjs
node wallpaper.mjs install
```

Installing copies the script into a data directory with its own copy of
Playwright, so you can delete the download afterwards. The data directory is
`~/Library/Application Support/Voxel Scenes` on macOS, `~/.local/share/voxel-scenes`
on Linux and `%LOCALAPPDATA%\Voxel Scenes` on Windows. The script applies a
2560 × 1600 wallpaper straight away, then again at 00:00 for the new day's seed
and whenever the lighting stop changes. It uses a launchd agent on macOS, a
systemd user timer on Linux and a Task Scheduler task on Windows, which also
run at login to catch up. Only the current wallpaper is kept.

To choose a scene, framing, lighting stop or size, pass a quoted generator URL:

```sh
node wallpaper.mjs install 'https://www.wilfred.me.uk/voxel-scenes/?scene=woods&framing=model'
```

Run `install` again to change the URL or update the script, and
`node wallpaper.mjs uninstall` to remove the schedule and data directory.
Running the script without `install` applies a wallpaper once. From a
checkout, `npm run wallpaper` does the same.

The script uses the local calendar date for the seed and picks lighting from
the local hour on each run. Sunrise is before 08:00, Morning is 08:00–10:59,
Midday is 11:00–14:59, Evening is 15:00–17:59, and Sunset is from 18:00. Set
`light=sunrise`, `morning`, `midday`, `evening` or `sunset` in the URL to pin a stop.

## Phone wallpapers

The site also publishes the day's default landscape at 1080 × 2400 for each
lighting stop, rendered daily for yesterday, today and tomorrow in UTC:

```
https://www.wilfred.me.uk/voxel-scenes/wallpapers/YYYY-MM-DD/LIGHT-1080x2400.png
```

On Android, an automation app such as Tasker or MacroDroid can download the
file for the local date and lighting stop at 00:00, 08:00, 11:00, 15:00 and
18:00, then set it as the wallpaper. Locally, `npm run build` followed by
`npm run phone-wallpapers` writes the files to `dist/wallpapers`.

## Lighting

The Lighting slider moves through five stops from Sunrise to Sunset while keeping
the scene and camera in place. The browser opens at Midday by default. Use
`light=auto` in a browser URL to pick a stop from the local hour on load.
Vista skies and water reflections share a cloud map. Rectangular models keep
their plain backdrop.

Compare the woodland bridge at seed 123 at [sunrise](https://www.wilfred.me.uk/voxel-scenes/?scene=woods&framing=vista&light=sunrise&seed=123)
and [sunset](https://www.wilfred.me.uk/voxel-scenes/?scene=woods&framing=vista&light=sunset&seed=123).
