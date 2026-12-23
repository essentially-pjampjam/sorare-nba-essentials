#!/usr/bin/env node
// Runs the BUILT extension (dist/) in your installed Chrome with a throwaway profile and clicks through all of it.
// Finds what unit tests cannot: real service worker errors, crashes, cut-off text, unnamed buttons.
//   npm run build && npm run test:browser [-- --user=<public manager>] [--width=420] [--show]
// Your own Chrome profile is never touched, and there is no login: it reads one public manager. Screenshots go to .browser-test/.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const arg = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const USER = arg("user", "sorare");
const WIDTH = Number(arg("width", "420"));
const OUT = join(ROOT, ".browser-test");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];
const exe = CHROME_PATHS.find((p) => p && existsSync(p));
if (!exe) {
  console.error("Chrome not found. Set CHROME_PATH.");
  process.exit(2);
}
if (!existsSync(join(ROOT, "dist/manifest.json"))) {
  console.error("No build found. Run: npm run build");
  process.exit(2);
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "sorare-ext-test-"));
// Chrome only lets a test load an extension over a private pipe, so there is no open debugging port.
const browser = spawn(
  exe,
  [
    ...(process.argv.includes("--show") ? [] : ["--headless=new"]),
    `--user-data-dir=${profile}`,
    "--remote-debugging-pipe",
    "--enable-unsafe-extension-debugging",
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1300,900",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
);
const toChrome = browser.stdio[3];
let inbox = "";
browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", (chunk) => {
  inbox += chunk;
  const parts = inbox.split("\0");
  inbox = parts.pop();
  for (const p of parts) onMessage(JSON.parse(p));
});
let seq = 0;
const waiting = new Map();
const names = new Map();
const problems = [];
const seenProblems = new Set();
const note = (where, what) => {
  // The same problem on ten screens is one problem.
  if (seenProblems.has(what)) return;
  seenProblems.add(what);
  problems.push(`${where}: ${what}`);
};
function onMessage(msg) {
  if (msg.id) {
    const w = waiting.get(msg.id);
    waiting.delete(msg.id);
    if (msg.error) w?.reject(new Error(msg.error.message));
    else w?.resolve(msg.result);
    return;
  }
  const where = names.get(msg.sessionId);
  if (msg.method === "Runtime.exceptionThrown" && where) {
    const d = msg.params.exceptionDetails;
    const text = d.exception?.description ?? d.text;
    // Only our own code counts, not the website's.
    if (where !== "sorare page" || /chrome-extension:/.test(JSON.stringify(d))) note(where, `EXCEPTION ${text.slice(0, 300)}`);
  }
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error" && where && where !== "sorare page") {
    note(where, `console.error ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)}`);
  }
}
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    toChrome.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
async function attach(targetId, name) {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  names.set(sessionId, name);
  await send("Runtime.enable", {}, sessionId);
  return sessionId;
}
async function openPage(url, name, width = 1300, height = 900) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const s = await attach(targetId, name);
  await send("Page.enable", {}, s);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, s);
  await send("Page.navigate", { url }, s);
  return s;
}
async function run(s, expression) {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${expression}})()`, awaitPromise: true, returnByValue: true }, s);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function shot(s, name) {
  const { data } = await send("Page.captureScreenshot", { format: "png" }, s);
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
}

/** Layout and accessibility problems on the visible screen. */
const CHECK = `
  const W = document.documentElement.clientWidth, bad = new Set();
  const label = (e) => (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).toString().trim().slice(0, 50);
  const lum = (c) => { const [r,g,b] = c.map(v => { v/=255; return v<=0.03928 ? v/12.92 : ((v+0.055)/1.055)**2.4 }); return 0.2126*r+0.7152*g+0.0722*b };
  const rgba = (s) => { const m = s.match(/^rgba?\\(([^)]+)\\)/); return m ? m[1].split(/[, /]+/).map(Number) : null };
  const root = document.querySelector('dialog[open],[role=dialog]') ?? document.body;
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || e.closest('svg') || !e.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
    const st = getComputedStyle(e);
    if (r.right > W + 1 && !e.closest('[class*=overflow-x]')) bad.add('off screen: ' + label(e));
    if (!e.children.length && st.display !== 'inline' && e.scrollWidth > e.clientWidth + 2 && e.clientWidth && !/truncate|line-clamp/.test(e.className) && !/INPUT|SELECT|TEXTAREA|PROGRESS/.test(e.tagName)) bad.add('cut off: ' + label(e));
    if (/truncate/.test(e.className) && e.scrollWidth > e.clientWidth + 2 && e.closest('button,[role=tab]') && !e.closest('[title]')) bad.add('shortened button text: ' + label(e));
    if (e.matches('button,a[href],[role=tab]') && !(e.getAttribute('aria-label') || e.title || e.textContent.trim())) bad.add('unnamed button: ' + e.outerHTML.slice(0, 90));
    if (e.matches('input:not([type=hidden]),select') && !(e.getAttribute('aria-label') || e.title || e.labels?.length || e.getAttribute('aria-labelledby'))) bad.add('unnamed field: ' + (e.placeholder || e.outerHTML.slice(0, 80)));
    if ([...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && !e.closest('[disabled],[aria-disabled=true]')) {
      if (parseFloat(st.fontSize) < 9) bad.add('tiny text ' + st.fontSize + ': ' + label(e));
      const t = e.textContent; if (/\\bNaN\\b|undefined|\\[object |Infinity/.test(t)) bad.add('broken value: ' + t.trim().slice(0, 60));
    }
  }
  if (new Set([...document.querySelectorAll('[id]')].map(e => e.id)).size !== document.querySelectorAll('[id]').length) {
    const seen = new Set(); for (const e of document.querySelectorAll('[id]')) { if (seen.has(e.id) && !e.closest('svg')) bad.add('duplicate id: ' + e.id); seen.add(e.id) }
  }
  return [...bad].slice(0, 15);`;

const timings = {};
if (!process.argv.includes("--show")) {
  console.log("Hidden browser: ESPN refuses those, so injuries and schedule stay empty. Add --show for the full test.");
}
try {
  // Load the extension, then find its service worker
  const { id } = await send("Extensions.loadUnpacked", { path: join(ROOT, "dist") });
  let sw = null;
  for (let i = 0; i < 40 && !sw; i += 1) {
    const { targetInfos } = await send("Target.getTargets");
    sw = targetInfos.find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${id}/`)) ?? null;
    if (!sw) await sleep(250);
  }
  if (!sw) throw new Error("The extension's background worker did not start.");
  const worker = await attach(sw.targetId, "background");
  for (let i = 0; i < 40; i += 1) {
    if (await run(worker, "return typeof chrome === 'object' && !!chrome.runtime?.id").catch(() => false)) break;
    await sleep(150);
  }
  console.log(`Loaded ${await run(worker, "return chrome.runtime.getManifest().version_name ?? chrome.runtime.getManifest().version")} (${id})`);

  const panel = await openPage(`chrome-extension://${id}/sidepanel.html`, "panel", WIDTH, 900);
  for (let i = 0; i < 40; i += 1) {
    if (await run(panel, "return !!document.querySelector('header')").catch(() => false)) break;
    await sleep(100);
  }
  if (!(await run(panel, "return !!document.querySelector('header')"))) throw new Error("The panel did not open.");
  timings.panelReadyMs = await run(panel, "return Math.round(performance.now())");
  await shot(panel, "00-first-run");
  const check = async (name) => {
    for (const p of await run(panel, CHECK)) note(name, p);
  };
  await check("first run");

  // First use: type a manager and scan, watching the progress bar.
  const steps = [];
  await run(panel, `
    const input = document.querySelector('input[aria-label="Sorare username or slug"]');
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(USER)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.form.requestSubmit();`);
  const scanStart = Date.now();
  let idle = 0;
  while (Date.now() - scanStart < 150_000 && idle < 6) {
    const s = await run(panel, `return document.body.innerText.match(/Step (\\d+) of (\\d+)/)?.[0] ?? (document.querySelector('progress') ? 'loading' : '')`);
    if (s && s !== steps.at(-1)) steps.push(s);
    if (steps.length === 4) await shot(panel, "01-loading");
    idle = s ? 0 : idle + 1;
    await sleep(500);
  }
  timings.firstLoadSec = Math.round((Date.now() - scanStart) / 1000);
  console.log(`Loading: ${steps.join(" > ")}`);
  if (steps.length < 2) note("loading", "no loading progress was seen");
  const totals = new Set(steps.map((s) => s.split(" of ")[1]).filter(Boolean));
  if (totals.size > 1) note("loading", `the number of steps changed while loading (${[...totals].join(", ")})`);

  // Every rarity mode, main tab and sub tab
  const click = (expr) => run(panel, `const e = ${expr}; if (!e) return false; e.click(); await new Promise(r => setTimeout(r, 450)); return true;`);
  await shot(panel, "01b-after-first-load");
  if (await run(panel, "return /Load Gallery & Injuries|Enter Username First/.test(document.body.innerText)")) {
    note("first run", "after the first load the Lineups tab is still empty");
  }

  let n = 2;
  for (const mode of ["limited", "set"]) {
    await click(`document.querySelector('button[data-rarity="${mode}"]')`);
    for (const tab of mode === "set" ? ["lineups", "gallery"] : ["lineups", "collections", "craft", "bargains", "gallery"]) {
      await click(`document.getElementById('tab-${tab}')`);
      const visible = `[...document.querySelectorAll('main [role=tab]')].filter(e => e.checkVisibility())`;
      const subs = await run(panel, `return ${visible}.map(e => e.textContent.trim())`);
      for (const sub of subs.length ? subs : [null]) {
        if (sub) await click(`${visible}.find(e => e.textContent.trim() === ${JSON.stringify(sub)})`);
        // Open every folded section, so its content is checked too.
        await run(panel, "document.querySelectorAll('main details:not([open])').forEach(d => { if (d.checkVisibility()) d.open = true }); await new Promise(r => setTimeout(r, 250))");
        const name = `${mode} > ${tab}${sub ? ` > ${sub}` : ""}`;
        await check(name);
        await shot(panel, `${String(n++).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}`);
      }
    }
  }

  // Dialogs
  for (const [name, opener] of [
    ["guides", `document.querySelector('[aria-label="Open Guides & Strategy Hub"]')`],
    ["settings", `document.querySelector('[aria-label$="open Account settings"]')`],
  ]) {
    await click(opener);
    await sleep(500);
    const tabs = `[...document.querySelectorAll('dialog[open] [role=tab], dialog[open] nav button')]`;
    const count = await run(panel, `return ${tabs}.length`);
    for (let i = 0; i < Math.max(1, count); i += 1) {
      await click(`${tabs}[${i}]`);
      await check(`${name} ${i + 1}`);
      await shot(panel, `${String(n++).padStart(2, "0")}-${name}-${i + 1}`);
    }
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, panel);
    for (let i = 0; i < 15 && (await run(panel, "return !!document.querySelector('dialog[open]')")); i += 1) await sleep(150);
    if (await run(panel, "return !!document.querySelector('dialog[open]')")) {
      note(name, "Escape does not close it");
      await run(panel, "document.querySelector('dialog[open]').close()");
    }
  }

  // Sorare pages, signed out: the page script must start on NBA pages only and stay cheap.
  const site = await openPage("https://sorare.com/nba/play", "sorare page");
  await sleep(9000);
  const dock = "return !!document.getElementById('jamassist-sorare-root')";
  const where = await run(site, "return location.pathname");
  if (/\/nba/.test(where) !== (await run(site, dock))) note("sorare page", `dock is wrong on ${where}`);
  await shot(site, "90-sorare-nba");
  await send("Page.navigate", { url: "https://sorare.com/football/play" }, site);
  await sleep(6000);
  if (!/\/nba/.test(await run(site, "return location.pathname")) && (await run(site, dock))) note("sorare page", "dock shows on a football page");

  timings.panelMemoryMb = Math.round((await run(panel, "return performance.memory?.usedJSHeapSize ?? 0")) / 1e6);
} catch (err) {
  note("test run", err.stack ?? String(err));
} finally {
  await Promise.race([send("Browser.close").catch(() => {}), sleep(3000)]);
  browser.kill();
  await sleep(500);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // Windows may hold the profile a moment longer; it is in the temp folder.
  }
}
console.log("Timings:", JSON.stringify(timings));
console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join("\n- ")}` : "\nNo problems found.");
console.log(`Screenshots: ${OUT}`);
process.exit(problems.length ? 1 : 0);
