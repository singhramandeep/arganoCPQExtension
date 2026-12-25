// Regenerates resources/guide/images/*.png from a real VS Code window.
// Run: node --use-system-ca scripts/screenshots.mjs
//
// The extension host (test/e2e/screenshots.ts) puts VS Code into each state and drops "<name>.req" into a signal folder;
// this script then captures the window through the Chrome DevTools port and answers with "<name>.done".
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { runTests } from "@vscode/test-electron";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = join(root, "resources/guide/images");
const temp = mkdtempSync(join(tmpdir(), "bml-shots-"));
const workspace = join(temp, "bml-test");
const signals = join(temp, "signals");
const userData = join(temp, "user-data");
const PORT = 9333;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function write(base, relative, text) {
  const full = join(base, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// Keep in step with the sample workspace in resources/guide/user-guide.md.
function seedWorkspace() {
  const meta = (name, description, parameters = []) => JSON.stringify({ name, variableName: name, description, libraryFunctions: [], returnType: "String", parameters }, null, 2);
  for (const env of ["DEV", "PROD"]) {
    const lib = `Acme/${env}/developerTools/bmlLibrary`;
    write(workspace, `${lib}/helper/helper.bml`, "return p;\n");
    write(workspace, `${lib}/helper/helper-meta.json`, meta("helper", "Returns its input.", [{ name: "p", type: "String" }]));
    write(workspace, `${lib}/caller/caller.bml`, 'x = util.helper("a");\nreturn x + util.missing(1);\n');
    write(workspace, `${lib}/caller/caller-meta.json`, JSON.stringify({ ...JSON.parse(meta("caller", "Calls the helper.")), libraryFunctions: ["util.helper"] }, null, 2));
    write(workspace, `${lib}/calc/calc.bml`, "return price * qty;\n");
    write(workspace, `${lib}/messy/messy.bml`, "x=1;y=2;\n");
  }
  write(workspace, "scratch.bml", "return foo;\n");

  // Loop concat and print statement, for the string-concat and print quick fixes.
  write(workspace, `Acme/DEV/developerTools/bmlLibrary/report/report.bml`, 'text = "";\nfor item in items {\n  text = text + "row";\n}\nprint "done";\nreturn text;\n');
  write(workspace, `Acme/DEV/developerTools/bmlLibrary/report/report-meta.json`, meta("report", "Joins rows.", [{ name: "items", type: "String" }]));

  // Commerce script with attributes.json, for attribute completion, hover and the undeclared-attribute warning.
  const calc = "Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/calc";
  write(workspace, `${calc}/calc.bml`, "total = netPrice_t * 2;\nreturn total;\n");
  write(workspace, `${calc}/calc-meta.json`, JSON.stringify({ name: "calc", variableName: "calc", description: "Doubles the net price.", returnType: "String", parameters: [], libraryFunctions: [], mainDocAttributes: [], subDocAttributes: [], systemAttributes: [] }, null, 2));
  seedFeatureScripts(meta);
  const attribute = (variableName, label, type, description) => ({ variableName, label, description, userDefault: "0.0", type, usageType: "Standard", dateModified: "2026-01-01" });
  write(workspace, "Acme/DEV/metadata/oraclecpqo/attributes.json", JSON.stringify({
    processVarName: "oraclecpqo",
    transactionVarName: "transaction",
    transactionLineVarName: "transactionLine",
    transaction: [attribute("netPrice_t", "Net Price", "Currency", "Total net price of the quote")],
    transactionLine: [attribute("requestedQuantity_l", "Requested Quantity", "Integer", "Line item requested quantity")],
  }, null, 2));
}

/** Scripts for the data table hover, the `//bml-ignore` comment and the Metadata panel. */
function seedFeatureScripts(meta) {
  const lib = "Acme/DEV/developerTools/bmlLibrary";
  write(workspace, `${lib}/rates/rates.bml`, `rows = bmql("SELECT UnitPrice FROM Pricing_Lookup WHERE Region = 'EU'");\nreturn rows;\n`);
  write(workspace, `${lib}/rates/rates-meta.json`, meta("rates", "Reads the regional price.", []));
  write(workspace, `${lib}/legacy/legacy.bml`, "a = totals;\nb = rounding; //bml-ignore undefined-variable\nreturn a + b;\n");
  const column = (name, type, key, index, order) => ({ name, type, description: "", key, index, order });
  write(workspace, "Acme/DEV/metadata/dataTables.json", JSON.stringify({
    fetchedAt: new Date().toISOString(),
    environment: "DEV",
    tables: [{
      name: "Pricing_Lookup", description: "Regional pricing tiers", isLive: true, hasUndeployedChanges: false, folder: null,
      rowCount: 1250, rowCountAt: new Date().toISOString(),
      columns: [column("Tier", "String", true, true, 1), column("Region", "String", false, false, 2), column("UnitPrice", "Float", false, false, 3)],
    }],
  }, null, 2));

  const pricing = "Acme/DEV/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/pricing";
  write(workspace, `${pricing}/pricing.bml`, "total = 0;\nfor line in transactionLine {\n  total = total + line.requestedQuantity_l;\n}\nreturn netPrice_t * total;\n");
  write(workspace, `${pricing}/pricing-meta.json`, JSON.stringify({
    name: "pricing", variableName: "pricing", description: "Extends the net price by quantity.", returnType: "Float", parameters: [], libraryFunctions: [],
    mainDocAttributes: ["netPrice_t", "discount_t"], subDocAttributes: ["requestedQuantity_l"], systemAttributes: [],
  }, null, 2));
}

function seedUserSettings() {
  const environment = (name, type, host) => ({ name, type, url: `https://${host}.bigmachines.com`, username: `${name.toLowerCase()}.user` });
  const settings = {
    "argano.bml.customers": [{ name: "Acme", environments: [environment("DEV", "non-prod", "acme-dev"), environment("PROD", "prod", "acme")] }],
    "workbench.colorTheme": "Default Light Modern",
    "workbench.startupEditor": "none",
    "argano.bml.showMetadataBeside": false,
    "workbench.tips.enabled": false,
    "explorer.autoReveal": false,
    "window.title": "${rootName}",
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "chat.disableAIFeatures": true,
    "editor.minimap.enabled": false,
    "editor.fontSize": 15,
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "extensions.autoUpdate": false,
  };
  write(userData, "User/settings.json", JSON.stringify(settings, null, 2));
}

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
  await send(await connect(isWorkbench), "Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
  await sleep(1500);
}

/** Centre of the n-th row of the sidebar tree, in CSS pixels. */
async function rowCentre(index) {
  const expression = `(() => { const r = document.querySelectorAll(".sidebar .monaco-list-row")[${index}]?.getBoundingClientRect(); return r ? [r.x + 60, r.y + r.height / 2] : null; })()`;
  const { result } = await cdp("Runtime.evaluate", { expression, returnByValue: true }, isWorkbench);
  return result.value;
}

async function clickRow(index) {
  const point = await rowCentre(index);
  if (!point) {
    console.warn(`  explorer row ${index} not found; the tree may be collapsed in the screenshot`);
    return;
  }
  for (const type of ["mousePressed", "mouseReleased"]) {
    await cdp("Input.dispatchMouseEvent", { type, x: point[0], y: point[1], button: "left", clickCount: 1 }, isWorkbench);
  }
  await sleep(700);
}

/**
 * The Argano CPQ tree opens collapsed and has no expand command, so click the rows (bottom-up keeps the upper rows in place):
 * customer, environment, Commerce Attributes, Data Tables, BML, then inside BML: Commerce, its process, Util Libraries.
 */
const EXPLORER_ROWS = [0, 1, 4, 3, 2, 4, 5, 3];

async function capture(name) {
  if (name === "explorer") for (const row of EXPLORER_ROWS) await clickRow(row);
  const { data } = await cdp("Page.captureScreenshot", { format: "png" }, isWorkbench);
  writeFileSync(join(imagesDir, `${name}.png`), Buffer.from(data, "base64"));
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
  seedWorkspace();
  seedUserSettings();
  await build({ entryPoints: [join(root, "test/e2e/screenshots.ts")], outfile: join(root, "dist-test/screenshots-suite.cjs"), bundle: true, platform: "node", format: "cjs", external: ["vscode"], logLevel: "error" });
  execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { cwd: root, stdio: "inherit" });
  let finished = false;
  const running = runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: join(root, "dist-test/screenshots-suite.cjs"),
    extensionTestsEnv: { BML_SHOT_DIR: signals, BML_SHOT_WORKSPACE: workspace },
    launchArgs: [workspace, "--disable-workspace-trust", `--user-data-dir=${userData}`, `--extensions-dir=${join(temp, "extensions")}`, `--remote-debugging-port=${PORT}`],
  }).finally(() => {
    finished = true;
  });
  await Promise.all([running, serveRequests(() => finished)]);
} finally {
  rmSync(temp, { recursive: true, force: true });
  rmSync(join(root, "dist-test"), { recursive: true, force: true });
}