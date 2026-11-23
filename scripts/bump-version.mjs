#!/usr/bin/env node
// One-command version bumper for package.json, public/manifest.json, and local PROJECT_STATE.md.
// Usage:
//   npm run bump 3.0.1-exp3
//   npm run bump 3.0.1
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const nextVersion = (process.argv[2] ?? "").trim();

if (!/^\d+\.\d+\.\d+(-exp\d+)?$/.test(nextVersion)) {
  console.error("Usage: node scripts/bump-version.mjs <X.Y.Z | X.Y.Z-expN>");
  process.exit(1);
}

const baseVersion = nextVersion.split("-")[0];
const isExp = nextVersion.includes("-exp");

// 1. package.json
const pkgPath = join(ROOT, "package.json");
const pkgText = readFileSync(pkgPath, "utf8");
const nextPkgText = pkgText.replace(/"version"\s*:\s*"[^"]+"/, `"version": "${nextVersion}"`);
writeFileSync(pkgPath, nextPkgText, "utf8");

// 2. public/manifest.json
const manifestPath = join(ROOT, "public/manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.version = baseVersion;
if (isExp) {
  manifest.version_name = nextVersion;
} else {
  delete manifest.version_name;
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

// 3. PROJECT_STATE.md (local, gitignored)
const statePath = join(ROOT, "PROJECT_STATE.md");
if (existsSync(statePath)) {
  const state = readFileSync(statePath, "utf8");
  const updated = state.replace(
    /^(Status:\s*\*\*)([^*\n]+?)(\*\*)/m,
    (_m, pre, body, post) => `${pre}${body.replace(/\d+\.\d+\.\d+(-exp\d+)?/, nextVersion)}${post}`,
  );
  writeFileSync(statePath, updated, "utf8");
}

console.log(
  `Bumped version -> package.json: ${nextVersion}, manifest.json: ${baseVersion}${isExp ? ` (version_name: ${nextVersion})` : ""}`,
);
