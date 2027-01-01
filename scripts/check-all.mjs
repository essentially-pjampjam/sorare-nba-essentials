#!/usr/bin/env node
// Every check at once: both builds first (the browser test loads dist/), then all others in parallel.
// Usage: npm run check:all            Prints one line per check, and the output of those that fail.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const E2E = "npx vitest run --config tests/e2e/vitest.e2e.config.ts";
const run = (name, command) =>
  new Promise((resolve) => {
    const start = Date.now();
    let out = "";
    const child = spawn(command, { cwd, shell: true });
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      console.log(`${code === 0 ? "ok    " : "FAILED"} ${name} (${Math.round((Date.now() - start) / 1000)} s)`);
      if (code !== 0) console.log(out.slice(-4000));
      resolve(code === 0);
    });
  });

const built = await Promise.all([run("build", "npm run build"), run("website", "npm run typecheck:web && npm run build:web")]);
if (!built.every(Boolean)) process.exit(1);
const results = await Promise.all([
  run("types", "npx tsc --noEmit"),
  run("unit tests", "npx vitest run --testTimeout=20000"),
  run("e2e tests 1/2", `${E2E} --shard=1/2`),
  run("e2e tests 2/2", `${E2E} --shard=2/2`),
  run("verify", "node scripts/verify.mjs"),
  run("browser", "node tests/browser/smoke.mjs --overlay"),
]);
process.exit(results.every(Boolean) ? 0 : 1);
