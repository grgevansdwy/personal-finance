#!/usr/bin/env node
// Screenshots the local design preview at phone, iPad and desktop sizes.
// Usage: npm run dev (in another terminal), then: npm run screens [investments cards networth owed intro pay]
// Output: .screens/<screen>-<device>.jpg (gitignored). Uses your installed Google Chrome, headless.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.SCREENS_URL ?? "http://localhost:3000";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DEVICES = [
  { name: "phone", width: 390, height: 844, mobile: true },   // iPhone 15/16
  { name: "ipad", width: 820, height: 1180, mobile: true },   // iPad Air portrait
  { name: "desktop", width: 1440, height: 900, mobile: false },
];
const screens = process.argv.slice(2).length ? process.argv.slice(2) : ["investments", "cards", "networth", "owed", "intro", "pay"];
const fixedHeight = new Set(["intro"]); // modals: capture the viewport, not the page

const outDir = join(process.cwd(), ".screens");
mkdirSync(outDir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "screens-"));
const port = 9300 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let wsUrl;
  for (let i = 0; i < 60 && !wsUrl; i++) {
    await sleep(250);
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch {}
  }
  if (!wsUrl) throw new Error("Chrome did not start");
  const sock = new WebSocket(wsUrl);
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  let id = 0; const pending = new Map();
  sock.onmessage = (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
  await send("Page.enable");

  for (const screen of screens) {
    for (const d of DEVICES) {
      await send("Emulation.setDeviceMetricsOverride", { width: d.width, height: d.height, deviceScaleFactor: 2, mobile: d.mobile });
      await send("Emulation.setTouchEmulationEnabled", { enabled: d.mobile });
      const nav = await send("Page.navigate", { url: `${BASE}/dev/screens/${screen}` });
      if (nav.result?.errorText) throw new Error(`${screen}: ${nav.result.errorText} (is npm run dev running?)`);
      await sleep(2500);
      // Hide the Next.js dev badge so it doesn't cover content.
      await send("Runtime.evaluate", { expression: "document.querySelector('nextjs-portal')?.remove()" });
      const overflow = (await send("Runtime.evaluate", { expression: "document.documentElement.scrollWidth - window.innerWidth", returnByValue: true })).result.result.value;
      const full = !fixedHeight.has(screen);
      const h = full ? (await send("Runtime.evaluate", { expression: "document.documentElement.scrollHeight", returnByValue: true })).result.result.value : d.height;
      const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 80, captureBeyondViewport: full, clip: { x: 0, y: 0, width: d.width, height: h, scale: 1 } });
      const file = join(outDir, `${screen}-${d.name}.jpg`);
      writeFileSync(file, Buffer.from(shot.result.data, "base64"));
      console.log(`${file}  ${d.width}x${h}${overflow > 0 ? `  ⚠ page is ${overflow}px wider than the screen` : ""}`);
    }
  }
  sock.close();
} finally {
  chrome.kill();
  await new Promise((r) => (chrome.exitCode !== null ? r() : chrome.once("exit", r)));
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
