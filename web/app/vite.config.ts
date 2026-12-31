import { cpSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const root = import.meta.dirname;
const repo = resolve(root, "../..");
const out = resolve(repo, "dist-web");
const { version } = JSON.parse(readFileSync(resolve(repo, "package.json"), "utf8")) as { version: string };

/** `npm run build:web`: the same tool as the extension, as a website under /nba/. */
export default defineConfig({
  root,
  base: "/nba/",
  publicDir: false,
  define: {
    "import.meta.env.VITE_PLATFORM": JSON.stringify("web"),
    __APP_VERSION__: JSON.stringify(version),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "site-files",
      closeBundle() {
        cpSync(resolve(repo, "public/icons"), resolve(out, "icons"), { recursive: true });
        cpSync(resolve(repo, "public/logo.png"), resolve(out, "logo.png"));
        cpSync(resolve(root, "_headers"), resolve(out, "_headers"));
        cpSync(resolve(root, "pages"), out, { recursive: true });
      },
    },
  ],
  build: { outDir: resolve(out, "nba"), emptyOutDir: true, target: "es2022" },
});
