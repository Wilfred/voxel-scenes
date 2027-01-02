# Working on Voxel Scenes

## Shared memory

Before starting work, locate or clone [Wilfred/shared_memory](https://github.com/Wilfred/shared_memory)
and read its README. Follow its instructions for syncing, consulting relevant
memories, recording useful findings, and consolidating, committing, and pushing
memory updates.

## Product and workflow

Voxel Scenes is a TypeScript and Three.js website for generating scenic voxel
wallpapers. The current workflow is to generate a landscape in the browser,
review it at full browser width, and save a PNG at the chosen size. A Linux laptop is
the first target. Keep that browser workflow portable to Windows and macOS.
CI renders the daily wallpaper PNGs with `scripts/daily-wallpapers.ts`.
`scripts/wallpaper.ts`, which the build publishes as a standalone
`wallpaper.mjs`, downloads and applies them. Keep its imports to Node
built-ins and small modules from `src/`.

[ART_STYLE.md](ART_STYLE.md) describes what the scenes should look like. This
file describes how to work on them.

- Commit completed, coherent changes regularly as local checkpoints.
- Work in small visual iterations and pause for feedback between experiments.
  Compare alternatives in one setting with the same seed and camera. When the
  camera itself is the experiment, keep the terrain and assets fixed.
- Use one localhost preview for discussion. Reuse the running server for this
  checkout. To start it on the usual port, run
  `npm run dev -- --port 5173 --strictPort`. Share a URL with the scene,
  framing, light and seed, such as
  `http://localhost:5173/?scene=woods&framing=vista&light=midday&seed=123`,
  so the user sees the same composition.
- Run `npm run format` before committing; CI rejects unformatted files.
  CI also runs `npm run lint`: oxlint, configured in `.oxlintrc.json`, and
  knip, which rejects unused exports, files and dependencies.
- Run `npm run build` for code changes and `npm run check` for generator
  changes. Use an explicit seed and lighting stop when checking a saved PNG. The check builds every scene across a sweep of seeds and fails on
  generation errors, routes that climb more than one terrain layer per
  tread, and colours or solid block sizes outside their limits. CI runs the
  limits apart, as `npm run check:limits`. `npm run check:scenes -- --hash`
  fingerprints each landscape, in no fixed order of scenes, so a refactor can show it changes nothing.
- After `npm run build`, `npm run smoke` opens every scene at its default
  settings in headless Chrome and fails on page errors or a blank canvas,
  as CI does. Without
  Google Chrome, point `CHROMIUM_PATH` at a Chromium binary.
- For visual changes, inspect the actual render at wallpaper size. Try a few
  seeds to catch clipped peaks, overlapping crowns, or paths that miss their
  destinations. Check the saved PNG when changing framing or rendering.

## Hard limits

These are rules, not guidelines. `npm run check:limits` enforces the limits on
blocks and colours, and CI reports it as "Colour and voxel limits".

- **Never draw a solid block finer than `smallestBlock`** in
  `scripts/check-limits.ts`, or off its grid. If a detail does not fit,
  simplify the model or leave the detail out.
- **Never draw a vehicle finer than `smallestVehicleBlock`**, 0.25 voxels.
  This covers boats, ships, carts and sleighs. Add every new vehicle to
  `src/vehicles.ts` so the check sees it.
- **Never add a main colour to make a model work.** Reuse or merge one.
- **Never loosen a limit to get a check to pass.** Do not lower
  `smallestBlock` or `smallestVehicleBlock`, raise the main colour cap, reduce
  the colour difference threshold, or exempt a model unless Wilfred has agreed
  to that change. Fix the model, or stop and ask.
- **Never give a scene its own voxel resolution.** Every scene follows the same
  sizes, so that they share one art style. Build land from cubes of 1 voxel,
  buildings and trees from blocks of 0.5, vehicles from 0.25 or larger, and
  animals and small props from 0.125 or larger. This includes snow, ice, sand
  and the sea bed. Do not draw land as slabs, scale a landscape up or down, or
  add a setting that changes these sizes.
- **Always give sizes in voxels**, in code, comments, docs and conversation.
  One voxel is a cube of land, one metre across. Never call anything else a
  voxel, and never measure in "units".
- Run `npm run check:limits` before committing any change to a model or colour.

## Building scenes

Woodland streams, hillsides, bays and islands should feel like places in the
same game.

- Plan and draw land on the same cells, 1 voxel across and centred on whole
  coordinates. Erosion, paths, buildings, fields and trees all use them. Do not
  plan on a coarser grid. Lay paths 2 voxels wide with `terrainTrail`, and give
  tree and shrub odds per cell.
- Generate terrain first, choose an existing relatively flat site, and thin
  just enough trees for the building and access. Connect cottage paths to
  visible destinations, such as a water landing.
- Choose a block size and align adjoining geometry to its grid. Check the
  faces where pieces meet. Give paths full coloured terrain voxels, stairs
  rises and runs in whole 0.5-voxel blocks, and bridges a usable approach on both banks.
  Smooth a path by choosing a gentler route and cutting whole terrain layers
  from high spots. Keep its surface on the surrounding voxel grid.
- Select crossings and occupied sites from the terrain. Rank bridge sites by
  span and bank access, and check the whole footprint of props such as stacked
  firewood. Place them beside the activity that explains their presence.
- Reuse `src/cottage.ts`, `src/trees.ts`, `src/water.ts`, the seeded streams
  in `src/random.ts` and the block and placement helpers in
  `src/voxels.ts`. Build terrain with the cached lattice and ground and land columns in
  `src/terrain.ts`, weather its hills with `weatheredLand` in
  `src/erosion.ts`, holding water and building pits fixed, choose sites with `src/sites.ts`, and lay fields, falls
  and woodland with `farmland`, `src/falls.ts` and `plantStand`. Register each
  placed feature with the scene's `clearings` so the woodland keeps clear of
  it. A generator returns the `Generated` shape in `src/landscape.ts`;
  describe its framing and focus in `src/scenes.ts`, which the page and
  `npm run check` share. To vary a scene from day to day, give it decks of
  layouts and features in `src/variety.ts`; any pair must look good together.
  Refine shared models across their scenes.
- Draw model colours from the main colours in `palette` in `src/palette.ts`,
  which the asset library shows. Add a colour to `assetColours` only when no
  main colour fits a detail of one asset, such as a duck's plumage.
  `npm run check` rejects an asset colour that is hard to tell from a main
  colour and a block in a colour from neither palette. It caps the number
  of colours in each palette. Lower the main cap whenever the main palette
  shrinks. Asset colours can be added more freely, raising their cap when
  a model needs one. Name main families for what they colour.
- Give a colour its texture in `src/textures.ts`, which every `VoxelMesh` applies.
  Where a colour has several uses, such as tan for paths and thatch, pass the
  texture's name to `box` instead.
- Draw per-cell variation that should not disturb the rest of a landscape,
  such as foam, from a positional hash rather than the seeded sequence.

## Choosing assets

- Voxel Scenes deliberately makes visually interesting, attractive landscapes
  from a small set of components. Do not add a new asset lightly. First vary
  the terrain, layout and composition, or reuse and refine an existing model.
  Add one only when nothing existing fills the role and it clearly belongs in
  the scene's setting and period.
- Never put people in a scene. Santa in his sleigh is the only exception.
- Choose simple, low-poly wildlife built from a few chunky shapes. Inspect
  the preview art for voxel density before recommending a pack.
- Judge third-party assets at the intended camera distance, beside a familiar
  object. Compare a tree to the cottage door, an animal to the path width,
  or a bench seat to a stair riser. Check both physical proportions and visible
  voxel size. Free and paid assets are both candidates. Verify the creator's
  link, available 3D formats, and licence before integrating a pack.

## Reproducible rendering

- Keep wildlife sampling on its own seeded random stream. Filter unsuitable
  footprints first, then use `weightedSite` in `src/sites.ts` for habitat
  preferences. Stand animals with `graze` in `src/village.ts`, which turns each
  one clear of its neighbours and fences. Use the nearest valid site when a
  fixed prop needs to serve a particular door, path or landing.
- Keep lighting independent of landscape generation. Set the sun, cloud colours
  and water response together. Compare the same scene URL in Vista and
  Rectangular model, rotate the camera, and check the lighting in the saved PNG.
- When extending a scene, use the seed-selected models in `src/designs.ts` and
  expose reusable models in the asset library. Follow the shared lattice and
  the small-animal scale exceptions in ART_STYLE.md.
