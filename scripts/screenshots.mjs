// Takes the pictures of the guides, resources/guide/images/*.webp, from a real VS Code window with a made-up customer.
// Run: npm run screenshots, or npm run screenshots -- <part of a name> for some of them.
//
// The extension host (test/e2e/screenshots.ts) puts VS Code into each state and drops "<name>.req" into a signal folder;
// this script then captures the window through the Chrome DevTools port and answers with "<name>.done".
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { runTests } from "@vscode/test-electron";
import { seedUserSettings, seedWorkspace } from "./guide/acme.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = join(root, "resources/guide/images");
// Paths show in some pictures, so on Windows not in a folder with the name of the user.
const temp = mkdtempSync(join(process.env.PUBLIC ?? tmpdir(), "bml-shots-"));
const workspace = join(temp, "bml-test");
const signals = join(temp, "signals");
const userData = join(temp, "user-data");
const PORT = 9333;
const WINDOW = { width: 1280, height: 800 };
let failures = 0;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function connect(targetFilter) {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const target = targets.find((t) => t.type === "page" && targetFilter(t));
  if (target === undefined) throw new Error(`No window found. Targets: ${targets.map((t) => `${t.type}:${t.url}`).join(", ")}`);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((open, fail) => {
    socket.addEventListener("open", open, { once: true });
    socket.addEventListener("error", () => fail(new Error("DevTools socket failed")), { once: true });
  });
  return socket;
}

/** Sends one command; use a socket for one command only. */
function send(socket, method, params) {
  return new Promise((done, fail) => {
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      if (message.error !== undefined) fail(new Error(message.error.message));
      else done(message.result);
    });
    socket.send(JSON.stringify({ id: 1, method, params }));
  });
}

async function cdp(method, params = {}, targetFilter) {
  const socket = await connect(targetFilter);
  try {
    return await send(socket, method, params);
  } finally {
    socket.close();
  }
}

const isWorkbench = (target) => /workbench/.test(target.url);

/** The same picture size on every screen. It lasts as long as the socket, so the socket stays open until VS Code closes. */
async function fixWindowSize() {
  await send(await connect(isWorkbench), "Emulation.setDeviceMetricsOverride", { ...WINDOW, deviceScaleFactor: 1.5, mobile: false });
  await sleep(1500);
}

/** The part of the window that holds all these elements, with a margin. Null without elements: the whole window. */
async function areaOf({ crop = [], margin = 0, width, height }) {
  if (crop.length === 0) return null;
  const expression = `(() => {
    const boxes = ${JSON.stringify(crop)}.map((selector) => [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect()).find((b) => b.width > 0 && b.height > 0));
    const missing = ${JSON.stringify(crop)}.filter((_, i) => !boxes[i]);
    if (missing.length > 0) return { missing };
    return { left: Math.min(...boxes.map((b) => b.left)), top: Math.min(...boxes.map((b) => b.top)), right: Math.max(...boxes.map((b) => b.right)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
  })()`;
  const { result } = await cdp("Runtime.evaluate", { expression, returnByValue: true }, isWorkbench);
  const box = result.value;
  if (box.missing !== undefined) throw new Error(`not in the window: ${box.missing.join(", ")}`);
  const x = Math.max(0, box.left - margin);
  const y = Math.max(0, box.top - margin);
  return { x, y, width: Math.min(width ?? WINDOW.width, WINDOW.width - x, box.right + margin - x), height: Math.min(height ?? WINDOW.height, WINDOW.height - y, box.bottom + margin - y), scale: 1 };
}

async function capture(name) {
  const clip = await areaOf(JSON.parse(readFileSync(join(signals, `${name}.req`), "utf8")));
  const { data } = await cdp("Page.captureScreenshot", { format: "webp", quality: 82, ...(clip === null ? {} : { clip }) }, isWorkbench);
  writeFileSync(join(imagesDir, `${name}.webp`), Buffer.from(data, "base64"));
  console.log(`  captured ${name}`);
}

async function serveRequests(isFinished) {
  const done = new Set();
  while (!isFinished()) {
    for (const file of readdirSync(signals).filter((f) => f.endsWith(".req") && !done.has(f))) {
      done.add(file);
      const name = file.slice(0, -4);
      try {
        if (done.size === 1) await fixWindowSize();
        await capture(name);
      } catch (error) {
        failures++;
        console.error(`  FAILED ${name}: ${error.message}`);
      }
      writeFileSync(join(signals, `${name}.done`), "");
    }
    await sleep(100);
  }
}

try {
  mkdirSync(signals, { recursive: true });
  mkdirSync(imagesDir, { recursive: true });
  seedWorkspace(workspace);
  seedUserSettings(userData);
  await build({ entryPoints: [join(root, "test/e2e/screenshots.ts")], outfile: join(root, "dist-test/screenshots-suite.cjs"), bundle: true, platform: "node", format: "cjs", external: ["vscode"], logLevel: "error" });
  execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { cwd: root, stdio: "inherit" });
  let finished = false;
  const running = runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: join(root, "dist-test/screenshots-suite.cjs"),
    extensionTestsEnv: { BML_SHOT_DIR: signals, BML_SHOT_WORKSPACE: workspace, BML_SHOT_ONLY: process.argv[2] ?? "", BML_E2E_DEBUG_PORT: String(PORT) },
    launchArgs: [workspace, "--disable-workspace-trust", `--user-data-dir=${userData}`, `--extensions-dir=${join(temp, "extensions")}`, `--remote-debugging-port=${PORT}`],
  }).finally(() => {
    finished = true;
  });
  await Promise.all([running, serveRequests(() => finished)]);
  if (failures > 0) throw new Error(`${failures} pictures were not taken`);
} finally {
  rmSync(temp, { recursive: true, force: true });
  rmSync(join(root, "dist-test"), { recursive: true, force: true });
}