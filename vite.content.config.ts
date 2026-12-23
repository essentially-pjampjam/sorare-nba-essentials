import { resolve } from "node:path";
import { defineConfig } from "vite";

/**
 * Builds the sorare.com page script as one self-contained classic file. Chrome refuses content
 * scripts with `import`, so it must never share chunks with the side panel. Runs after the main build.
 */
export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false,
    copyPublicDir: false,
    rollupOptions: {
      input: { sorareDetector: resolve(import.meta.dirname, "src/content/sorareDetector.ts") },
      output: { format: "iife", entryFileNames: "content/sorareDetector.js" },
    },
  },
});
