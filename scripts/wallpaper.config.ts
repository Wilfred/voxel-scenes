import { defineConfig } from "vite";

// Bundle the wallpaper script into the site as a standalone Node module.
export default defineConfig({
  build: {
    ssr: "scripts/wallpaper.ts",
    outDir: "dist",
    emptyOutDir: false,
    copyPublicDir: false,
    rolldownOptions: { output: { entryFileNames: "wallpaper.mjs" } },
  },
});
