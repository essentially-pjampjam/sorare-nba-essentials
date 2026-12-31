/// <reference types="vitest/config" />
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build, defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Builds the page script (vite.content.config.ts) after every main build, also in watch mode. */
function contentScriptBuild(): Plugin {
  const contentDir = resolve(import.meta.dirname, "src/content");
  let outDir = "dist";
  return {
    name: "content-script-build",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    buildStart() {
      for (const file of readdirSync(contentDir)) this.addWatchFile(resolve(contentDir, file));
    },
    async closeBundle() {
      await build({ configFile: resolve(import.meta.dirname, "vite.content.config.ts"), build: { outDir } });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), contentScriptBuild()],
  test: {
    // Every file gets its own modules. Shared ones made mocks fail on computers with few cores (GitHub).
    isolate: true,
    // Work copies under .claude hold their own copies of every test.
    exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: resolve(import.meta.dirname, "sidepanel.html"),
        background: resolve(import.meta.dirname, "src/background/index.ts"),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === "background") return "background.js";
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
