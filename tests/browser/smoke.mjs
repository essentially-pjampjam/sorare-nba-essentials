#!/usr/bin/env node
// Runs the BUILT extension (dist/) in your installed Chrome with a throwaway profile and clicks through all of it.
// Finds what unit tests cannot: real service worker errors, crashes, cut-off text, unnamed buttons.
//   npm run build && npm run test:browser [-- --user=<public manager>] [--width=420] [--show] [--overlay] [--daily]
// --daily stops after the daily pickers and moves the clock forward (use it with --show).
// The overlays on Sorare's pages run on a stand-in page (--overlay runs only that part, about 30 seconds).
// Your own Chrome profile is never touched, and there is no login: it reads one public manager. Screenshots go to .browser-test/.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const arg = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const USER = arg("user", "sorare");
const WIDTH = Number(arg("width", "420"));
const OUT = join(ROOT, WIDTH === 420 ? ".browser-test" : `.browser-test/width-${WIDTH}`);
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
/** --dist=<folder> tests another build without touching the one your Chrome uses. */
const DIST = arg("dist", join(ROOT, "dist"));
if (!existsSync(join(DIST, "manifest.json"))) {
  console.error("No build found. Run: npm run build");
  process.exit(2);
}
// Only the pictures of this width, so two widths can run at the same time.
if (existsSync(OUT)) for (const f of readdirSync(OUT)) if (f.endsWith(".png") && (!process.argv.includes("--overlay") || f.startsWith("80-"))) rmSync(join(OUT, f));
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
let fakePage = "";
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
  if (msg.method === "Fetch.requestPaused") {
    const isPage = msg.params.resourceType === "Document";
    void send(
      "Fetch.fulfillRequest",
      {
        requestId: msg.params.requestId,
        responseCode: isPage ? 200 : 404,
        responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }],
        body: Buffer.from(isPage ? fakePage : "").toString("base64"),
      },
      msg.sessionId,
    ).catch(() => {});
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
    if (e.closest('header') && /truncate/.test(e.className) && e.clientWidth < 30 && e.scrollWidth > e.clientWidth + 2) bad.add('squeezed header text: ' + label(e));
    if (/truncate/.test(e.className) && e.scrollWidth > e.clientWidth + 2 && e.closest('button,[role=tab]') && !e.closest('[title]')) bad.add('shortened button text: ' + label(e));
    if (e.matches('button,a[href],[role=tab]') && !(e.getAttribute('aria-label') || e.title || e.textContent.trim())) bad.add('unnamed button: ' + e.outerHTML.slice(0, 90));
    if (e.matches('input:not([type=hidden]),select') && !(e.getAttribute('aria-label') || e.title || e.labels?.length || e.getAttribute('aria-labelledby'))) bad.add('unnamed field: ' + (e.placeholder || e.outerHTML.slice(0, 80)));
    if ([...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && !e.closest('[disabled],[aria-disabled=true]')) {
      if (parseFloat(st.fontSize) < 11) bad.add('tiny text ' + st.fontSize + ': ' + label(e));
      const t = e.textContent; if (/\\bNaN\\b|undefined|\\[object |Infinity/.test(t)) bad.add('broken value: ' + t.trim().slice(0, 60));
    }
  }
  if (new Set([...document.querySelectorAll('[id]')].map(e => e.id)).size !== document.querySelectorAll('[id]').length) {
    const seen = new Set(); for (const e of document.querySelectorAll('[id]')) { if (seen.has(e.id) && !e.closest('svg')) bad.add('duplicate id: ' + e.id); seen.add(e.id) }
  }
  return [...bad].slice(0, 15);`;

/** The same for one overlay; `root` is its shadow root. */
const OVERLAY_CHECK = `
  const bad = new Set();
  const label = (e) => (e.getAttribute('aria-label') || e.textContent || e.className || e.tagName).toString().trim().slice(0, 50);
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || e.tagName === 'STYLE' || !e.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
    const st = getComputedStyle(e);
    if (st.position === 'fixed' && (r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight)) bad.add('runs off the window: ' + e.className);
    if ([...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && parseFloat(st.fontSize) < 11) bad.add('text ' + st.fontSize + ': ' + e.className);
    if (e.matches('button')) {
      if (!/[a-z]/i.test(e.getAttribute('aria-label') || e.textContent)) bad.add('unnamed button: ' + e.className);
      if (Math.min(r.width, r.height) < 23.5) bad.add('small click area ' + Math.round(r.width) + 'x' + Math.round(r.height) + ': ' + label(e));
    }
  }
  return [...bad].slice(0, 25);`;

const timings = {};
/** Ends a partial run (--daily) without a problem. */
const DONE = Symbol("done");
if (!process.argv.includes("--show")) {
  console.log("Hidden browser: ESPN refuses those, so injuries and schedule stay empty. Add --show for the full test.");
}
try {
  // Load the extension, then find its service worker
  const { id } = await send("Extensions.loadUnpacked", { path: DIST });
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
  // The extra menu must close with a click beside it and with Escape.
  const menuOpen = "return document.querySelector('[aria-label=\"More options\"]').getAttribute('aria-expanded') === 'true'";
  const openMenu = () => run(panel, "document.querySelector('[aria-label=\"More options\"]').click(); await new Promise(r => setTimeout(r, 200))");
  await openMenu();
  await shot(panel, "00-menu");
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: 60, y: 700, button: "left", clickCount: 1 }, panel);
  }
  await sleep(200);
  if (await run(panel, menuOpen)) {
    note("menu", "a click beside it does not close it");
    await openMenu();
  }
  await openMenu();
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, panel);
  await sleep(200);
  if (await run(panel, menuOpen)) {
    note("menu", "Escape does not close the menu");
    await openMenu();
  }

  const overlayOnly = process.argv.includes("--overlay");
  if (!overlayOnly) {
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

  // A picker that needs player stats, opened as early as possible: loading, then picks or a clear failure.
  await click("[...document.querySelectorAll('main [role=tab]')].find(e => e.textContent.trim() === 'Daily')");
  await click("[...document.querySelectorAll('main button')].find(e => /Rebounds Picker/.test(e.textContent))");
  const pickerStart = Date.now();
  const seen = [];
  while (Date.now() - pickerStart < 60_000) {
    const now = await run(panel, `const t = document.getElementById('sec-pro-daily')?.innerText ?? '';
      return /0 owned cards eligible/.test(t) ? 'none fit' : /Loading today/.test(t) ? 'loading' : /could not be loaded, so|games could not be loaded\\.\\s*Try/.test(t) ? 'failed' : /Exp [\\d.]+/.test(t) ? 'picks' : 'other'`);
    if (now !== seen.at(-1)) seen.push(now);
    if (now === "loading" && seen.filter((x) => x === "loading").length === 1) await shot(panel, "01c-picker-loading");
    if (now !== "loading") break;
    await sleep(100);
  }
  timings.pickerSec = (Date.now() - pickerStart) / 1000;
  console.log(`Stats picker: ${seen.join(" > ")}`);
  await shot(panel, "01d-picker");
  const rosters = await run(panel, "return document.getElementById('sec-pro-daily')?.innerText.match(/(Loading not-owned|Not-owned) players[^\\n]*/)?.[0] ?? ''");
  if (rosters) console.log(`Rosters at that moment: ${rosters}`);
  if (seen.at(-1) === "loading" || seen.at(-1) === "other") note("daily picker", `ended as "${seen.at(-1)}"`);

  // Move only the panel's clock: started games and a locked Game Week must disappear without a request.
  if (process.argv.includes("--daily")) {
    await run(panel, "window.__realNow = Date.now.bind(Date)");
    const daily = "document.getElementById('sec-pro-daily')?.innerText ?? ''";
    const openTab = (text) => click(`[...document.querySelectorAll('main [role=tab]')].filter(e => e.checkVisibility()).find(e => e.textContent.trim() === ${JSON.stringify(text)})`);
    for (const hours of [0, 15, 17.5, 20, 72]) {
      await run(panel, `Date.now = () => window.__realNow() + ${hours} * 3600000; document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 900))`);
      const t = await run(panel, `return ${daily}`);
      const slateLine = t.match(/(Today's|Next) slate until[^\n]*|No NBA games[^\n]*|All of today[^\n]*|could not be loaded[^\n]*|Loading today[^\n]*/)?.[0] ?? "(no line)";
      console.log(`Clock +${hours}h: ${slateLine.slice(0, 170)} | picks: ${(t.match(/Exp [\d.]+/g) ?? []).length}`);
      await shot(panel, `50-daily-plus-${hours}h`);
      await openTab("Suggested");
      const plan = await run(panel, "return document.querySelector('main').innerText.match(/This Game Week has locked[^\\n]*|RECOMMENDED ENTRY[^\\n]*/i)?.[0] ?? '(none)'");
      console.log(`   Suggested: ${plan}`);
      await shot(panel, `51-suggested-plus-${hours}h`);
      await openTab("Daily");
      await click("document.querySelector('button[data-rarity=set]')");
      await openTab("Solo & Squad");
      const set = await run(panel, "return document.querySelector('main').innerText.match(/(Today's slate|Next slate|No games left today|Today's games not loaded|Loading today's games)[^\\n]*/)?.[0] ?? '(none)'");
      console.log(`   Set: ${set} | teams: ${await run(panel, "return (document.querySelector('main').innerText.match(/Set Solo #/g) ?? []).length")}`);
      await shot(panel, `52-set-plus-${hours}h`);
      await click("document.querySelector('button[data-rarity=limited]')");
      await openTab("Daily");
    }
    throw DONE;
  }

  let n = 2;
  for (const mode of ["limited", "set"]) {
    await click(`document.querySelector('button[data-rarity="${mode}"]')`);
    for (const tab of mode === "set" ? ["lineups", "collections", "gallery"] : ["lineups", "collections", "craft", "bargains", "gallery"]) {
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

  // The screens that stay empty until something is scanned, and the builder behind a switch.
  const press = (text) => click(`[...document.querySelectorAll('main button')].find(e => e.checkVisibility() && !e.disabled && new RegExp(${JSON.stringify(text)}).test(e.textContent))`);
  const settled = async () => {
    for (let i = 0, calm = 0; i < 260 && calm < 4; i += 1) {
      calm = (await run(panel, "return !!document.querySelector('progress')")) ? 0 : calm + 1;
      await sleep(500);
    }
  };
  await click(`document.querySelector('button[data-rarity="limited"]')`);
  for (const [name, tab, button] of [
    ["builder", "lineups", "^Custom Builder"],
    ["collections", "collections", "^Scan Limited"],
    ["craft", "craft", "^Load Live"],
    ["deals", "bargains", "^Scan Live"],
  ]) {
    await click(`document.getElementById('tab-${tab}')`);
    if (tab === "lineups") await click("[...document.querySelectorAll('main [role=tab]')].find(e => e.textContent.trim() === 'Suggested')");
    if (!(await press(button))) note(name, `no button ${button}`);
    const began = Date.now();
    await settled();
    if (name !== "builder") timings[`${name}Sec`] = Math.round((Date.now() - began) / 1000);
    if (await run(panel, "return !!document.querySelector('main progress')")) note(name, "still loading after more than two minutes");
    await run(panel, "document.querySelectorAll('main details:not([open])').forEach(d => { if (d.checkVisibility()) d.open = true }); await new Promise(r => setTimeout(r, 300))");
    await check(`${name} loaded`);
    const height = await run(panel, "return document.documentElement.scrollHeight");
    for (let y = 0, part = 1; y < height && part <= 4; y += 720, part += 1) {
      await run(panel, `scrollTo(0, ${y}); await new Promise(r => setTimeout(r, 120))`);
      await shot(panel, `60-${name}-${part}`);
    }
    await run(panel, "scrollTo(0, 0)");
  }

  // Another theme must reach every surface, not only the page background.
  await run(panel, "document.querySelectorAll('[data-theme]').forEach(e => { e.dataset.theme = 'court_emerald' })");
  await click("document.getElementById('tab-lineups')");
  await shot(panel, "70-theme-emerald");
  await run(panel, "document.querySelectorAll('[data-theme]').forEach(e => { e.dataset.theme = 'obsidian_gray' })");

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

  }

  // Everything the extension draws on Sorare's own pages, on a stand-in page served inside this browser.
  const fake = await openPage("about:blank", "overlay", 1300, 900);
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://sorare.com/*" }] }, fake);
  const card = (i) => `<a class="card" href="/nba/cards/player-${i}-2026-limited-${i}"><img alt="Player ${i}" src="data:,"></a>`;
  fakePage = `<!doctype html><title>Stand-in</title><style>body{margin:0;background:#101010;color:#eee;font:14px sans-serif}
    main{padding:80px 40px;display:flex;gap:16px;flex-wrap:wrap}.card{display:block;width:170px;height:260px;background:#5a4a12;border-radius:12px}</style>
    <main>${[1, 2, 3, 4, 5, 6].map(card).join("")}</main>`;
  const goFake = async (path) => {
    await send("Page.navigate", { url: `https://sorare.com${path}` }, fake);
    await sleep(2500);
  };
  const tell = (msg) =>
    run(worker, `const t = await chrome.tabs.query({ url: "https://sorare.com/*" }); for (const x of t) await chrome.tabs.sendMessage(x.id, ${JSON.stringify(msg)}).catch(() => {}); return t.length`);
  const inOverlay = (host, body) => run(fake, `const root = document.getElementById(${JSON.stringify(host)})?.shadowRoot; if (!root) return null; ${body}`);
  const checkOverlay = async (host, name) => {
    const bad = await inOverlay(host, OVERLAY_CHECK);
    if (bad === null) note(name, "did not appear");
    else for (const p of bad) note(name, p);
    await shot(fake, `80-overlay-${name.replace(/[^a-z0-9]+/gi, "-")}`);
  };
  const escape = async () => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, fake);
    await sleep(200);
  };
  const DOCK = "jamassist-sorare-root";
  const dailiesOpen = "return !root.querySelector('.daily-popover').classList.contains('hidden')";
  await goFake("/nba/play");
  await checkOverlay(DOCK, "dock");
  await inOverlay(DOCK, "root.querySelector('.daily-pill:not(.call-pill)').click(); await new Promise(r => setTimeout(r, 400))");
  await checkOverlay(DOCK, "dailies");
  await escape();
  if (await inOverlay(DOCK, dailiesOpen)) note("dailies", "Escape does not close the dailies");
  // A small window must not cut the list off.
  await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 420, deviceScaleFactor: 1, mobile: false }, fake);
  await inOverlay(DOCK, "root.querySelector('.daily-pill:not(.call-pill)').click(); await new Promise(r => setTimeout(r, 400))");
  await checkOverlay(DOCK, "dailies-small-window");
  await send("Emulation.setDeviceMetricsOverride", { width: 1300, height: 900, deviceScaleFactor: 1, mobile: false }, fake);
  await tell({
    type: "SHOW_LINEUP_CHECKLIST",
    formatLabel: "Arena Contender",
    projectedTotal: 212.4,
    playerNames: [1, 2, 3, 4, 5].map((i) => `Test Player ${i}`),
    slots: [1, 2, 3, 4, 5].map((i) => ({ slotLabel: `S${i}`, cardSlug: `test-${i}`, playerName: `Test Player With A Long Name ${i}`, rarity: "limited", seasonYear: 2026, isCaptain: false, starCost: 3, projectedPts: 40 + i })),
  });
  await sleep(500);
  await checkOverlay("jamassist-lineup-hud", "lineup-helper");
  // Play or skip on the Set pages: stand-in cards, board and games (ESPN refuses hidden browsers).
  const reset = new Date();
  reset.setUTCHours(7, 0, 0, 0);
  if (reset <= new Date()) reset.setUTCDate(reset.getUTCDate() + 1);
  await run(worker, `
    const teams = ["atlanta-hawks","boston-celtics","brooklyn-nets","charlotte-hornets","chicago-bulls","cleveland-cavaliers","dallas-mavericks","denver-nuggets","detroit-pistons","golden-state-warriors","houston-rockets","indiana-pacers","los-angeles-clippers","los-angeles-lakers","memphis-grizzlies","miami-heat","milwaukee-bucks","minnesota-timberwolves","new-orleans-pelicans","new-york-knicks","oklahoma-city-thunder","orlando-magic","philadelphia-76ers","phoenix-suns","portland-trail-blazers","sacramento-kings","san-antonio-spurs","toronto-raptors","utah-jazz","washington-wizards"];
    const commonCards = teams.flatMap((t, i) => [0, 1, 2].map((k) => ({
      slug: "c-" + t + k, playerSlug: "p-" + t + k, playerName: "Test Player " + i + " " + k, rarity: "common", seasonYear: 2026, positions: ["basketball_guard"],
      teamSlug: t, teamName: t, l5: 22 + ((i * 7 + k * 5) % 22), l10: 22 + ((i * 7 + k * 5) % 22), sorareClassicProjected: 24 + ((i * 7 + k * 5) % 22), sorareDailyProjected: null,
      starCost: 2 + ((i + k) % 5) * 0.5, grade: 0, powerMultiplier: 1, cardEditionName: "divination_standard_base", inSeasonEligible: true, floorCents: null, pictureUrl: null,
    })));
    const saved = (await chrome.storage.local.get("jamassist_settings_v2"))["jamassist_settings_v2"] ?? {};
    await chrome.storage.local.set({ jamassist_settings_v2: { ...saved, username: "test-user" }, set_card_pool_v1: { username: "test-user", commonCards, injuriesByName: {} } });
    const now = Date.now(), reset = ${reset.getTime()};
    const games = (list, tip) => list.filter((_, i) => i % 2 === 0).map((home, i) => ({ id: tip + home, tipOffIso: new Date(tip).toISOString(), homeTeamSlug: home, awayTeamSlug: list[i * 2 + 1], homeAbbr: "H", awayAbbr: "A", state: "pre" }));
    const value = [...games(teams, (now + reset) / 2), ...games(teams.slice(0, 10), reset + 90e6)];
    const day = new Date(now - 12 * 36e5).toISOString().slice(0, 10).replaceAll("-", "");
    const slate = { value, storedAt: now, expiresAt: now + 6e5 };
    for (const h of [0, 1]) await chrome.storage.local.set({ ["jamassist_cache:espn_daily_slate_v4:" + day + ":" + new Date(now + h * 36e5).getUTCHours()]: slate });
  `);
  const plainPage = fakePage;
  const squadStep = (target, state, totalScore, totalLineups) => ({ state, target, totalLineups, minimumLineupsToStartStep: 3, totalScore, squadLeaderboardLineups: [] });
  const apollo = {
    "CareerBoard:1": { steps: [1, 2, 3].map((i) => ({ __ref: `CareerStep:${i}` })) },
    ...Object.fromEntries([150, 180, 210].map((target, i) => [`CareerStep:${i + 1}`, { state: ["CLAIMED", "PLAYABLE", "LOCKED"][i], target, maxLineupsCount: 4, pendingLineupsCount: 0, lockedLineupsCount: 0, remainingLineupsCount: 4 }])),
    "Squad:1": { name: "Test Squad", membersCount: 10, playsCurrentMatchday: true },
    "SquadBoard:1": { nextMatchdayAt: reset.toISOString() },
    "SquadStep:1": squadStep(450, "CLAIMED", 620, 8),
    "SquadStep:2": squadStep(580, "PLAYABLE", 0, 4),
  };
  fakePage = plainPage.replace("<main>", `<script>window.__APOLLO_CLIENT__ = { cache: { extract: () => (${JSON.stringify(apollo)}) } }</script><main>`);
  for (const [path, name, label] of [["/nba/series/squad", "play-or-skip-squad", "Squad: "], ["/nba/series/play", "play-or-skip-solo", "Solo: "]]) {
    await goFake(path);
    const asked = Date.now();
    for (let i = 0; i < 30 && !(await inOverlay(DOCK, "return root.querySelector('.call-pill').textContent")); i += 1) await sleep(500);
    timings[`${name}Sec`] = Math.round((Date.now() - asked) / 1000);
    const text = await inOverlay(DOCK, "const b = root.querySelector('.call-pill'); b.click(); await new Promise(r => setTimeout(r, 300)); return b.textContent");
    if (!text?.startsWith(label)) note(name, `the advice did not appear (${text})`);
    await checkOverlay(DOCK, name);
    await escape();
  }
  fakePage = plainPage;
  await goFake("/nba/club/test/cards");
  await tell({ type: "SHOW_SCRAP_HELPER", totalCards: 14, totalEssence: 140, hasEstimates: true, targets: [1, 2, 3, 4, 5, 6, 7].map((i) => ({ playerName: `Test Player ${i}`, count: 2, cardSlugs: [`a-${i}`, `b-${i}`], estimatedEssence: 20, hasEstimates: true })) });
  await sleep(500);
  await checkOverlay("jamassist-scrap-hud", "scrap-helper");
  await goFake("/nba/craft/limited");
  await sleep(4000);
  await checkOverlay("jamassist-craft-hud", "live-craft");
  await send("Page.navigate", { url: "about:blank" }, fake);

  if (!overlayOnly) {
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

  }
  timings.panelMemoryMb = Math.round((await run(panel, "return performance.memory?.usedJSHeapSize ?? 0")) / 1e6);
} catch (err) {
  if (err !== DONE) note("test run", err.stack ?? String(err));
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
