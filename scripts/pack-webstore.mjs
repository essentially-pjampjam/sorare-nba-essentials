import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const rootDir = resolve(import.meta.dirname, "..");
const distDir = resolve(rootDir, "dist");
const manifestPath = resolve(distDir, "manifest.json");
const stripKeyForCws = process.argv.includes("--cws");

if (!existsSync(manifestPath)) {
  console.error("Missing dist/manifest.json. Run `npm run build` first.");
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const version = manifest.version ?? "0.0.0";
// Experimental builds are tested unpacked from dist/ and never packed for the store.
if (/-exp/i.test(String(manifest.version_name ?? "")) && !process.argv.includes("--allow-exp")) {
  console.error(`dist is an experimental build (${manifest.version_name}). Release it first (drop version_name), or pass --allow-exp.`);
  process.exit(1);
}
const releasesDir = resolve(rootDir, "releases");
mkdirSync(releasesDir, { recursive: true });

const suffix = stripKeyForCws ? "-cws" : "";
const outZip = resolve(
  releasesDir,
  `pjampjams-sorare-nba-essentials-v${version}${suffix}.zip`,
);
if (existsSync(outZip)) {
  rmSync(outZip, { force: true });
}

let sourceDir = distDir;
let tempStageDir = null;
if (stripKeyForCws) {
  tempStageDir = mkdtempSync(join(tmpdir(), "sorare-ext-cws-"));
  cpSync(distDir, tempStageDir, { recursive: true });
  const stageManifestPath = join(tempStageDir, "manifest.json");
  const cwsManifest = JSON.parse(readFileSync(stageManifestPath, "utf8"));
  delete cwsManifest.key;
  writeFileSync(stageManifestPath, `${JSON.stringify(cwsManifest, null, 2)}\n`, "utf8");
  sourceDir = tempStageDir;
}

try {
  if (process.platform === "win32") {
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Compress-Archive -Path '${sourceDir}\\*' -DestinationPath '${outZip}' -CompressionLevel Optimal`,
      ],
      { stdio: "inherit" },
    );
  } else {
    execFileSync("zip", ["-r", outZip, "."], {
      cwd: sourceDir,
      stdio: "inherit",
    });
  }
} finally {
  if (tempStageDir) {
    rmSync(tempStageDir, { recursive: true, force: true });
  }
}

console.log(
  `Created ${stripKeyForCws ? "Chrome Web Store (manifest key stripped)" : "GitHub Release (pinned extension key preserved)"} package: ${outZip}`,
);
